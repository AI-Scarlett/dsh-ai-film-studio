import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewPass} from './fixtures/review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {writerBrief,writerHandoff} from '../src/crew/writer-contract.mjs'
import {characterHistory,editorialCorrection,issueAddresses,literaryBrief,literaryReview,structureBrief} from '../src/crew/literary-continuity.mjs'

const cast=[{id:'A',name:'小雨',aliases:['师傅']},{id:'B',name:'小雨姐',aliases:['师傅']}]
const scene=(scene_block_id,visible_ids,...actions)=>({scene_block_id,visible_ids,action_and_dialogue:
  actions.map(a=>typeof a==='string'?{type:'action',content:a}:a)})
const script={scene_blocks:[
  scene('S1',['A','B'],'小雨姐认出小雨。','小雨向小雨姐道歉。'),
  {...scene('S2',['A'],'小雨没有听见门铃。','小雨说：“小雨姐发现真相。”'),voice_only_ids:['B']},
  scene('S3',['A','B'],'师傅发现信件。','小雨姐终于原谅小雨。')
]}
test('01 留白、口播后反应与无声行动只提示本批，不用分类增删原稿或重排顺序',()=>{
  const beats=[{id:'A',purpose:'情绪留白'},{id:'B',after_quote:['D1','转身']},{id:'C',turns:[]},{id:'D',post_only:true}]
  const note=structureBrief(beats)
  assert.match(note,/A.*留白.*B.*发言后反应.*C.*无声动作/)
  assert.ok(!note.includes('D'))
  const p={auto_draft:true,writer_source:{events:[{id:'E01',text:'捻起手帕'},{id:'E02',text:'关门'}]}}
  assert.match(writerBrief(p,['E01']),/不为凑冲突加戏/)
  assert.doesNotMatch(writerBrief(p,['E01']),/E02/)
  assert.doesNotMatch(writerBrief(p,['E01'],{legacyDirections:true}),/不为凑冲突加戏/)
})
test('03 重建在场、事件感知和双向关系索引，排除别名歧义、台词、否定和纯画外',()=>{
  const before=structuredClone(script)
  const result=characterHistory(script,cast)
  assert.equal(result.length,5)
  assert.deepEqual(result[0].relations,[[1,'B']])
  assert.deepEqual(result[1].perceptions,[0])
  assert.equal(result[2].perceptions,undefined)
  assert.equal(result.at(-2).perceptions,undefined)
  assert.deepEqual(result.at(-1),{scene:'S3',actor:'B',lastAction:1,previous:['S1',0],priorPerception:['S1',0],unseenBlocks:1,relations:[[1,'A']],priorRelations:[['S1',1,'A','B']]})
  const carry=writerHandoff(script.scene_blocks.slice(0,2),[],cast).last_performers
  assert.deepEqual(carry.find(x=>x.actor==='B').perceptionCandidate,['S1','小雨姐认出小雨。'])
  assert.doesNotMatch(JSON.stringify(carry),/原谅/)
  assert.deepEqual(script,before)
  const revised=structuredClone(script)
  revised.scene_blocks[0].action_and_dialogue[0].content='小雨姐没有认出小雨。'
  assert.equal(characterHistory(revised,cast).at(-1).priorPerception,undefined)
  assert.match(literaryBrief('03',revised,cast),/缺席只提示核对/)
  assert.deepEqual(characterHistory({scene_blocks:[script.scene_blocks[0],script.scene_blocks[0]]},cast),[])
})
const original='不要再等我了。'
const locked={scene_blocks:[scene('S1',['A'],{type:'dialogue',speaker:'小雨',line:original})]}
const issue={issue_id:'I1',location:'S1',problem:'听者在说完前离开',evidence:original,original_content:original,suggestion:'删去整句改成沉默'}
test('02 编剧返修只传可核验地址，冲突方案不会替代问题、删掉原话或授权跨场修改',()=>{
  assert.deepEqual(issueAddresses(issue,locked),[{scene:'S1',at:[0,'line'],locked:true}])
  const correction=editorialCorrection([issue],locked)
  assert.match(correction,/听者在说完前离开/)
  assert.match(correction,/不采纳/)
  assert.doesNotMatch(correction,/整句改成沉默/)
  assert.deepEqual(issueAddresses({...issue,location:'S2',citation_sources:[{scene:'S1',quote:original}]},locked),[])
  const duplicate={scene_blocks:[scene('S1',['A'],{line:original},{line:original})]}
  assert.deepEqual(issueAddresses(issue,duplicate),[{scene:'S1',locked:true}])
  assert.match(literaryReview('02',locked,{issues:[issue]},cast,{context:'原版'}).literary_review,/locked/)
})
test('独立审校接收本版正文定位，保留原始输入并且定位内容不写回医生稿',async()=>{
  const bridge={stageReview:true,completeJson:async req=>{
    const {source}=JSON.parse(req.prompt)
    assert.ok(source.includes('原始输入')&&source.includes('"at":[0,"line"]')&&source.includes('"locked":true'))
    return reviewPass(req)
  }}
  const review=await reviewCrewBatch({bridge,role:ROLES.find(r=>r.id==='02'),selection:{provider:'fixture',model:'offline'},
    source:'原始输入',draft:{issues:[issue]},script:locked,cast,autoDraft:true})
  assert.equal(review.draft.issues[0].original_content,original)
  assert.equal(review.draft.issues[0].locked,undefined)
})
