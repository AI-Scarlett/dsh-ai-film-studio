import test from 'node:test'
import assert from 'node:assert/strict'
import {scriptCastGuard} from '../src/production/script-cast.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
const quote='陈安客居洛阳时，陆青派人前往邀请他回乡。'
const scene='陆青遣人之处。陈安客居洛阳为叙述背景。'
function guard({source_quote=quote,original=quote,name=scene,speech=[],required_visual_evidence=['陈安客居洛阳这一叙述背景'],required_actions=['陆青派人前往']}={}){
 const world={characters:['陈安','陆青','使者'].map((name,i)=>({name,character_id:'C'+i})),core_scenes:[{scene_id:'L1',name}]}
 return scriptCastGuard({original,story:source_quote,world,events:[{event_id:'V1',scene_id:'L1',required_characters:['C0','C1','C2'],source_quote,required_visual_evidence,required_actions,speech}]})
}
const check=(g,text,id='V1')=>g.check(id,{text,dialogueIds:[],line:5})
test('异地受邀者的背景不在遣使现场单独落镜，也不因动作中提名而生成同框',()=>{
 const g=guard()
 assert.match(check(g,'陈安客居洛阳。'),/叙述背景/u)
 assert.match(check(g,'陆青派使者前往邀请陈安回乡。'),/同框/u)
 assert.equal(check(g,'陆青派使者前往请他回乡。'),undefined)
 assert.equal(check(g,'陈安客居洛阳。','V2'),undefined)
 assert.equal(g.check('V1',{text:'陈安客居洛阳。',dialogueIds:['D1']}),undefined)
})
test('到达、会见、原文相反、非背景场景或只有一条证据时不推断缺席',()=>{
 for(const options of [{name:'洛阳'},{required_visual_evidence:[]},{required_actions:['陆青派人前往','使者见到陈安']},
  {source_quote:quote+'使者已抵达。'},{original:'使者见到陈安。'},{speech:[{speaker:'陈安'}]}]){
   assert.equal(check(guard(options),'陈安客居洛阳。'),undefined)
 }
})
test('独审不可把可饮量补成确定饮用量，保留原文另有实饮记录的情形',async()=>{
 const role=ROLES.find(r=>r.id==='01')
 for(const [story,line,block] of [
   ['算来陈安可饮二十余杯。','陈安饮酒二十余杯。',true],
   ['算来陈安可饮二十余杯。','陈安饮了二十余杯。',true],
   ['算来陈安可饮二十余杯。','陈安可饮二十余杯。',false],
   ['算来陈安可饮二十余杯。','陈安饮酒两杯。',false],
   ['陈安可饮二十余杯。陈安饮了二十余杯。','陈安饮了二十余杯。',false],
   ['主人可饮二十余杯。','陈安饮了二十余杯。',false]]){
   const seen=[]
   const bridge={stageReview:true,completeJson:async r=>{
    const data=JSON.parse(r.prompt)
    seen.push(data.errors)
    return data.errors.length?{decision:'repair',issues:['保留估算'],patches:[{path:['logline'],basis:'source',value:'陈安可饮二十余杯。'}]}:{decision:'pass',issues:[],patches:[]}
   }}
   const draft={logline:line,scene_blocks:[]}
   const result=await reviewCrewBatch({role,bridge,selection:{provider:'fake',model:'offline'},batch:[],draft,autoDraft:true,
     writerHandoff:{story,world:{characters:[{name:'陈安'}]}},source:'已审正文'})
   assert.equal(seen[0].length,Number(block),line)
   assert.equal(result.draft.logline,block?'陈安可饮二十余杯。':line)
 }
})
