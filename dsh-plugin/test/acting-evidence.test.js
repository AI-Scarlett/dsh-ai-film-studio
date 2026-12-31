import assert from 'node:assert/strict'
import test from 'node:test'
import {actingBrief,actingIssues,actingTracks} from '../src/crew/acting-evidence.mjs'

const shot={shot_id:'S2',duration_sec:8,edit_sec:3,edit_start_sec:50,character_ids:['A','B'],
  dialogue_ids:['D1'],dialogue_character_id:'A',dialogue_mode:'on_screen'}
const row=(character_id,action)=>({character_id,micro_timeline:[{time:'0-1秒',action}]})

test('眼神与表情分轨且不把听者嘴角动作当口型，保留同段身体动作索引',()=>{
  const r=row('B','目光转向老师，嘴角微笑，肩膀放松')
  r.micro_timeline.push({time:'待定',action:'抿唇'},{time:'00:01.0–00:01.5',motion:'双唇轻合'})
  assert.deepEqual(actingTracks([r]),[{character_id:'B',cues:[
    {index:0,sec:[0,1],tracks:['眼神','表情','身体']},
    {index:2,sec:[1,1.5],tracks:['口型']}
  ]}])
  assert.equal(actingTracks([row('A','停顿'),null]),undefined)
  assert.deepEqual(actingIssues(shot,[r]),[])
})

test('末态只取本镜角色最近一次原文，场次与镜内取用时间分离',()=>{
  const history=[['S0','B','惊喜'],['S1','B','目光落在屏幕'],['S1','C','观察窗外']].map(
    ([shot_id,character_id,end_pose])=>({shot_id,character_id,end_pose}))
  const text=actingBrief([shot],history,[{id:'B',name:'老师'}])
  assert.match(text,/老师.*S1.*目光落在屏幕/u)
  assert.doesNotMatch(text,/惊喜|观察窗外|50/u)
  assert.ok(text.includes('["S2",8,0,3,1,3]'))
  assert.ok(actingBrief([{...shot,source_in_sec:1,playback_rate:2}],[],[]).includes('["S2",8,1,7,2,3]'))
  assert.doesNotMatch(actingBrief([{...shot,playback_rate:0}]),/取用表/u)
  assert.equal(actingBrief([]),'')
})

test('只拦截单人画内对白的明确矛盾，豁免复述、模仿、准备、画外音和否定',()=>{
  const closed=row('A','全镜双唇紧闭。'),say=row('B','口型与本镜台词同步，并发声。')
  assert.equal(actingIssues(shot,[closed,say]).length,2)
  for(const action of ['全程双唇紧闭','口型与本镜台词同步','禁止口型与本镜台词同步并发声','模仿“口型与本镜台词同步并发声”','开口前双唇紧闭','听到对手开口微笑'])
    assert.deepEqual(actingIssues(shot,[row('A',action),row('B',action)]),[])
  for(const props of [{dialogue_mode:'voice_over'},{dialogue_ids:['D1','D2']},{character_ids:['B']}])
    assert.deepEqual(actingIssues({...shot,...props},[closed,say]),[])
})
