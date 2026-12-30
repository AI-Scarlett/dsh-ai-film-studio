import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
const a={shot_id:'CLIP_001',scene_id:'L1',character_ids:['C1','C2'],prop_ids:[],dialogue_ids:[],dialogue_mode:'none',action:'甲向乙陈说看法',staging:{timeline:[]}}
const b={...a,shot_id:'CLIP_002',character_ids:['C1'],dialogue_character_id:'C1',dialogue_speaker:'甲',dialogue_mode:'on_screen',action:'甲陈说',dialogue:'何必呢？',dialogue_ids:['D1']}
async function check(x={},y={}){
 let system
 const batch=[{...a,...x},{...b,...y}]
 const rows=batch.map(s=>({shot_id:s.shot_id,action:s.action,camera:'朝向甲',sound_design:'院内风声',goal:'问话',info_change:'准备说话',narrative_purpose:'开场'}))
 await assert.rejects(reviewCrewBatch({role:ROLES.find(r=>r.id==='04'),batch,draft:{shots:rows},autoDraft:true,checkShot:()=>[],selection:{provider:'fixture',model:'offline'},bridge:{stageReview:true,completeJson:async r=>{system=r.system;throw Error('stop')}}}),/stop/u)
 return system
}
test('同场无声引语动作接本人画内对白时，首轮同时核对跨镜发声起点和接点',async()=>{
 const s=await check()
 for(const term of ['发声起点联查','CLIP_001 → CLIP_002','match_in','match_out','info_change','trigger','sound_design'])assert.ok(s.includes(term),term)
})
test('异人、异场、画外、另有发言或动作无关时不提示',async()=>{
 for(const args of [[{},{dialogue_speaker:'乙'}],[{},{scene_id:'L2'}],[{},{dialogue_mode:'voice_over'}],[{dialogue_ids:['D0']}],[{action:'甲向乙走去'}],[{action:'甲向乙说完就走'}],[{},{shot_id:'CLIP_004'}],[{},{dialogue_character_id:'C3'}]])
  assert.ok(!(await check(...args)).includes('发声起点联查'))
})
