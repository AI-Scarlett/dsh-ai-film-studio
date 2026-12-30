import test from 'node:test'
import assert from 'node:assert/strict'
import {ROLES,buildCrewPrompt} from '../src/crew/roles.mjs'
import {reviewCrewBatch,custodyBrief} from '../src/crew/semantic-review.mjs'
import {canRepair} from '../src/crew/first-pass.mjs'

const initial={id:'P001',visible:true,state:'',holder:null,holderId:null}
const clip={shot_id:'CLIP_001',scene_id:'L001',action:'小秋望向柜台。',prop_ids:['P001'],refs:['P001'],
  character_ids:['C001'],visual_specs:[{id:'P001',kind:'prop'}],visual_state:[initial]}
async function review(row,opts={}){
 const role=ROLES.find(r=>r.id===(opts.id||'04'))
 const shots=[row],source=buildCrewPrompt(role,{project:{auto_draft:true,shots},context:{integrity:{status:'complete'},context:{shots}}})
 const before=structuredClone(row)
 const draft=role.id==='04'?{shots:[{shot_id:row.shot_id,action:row.action,...opts.director}]}:{shot_camera_specs:[]}
 const systems=[]
 try{
  await reviewCrewBatch({role,autoDraft:true,batch:shots,draft,source,selection:{provider:'test',model:'fixture'},
   checkShot:()=>[],bridge:{stageReview:true,completeJson:async req=>{
    systems.push(req.system)
    return {decision:'clarify',issues:['物件归属依据相互矛盾'],patches:[]}
   }},...opts.params})
  assert.fail('unresolved property must not pass')
 }catch(error){assert.equal(error.code,'STAGE_NEEDS_CONFIRMATION')}
 assert.deepEqual(row,before)
 assert.ok(systems.length)
 return {system:systems[0],source}
}
test('04 独审区分持有人未登记和实际无人持有，不为编辑开放预排权限',async()=>{
 const {system,source}=await review(clip)
 assert.match(source,/"holderId":null/u)
 assert.ok(system.includes('holderId') && system.includes('不能据此认定无人持有'))
 assert.ok(system.includes('02') && system.includes('无权改写预排'))
 assert.equal(canRepair('02','source_conflict','visual_state.holderId'),false)
})
test('持有人已知、非空状态、交接、未绑定、不可见和不同岗位不附加解释',async()=>{
 for(const change of [{holder:'小秋'},{holderId:'C001'},{state:'已放下'},{visible:false},{holderId:undefined}]){
  assert.ok(!(await review({...clip,visual_state:[{...initial,...change}]})).system.includes('不能据此认定无人持有'))
 }
 for(const change of [{prop_ids:[]},{refs:[]},{visual_specs:[]},{handoff:{from:'C001',to:'C002'}},{action:'她把杯子递给小秋。'},{action:'她把杯子放下。'}]){
  assert.ok(!(await review({...clip,...change})).system.includes('不能据此认定无人持有'))
 }
 for(const opts of [{id:'05'},{director:{handoff:{from:'C001',to:'C002'}}},{params:{formal:true}}]){
  assert.ok(!(await review(clip,opts)).system.includes('不能据此认定无人持有'))
 }
})

test('预排及分镜逐镜核对，不把邻镜或重复登记当作持物依据',()=>{
 const note=(row,shots=[{shot_id:clip.shot_id}])=>custodyBrief([row],shots)
 assert.ok(note(clip))
 assert.ok(note(clip,[{shot_id:clip.shot_id,prop_handoff:'杯子留在柜台，无道具交接。'}]))
 assert.equal(note(clip,[{shot_id:clip.shot_id,prop_handoff:'没有交接，随后她拿起杯子。'}]),'')
 assert.equal(note(clip,[{shot_id:'CLIP_002'}]),'')
 assert.equal(note(clip,[clip,clip]),'')
 assert.equal(note({...clip,visual_state:[initial,{...initial,holderId:'C001'}]}),'')
 assert.equal(note({...clip,staging:{timeline:[{kind:'exchange'}]}}),'')
 assert.equal(note({...clip,visual_specs:[{id:'P001',kind:'character'}]}),'')
 assert.equal(note(clip,[{shot_id:clip.shot_id,action:'他把信交给小秋。'}]),'')
 assert.equal(note(clip,[{shot_id:clip.shot_id,prop_handoff:'递交'}]),'')
})
