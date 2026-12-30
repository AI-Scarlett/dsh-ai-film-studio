import test from 'node:test'
import assert from 'node:assert/strict'
import {writerCastIds} from '../src/crew/writer-cast-ids.mjs'
import {reframeReview} from '../src/crew/reframe-review.mjs'
import {developStory} from '../src/story-development.mjs'
import {events,body,prose,plan} from './fixtures/gate-evidence.mjs'

const project=()=>({writer_source:{characters:[{id:'C008',name:'甲'},{id:'C001',name:'乙'}]},
 story_handoff:{world:{characters:[{character_id:'C1',name:'甲'},{character_id:'C2',name:'乙'}]}}})
const draft=(...ids)=>({scene_blocks:[{scene_block_id:'E1',characters:ids,visible_ids:ids.slice(0,1),
 voice_only_ids:ids.slice(1),action_and_dialogue:[{speaker:'甲',line:'C1'}]}]})
test('两份名单按唯一姓名对齐，不能按数字补零，保留原稿与对白',()=>{
 const {normalize,guide}=writerCastIds(project()),raw=draft('C1','C2')
 assert.deepEqual(normalize(raw),draft('C008','C001'))
 assert.deepEqual(raw,draft('C1','C2'))
 assert.match(guide,/C1.*C008.*甲/u)
 const canonical=draft('C008','C001')
 assert.equal(normalize(canonical),canonical)
})
test('缺表、OII 不转换，重名、未登记、重复编号和映射后重复拒绝',()=>{
 const p=project()
 assert.equal(writerCastIds({...p,writer_source:{...p.writer_source,oii:true}}),undefined)
 assert.equal(writerCastIds({}),undefined)
 const {normalize}=writerCastIds(p)
 for(const d of [draft('C1','C008'),draft('C9')])assert.throws(()=>normalize(d),/冲突/u)
 for(const extra of [{id:'C4',name:'甲'},{id:'C008',name:'丙'},{id:'C1',name:'乙'}]){
   const a=project()
   a.writer_source.characters.push(extra)
   assert.throws(()=>writerCastIds(a).normalize(draft('C1')),/冲突/u)
 }
 for(const extra of [{character_id:'C3',name:'甲'},{character_id:'C1',name:'丙'},{character_id:'C008',name:'乙'}]){
   const a=project()
   a.story_handoff.world.characters.push(extra)
   assert.throws(()=>writerCastIds(a).normalize(draft('C1')),/冲突/u)
 }
})
const batch=['A','B','C'].map(shot_id=>({shot_id,scene_id:'L1',character_ids:['C1']}))
const shots=()=>batch.map((b,i)=>({...b,spatial_lock:{cut_type:['reestablish','reframe','match'][i],
  match_in:'接上',match_out:'接上',layout:{points:{门:[2,0]}},view:{eye:[0,-1],target:[0,0],hfov:45},
  positions:[{character_id:'C2',world_mark:'门'}]}}))
test('同场接点依据当前切法、逐字内容和机位重算',()=>{
 const rows=shots()
 const a=reframeReview(batch,rows)
 assert.match(a,/"B","reframe",null.*"C","match",true.*offscreen/u)
 rows[1].spatial_lock.cut_type='match'
 rows[1].spatial_lock.match_out+=' '
 for(const r of rows)r.spatial_lock.view.target=[2,0]
 const next=reframeReview(batch,rows,true)
 assert.match(next,/"B","match",true.*"C","match",false/u)
 assert.doesNotMatch(next,/"offscreen"/u)
})
test('场次切换、乱序、重复镜号和空接点不能产生逐字相等证据',()=>{
 const rows=shots()
 rows[1].spatial_lock.match_out=rows[2].spatial_lock.match_in=''
 assert.match(reframeReview(batch,rows),/"match",false/u)
 rows[1].spatial_lock.match_out=rows[2].spatial_lock.match_in='接上'
 for(const list of [[...rows,rows[2]],[rows[1],rows[0],rows[2]],[...rows.slice(0,2),{...rows[2],scene_id:'L2'}]])
   assert.doesNotMatch(reframeReview(batch,list),/"match",true/u)
})
test('退回后新造未登记编号，即使前后状态配齐也整份回滚',async()=>{
 const prompts=[]
 const out=await developStory({completeJson:async r=>{
  if(r.label.includes('圣经1'))return plan()
  if(r.label.includes('状态判读'))return {rows:[{id:'T1',kind:'conflict',quote:events[2],reason:'交接未交代'}]}
  if(r.label.includes('圣经')){
   prompts.push(r.prompt)
   return {patches:[
    {field:'visual_events.2.required_props',value:['P12']},
    {field:'visual_events.2.preconditions',value:{P12:'在码头'}},
    {field:'visual_events.2.end_state',value:{P12:'仍在码头'}}]}
  }
  assert.fail(r.label)
 }},{logline_idea:body},{prose,targetSec:25,repairLimit:3,faithfulProse:true,sparseStateReview:true})
 assert.equal(out.failed_items[0].code,'PATCH_REJECTED')
 assert.deepEqual(out.bible.visual_events[2].required_props,['P1'])
 assert.equal(prompts.length,2)
 assert.match(prompts[1],/未登记的人物或道具编号/u)
 assert.equal(out.handoff,null)
})
