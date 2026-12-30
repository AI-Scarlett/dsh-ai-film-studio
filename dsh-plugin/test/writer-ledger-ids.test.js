import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {timedEvidence} from '../src/production/ledger-evidence.mjs'
import {writerBrief,writerFacts,writerIssues} from '../src/crew/writer-contract.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {checkTickets} from '../src/review-policy.mjs'

const text='16:9。雨夜的裁缝铺，阿雪穿蓝衣。\n1 0-8 阿雪从布盒里取出一块反光布。\n2 8-16 阿雪把反光布按在左袖上。\n无字幕。'
const reads=(a,b)=>[a,b].map((scene,i)=>({line:i+2,visible:['阿雪'],scene}))
function fixture(input=text,shots=reads('裁缝铺内','雨夜的裁缝铺')){
  const source=parseSource(input,{},timedEvidence(parseSource(input),shots))
  const project={writer_source:source,writer_clips:[]}
  const data={scene_blocks:source.events.map(e=>({scene_block_id:e.id,scene_name:'裁缝铺',
    scene_id:e.locationId||'',event_ids:[e.id],visible_ids:e.ledgerCast,voice_only_ids:[],
    prop_ids:[],prop_states:[],beat_result:e.action,action_and_dialogue:[{type:'action',content:e.action}]}))}
  return {project,data,source}
}
test('完整地点须在开场设定与独立逐拍描述中共同出现，不从物件名或不同地点猜测',()=>{
  for(const place of ['裁缝铺','小剧场后台','社区活动中心礼堂','巷口修鞋店']){
    const raw=text.replace('裁缝铺',place)
    assert.deepEqual(parseSource(raw).scenes,[])
    const rows=reads(place+'内','雨夜的'+place)
    const {project,source}=fixture(raw,rows)
    assert.deepEqual(source.scenes.map(s=>[s.name,s.line]),[[place,1]])
    assert.deepEqual(writerFacts(project).beats.map(b=>b.scene),['L001','L001'])
  }
  for(const rows of [reads('裁缝铺',''),reads('裁缝铺','路口'),reads('裁缝铺','不在裁缝铺'),reads('裁缝铺','裁缝铺或街口')]){
    assert.deepEqual(fixture(text,rows).source.scenes,[])
  }
  assert.deepEqual(fixture(text.replace('阿雪把','转场，阿雪把')).source.scenes,[])
  assert.deepEqual(fixture(text.replace('雨夜的裁缝铺','雨天，衣服上印着“裁缝铺”')).source.scenes,[])
})

test('未绑定地点编号时仍要写地点和完整动作，未登记的道具不创建 ID',()=>{
  const {project,data,source}=fixture(text,reads('未交代','未交代'))
  assert.deepEqual(writerIssues(project,data),[])
  assert.deepEqual(source.props,[])
  const brief=writerBrief(project)
  for(const phrase of ['scene_id 留空字符串','两表均填 []','布盒','反光布','左袖'])assert.ok(brief.includes(phrase))
  for(const [patch,expected] of [
    [{scene_name:''},/缺场次、地点/],[{action_and_dialogue:[]},/动作/],
    [{scene_id:'E001'},/未绑定地点编号/],[{prop_ids:['P999']},/prop_ids/],
    [{prop_states:[{prop_id:'P999',from:'盒中',to:'手上'}]},/prop_states/]
  ]){
    const bad=structuredClone(data)
    Object.assign(bad.scene_blocks[0],patch)
    assert.match(writerIssues(project,bad).join(),expected)
  }
})

test('每拍原有场景和道具绑定不能丢失，不能把全片清单全填到同一拍',()=>{
  const {project,data,source}=fixture()
  source.props.push({id:'P001',name:'反光布'},{id:'P002',name:'布盒'})
  source.events[0].refs.push('P002','P001')
  source.events[1].refs.push('P001')
  const props=writerFacts(project).beats.map(b=>b.props)
  assert.deepEqual(props,[['P002','P001'],['P001']])
  assert.match(writerIssues(project,data).join(),/prop_ids/)
  for(const [i,b] of data.scene_blocks.entries()){
    b.prop_ids=props[i]
    b.prop_states=props[i].map(prop_id=>({prop_id,from:'待核',to:'待核'}))
  }
  assert.deepEqual(writerIssues(project,data),[])
  data.scene_blocks[1].scene_id=''
  data.scene_blocks[1].prop_states[0].to=''
  assert.match(writerIssues(project,data).join(),/场景应为 L001.*缺起落状态/)
})

test('01 无可派上游，复核区分本岗修补与原文未决，保留非法工单拒绝',async()=>{
  const {project,data}=fixture()
  const role=ROLES.find(r=>r.id==='01')
  assert.deepEqual(role.upstream,[])
  const scope={owners:[],ids:['CLIP_001'],clips:[]}
  const system=[]
  const bridge={stageReview:true,completeJson:async args=>{
    system.push(args.system)
    return {decision:'pass',issues:[],patches:[]}
  }}
  await reviewCrewBatch({bridge,selection:{model:'fixture',provider:'offline'},role,draft:data,
    autoDraft:true,batch:[],source:writerBrief(project),ticketScope:scope})
  assert.equal(system.length,1)
  for(const phrase of ['没有可派单的上游','repair','clarify','scene_id 可以留空','不得漏写无编号物件'])assert.ok(system[0].includes(phrase))
  const message='没有已登记编号'
  const bad=checkTickets({decision:'route',issues:[message],patches:[],tickets:[{owner:'09',code:'source_conflict',message,shot_ids:[]}]},{role_id:'01',scope})
  assert.equal(bad.error.code,'upstream')
})

test('时段与地点之间可以有分句，仍须逐拍确认同一处实景',()=>{
  for(const [header,venue] of [['雨后的清晨，旧公寓玄关里','旧公寓玄关'],['周五晚上的小剧场侧门','小剧场侧门'],['雪夜的路口安全岛','路口安全岛']]){
    const input=text.replace('雨夜的裁缝铺',header)
    const f=fixture(input,reads(venue+'和走廊',venue+'门外'))
    assert.deepEqual(f.source.scenes.map(s=>s.name),[venue])
    assert.deepEqual(writerFacts(f.project).beats.map(b=>b.scene),['L001','L001'])
    assert.deepEqual(fixture(input,reads(venue,'校门外')).source.scenes,[])
  }
  for(const header of ['清晨，衣服印着旧公寓玄关','清晨，背对小剧场侧门','清晨，阿雪路过路口安全岛','清晨，阿雪穿蓝衣，旧公寓玄关里']){
    assert.deepEqual(fixture(text.replace('雨夜的裁缝铺',header),reads(header,header)).source.scenes,[])
  }
})
