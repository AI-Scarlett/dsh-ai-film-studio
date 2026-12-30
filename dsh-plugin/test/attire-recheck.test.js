import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
import {assemblyDirections} from '../src/crew/assembly-props.mjs'
const attire='两人的衣料与轮廓雷同，遮住姓名难以区分。'
async function inspect(issues,field='base_attire'){
 const calls=[]
 const draft={character_visual_assets:['甲','乙'].map(character_id=>({character_id,base_reference_sheet_spec:{base_attire:'蓝衣',hair:'短发'}}))}
 const bridge={stageReview:true,completeJson:async r=>{
   calls.push(JSON.parse(r.prompt))
   if(calls.length===1)return {decision:'repair',issues,patches:[0,1].map(i=>({
    path:['character_visual_assets',i,'base_reference_sheet_spec',field],value:field==='hair'?'新发型':i?'厚料窄袖':'轻纱宽袖',basis:'creative'}))}
   return {decision:'pass',issues:[],patches:[]}
 }}
 await reviewStage({bridge,selection:{provider:'test',model:'fixture'},draft,allowPatch:()=>true,
   verifyLastRepair:true,stage:'crew_character_designer',role_id:'07'})
 assert.equal(calls.length,2)
 return calls[1]
}
test('造型差异修订后按当前值复核，仍检查两人冲突及双语提示',async()=>{
 const {draft,feedback}=await inspect([attire])
 assert.equal(draft.character_visual_assets[1].base_reference_sheet_spec.base_attire,'厚料窄袖')
 assert.ok(!feedback.includes(attire))
 assert.match(feedback.join(''),/当前.*角色.*双语.*仍/u)
})
test('不得吞掉混合异议、发型问题或角色身份冲突',async()=>{
 for(const issues of [[attire,'漏掉一位角色'],['服装配色雷同且身份与原文矛盾']]){
  const {feedback}=await inspect(issues)
  assert.ok(issues.every(t=>feedback.includes(t)))
 }
 assert.ok((await inspect([attire],'hair')).feedback.includes(attire))
})
test('使令引文仅给本事件原句，前一句的结束引号不能串入',()=>{
 const quote='主人让他们离席。'
 const project={auto_draft:true,writer_source:{events:[{id:'e',line:5}]},story_handoff:{story:'客曰：「善。」'+quote,
  events:[{event_id:'v',source_quote:quote}],links:[{event_id:'v',from:5,to:5,source_ids:['e']}]}}
 assert.deepEqual(assemblyDirections(project,[{scene_block_id:'s',event_ids:['e']}]),[['s','v',quote]])
})
