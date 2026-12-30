import assert from 'node:assert/strict'
import test from 'node:test'
import {afterCardSplit,cardError} from '../src/production/narrative-card.mjs'
import {sceneSplitCandidate} from '../src/production/event-scope.mjs'
const anchor='他走出门。',quote='他的名声传遍城里。',first='他应邀到县衙任职；',second='次日，他到书院授课。'
function sample(){
 const text=first+second
 const original={body:anchor+quote+text,events:[anchor,quote,text],stage_review:{status:'passed'},bio_version:1,
  title:'归乡',ending:text,character_bios:[]}
 const card={index:1,quote,anchor,start:anchor.length,end:anchor.length+quote.length}
 const story={...original,events:[anchor,text],narrativeCard:card}
 const flow={story,revisions:[{story:original,eventScope:[1]}],mode:'faithful',inputKind:'prose',eventScopeReview:true}
 const dev={status:'ABORTED',reason:'GATE0',bible:{visual_events:story.events.map((source_quote,i)=>({source_quote,event_id:'V'+i,speech:[]}))},
  failed_items:[{rule_id:'AI_MATERIAL_LOGIC_ERR',status:'FAIL',field:'visual_events[1].scene_id',evidence:second,fix_instruction:'拆分先后两个事件。'}]}
 return {flow,dev}
}
test('已审字幕后的完整时间分句可申请只读拆场，不能挪动字幕和正文',()=>{
 const {flow,dev}=sample(),copy=structuredClone(flow)
 const {targets,parts}=afterCardSplit(flow,dev,2)
 assert.deepEqual(targets,[1])
 assert.deepEqual(parts,[first,second])
 const s=sceneSplitCandidate(flow.story,targets,{rows:[{index:1,parts}]})
 assert.equal(cardError({...s,narrativeCard:flow.story.narrativeCard}),undefined)
 assert.deepEqual(flow,copy)
 assert.deepEqual(s.events,[anchor,first,second])
})
test('字幕已变更、混合退回、非完整尾句、发言或重复拆分时不得申请',()=>{
 for(const edit of [(f,d)=>d.failed_items.push(d.failed_items[0]),(f,d)=>d.failed_items[0].evidence='他到书院授课。',
   (f,d)=>d.failed_items[0].fix_instruction='不拆分。',(f,d)=>d.bible.visual_events[1].speech=[{}],
   f=>f.story.narrativeCard.start++ , f=>f.revisions[0].story.body='另一篇',f=>f.revisions.push({}),
   f=>f.revisions[0].sceneSplit=true,f=>f.story.stage_review.status='failed',f=>f.locked=['正文']]){
  const {flow,dev}=sample()
  edit(flow,dev)
  assert.equal(afterCardSplit(flow,dev,2),undefined)
 }
 const {flow,dev}=sample()
 assert.equal(afterCardSplit(flow,dev,1),undefined)
})
