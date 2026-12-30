import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
import {reviewStage} from '../src/stage-review.mjs'
const raw='其嫂为虎所攫。虽驱夺得之，已伤钩爪也。得非系国家之盛衰乎？'
const check=(body,source=raw,bios=[])=>proseActionErrors(source,{body,events:[body],character_bios:bios})
test('施救数量与推断范围独立核对，定位当前字段',()=>{
 const issues=check('众人虽驱虎夺回她，祸患已不只在山路之间。',raw,[{relationships:'她被众人夺回。'}])
 assert.equal(issues.length,3)
 assert.match(issues[0],/^body .*施救/u)
 assert.match(issues[1],/^body .*范围/u)
 assert.match(issues[2],/^character_bios\[0\].relationships .*施救/u)
 assert.ok(check('大家合力救起他。','落水，救起之。').some(e=>e.includes('施救')))
})
test('明确群体、未指定人数、引语、否定和反问不作无据新增',()=>{
 for(const [body,source] of [
  ['众人驱虎夺回她。','众皆驱虎夺回之。'],['众人驱虎夺回她。','乡人共驱夺之。'],
  ['她被夺回。'],['她被救回，无人说起此事。'],['众人没有救起他。','落水，救起之。'],
  ['「众人救起他。」','落水，救起之。'],['祸患不只在此地吗？'],['祸患已不只在山路之间。','祸患不止于山中。得非如此乎？'],
  ['众人见她回来。'],['军士们夺回城池。']])assert.deepEqual(check(body,source),[],body)
})
const edit=(path,value)=>({path:[path],value,basis:'source'})
const repair=(issue,...patches)=>({decision:'repair',issues:[issue],patches})
const pass={decision:'pass',issues:[],patches:[]}
async function preview(answers,source='舟至，女上岸。',options={}){
 const seen=[]
 const result=await reviewStage({stage:'story_preview',selection:{provider:'fixture',model:'offline'},source:{original:source},
 draft:{title:'舟',body:'三名家丁接她上岸。',events:['女上岸。'],character_bios:[]},
 storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,validate:()=>[],allowPatch:()=>true,...options,
 bridge:{stageReview:true,async completeJson(r){seen.push(JSON.parse(r.prompt));return answers.shift()??pass}}})
 return {seen,result}
}
test('原文无据的具体增写在后续改稿中回流时拦截空放行',async()=>{
 const {seen,result}=await preview([
  repair('原文未载，擅自增写“三名家丁”。',edit('body','她从舟中上岸。')),
  repair('重述上岸。',edit('body','舟到了，三名家丁接她上岸。')),pass,
  repair('去掉多写的人物。',edit('body','她上岸了。')),pass])
 assert.equal(result.draft.body,'她上岸了。')
 assert.equal(seen.length,5)
 assert.match(seen[2].errors.join(),/三名家丁/u)
 assert.equal(seen[4].errors.length,0)
})
test('只改无关字段仍需核销明确增写，无依据的通过不能清除退回项',async()=>{
 await assert.rejects(preview([repair('无依据增写“三名家丁”。',edit('title','归舟')),pass]),e=>e.code==='STAGE_REVIEW_BLOCKED' && /三名家丁/u.test(e.message))
})
test('原文明载、仅是措辞建议、引号内台词及非完整预览不升级为硬错误',async()=>{
 for(const [note,source,options] of [
  ['无据增写“三名家丁”。','三名家丁接她。'],['建议删去“三名家丁”。'],['无据增写“三名家丁”。',undefined,{proseRecheck:false}],
  ['无据增写“三名家丁”。',undefined,{draft:{title:'归来',body:'他说：「三名家丁」。',events:[]}}]]){
  const {result}=await preview([repair(note,edit('title','归舟')),pass],source,options)
  assert.equal(result.report.attempts,2)
 }
})
test('同一意见先说明原文缺失再引用补写时跟踪精确原句，建议和疑问不锁死',async()=>{
 for(const note of ['原文未指明是谁，草稿增写“三名家丁”。','正文增写“三名家丁”等判断，未忠实保留原作。'])
  await assert.rejects(preview([repair(note,edit('title','归舟')),pass]),e=>e.code==='STAGE_REVIEW_BLOCKED' && /三名家丁/u.test(e.message))
 for(const note of ['正文增写“三名家丁”有据，保留。','并非无据增写“三名家丁”。','若草稿增写“三名家丁”则删除。','原文未说人数。不要增写“三名家丁”。','正文准确保留“三名家丁”。']){
  const {result}=await preview([repair(note,edit('title','归舟')),pass])
  assert.equal(result.report.attempts,2)
 }
})
