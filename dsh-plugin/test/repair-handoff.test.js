import assert from 'node:assert/strict'
import test from 'node:test'
import {mergeSceneDraft,sceneReviewPermission} from '../src/crew/judgement.mjs'
import {cardOption} from '../src/production/narrative-card.mjs'
import {returnClockGuide,relocationRepairGuide} from '../src/story-development.mjs'

test('局部编剧返修送审按合并稿完整下标授权，梗概和未涉场只读',()=>{
 const row=(id,text)=>({scene_block_id:id,event_ids:[id],action_and_dialogue:[{type:'action',content:text}]})
 const prior={title:'全天',logline:'早上见面，傍晚回家。',scene_blocks:[row('E001','早上见面。'),row('E002','回家。')]}
 const ids=['E002']
 const data=mergeSceneDraft(prior,{logline:'回家。',scene_blocks:[row('E002','傍晚回家。')]},[],true,ids)
 assert.equal(data.logline,prior.logline)
 assert.equal(data.scene_blocks[0],prior.scene_blocks[0])
 const can=path=>sceneReviewPermission(data,ids,path)
 assert.ok(can(['scene_blocks',1,'action_and_dialogue',0,'content']))
 for(const p of [['logline'],['scene_blocks'],['scene_blocks',0,'beat_result'],['scene_blocks',1],['scene_blocks',1,'scene_block_id'],['scene_blocks',1,'event_ids',0]])assert.ok(!can(p))
})
test('描述写听说时仍需原句、无动作、前场和独立复核',()=>{
 const events=['他拿起木盒。','听说这只盒子可以留住香气。']
 const flow={mode:'faithful',inputKind:'prose',eventScopeReview:true,story:{title:'盒子',body:events.join(''),events,character_bios:[],ending:events[1],bio_version:'v',stage_review:{status:'passed'}}}
 const rows=events.map((source_quote,i)=>({source_quote,description:i?'原文仅称听说可以留香，未叙述实际行动。':source_quote,required_actions:i?[]:[source_quote],speech:[],required_props:[],preconditions:{},end_state:{}}))
 const dev={status:'ABORTED',reason:'PRE_CHECK',bible:{visual_events:rows},failed_items:[{rule_id:'EVENT_STATE',field:'visual_events.1.required_actions',status:'FAIL'}]}
 assert.equal(cardOption(flow,dev,4)?.quote,events[1])
 rows[1].required_actions=['他打开木盒。']
 assert.equal(cardOption(flow,dev,4),undefined)
})
test('迁移前一事件未列本人时不以旁人动作证明其落点',()=>{
 const e={required_characters:['C2'],source_quote:'大家散开了。'}
 const link={character:'老马',key:'C1',previous:{index:0,quote:e.source_quote},current:{quote:'老马迁到新居。'}}
 assert.match(relocationRepairGuide([link],[e]),/C1.*不得用旁人/u)
 assert.equal(relocationRepairGuide([link],[{...e,required_characters:['C1']}]),'')
 assert.equal(relocationRepairGuide([{...link,current:{quote:'老马在家。'}}],[e]),'')
})
test('复审道具争议时提供实际发声时长与动作下限，保留重新否决权',()=>{
 const editor={checks:[{status:'FAIL',rule_id:'AI_MATERIAL_LOGIC_ERR',field:'visual_events[1].required_props'}]}
 const events=[{description:'抬头。',speech:[{text:'拿什么？'}]},{description:'点头。'}]
 assert.match(returnClockGuide(editor,events,2,20),/发言.*下限.*不能相加.*退回/u)
 assert.equal(returnClockGuide(editor,events,0,20),'')
 assert.equal(returnClockGuide(undefined,events,2,20),'')
})

import {reframeReview,retainRedesignLine} from '../src/crew/reframe-review.mjs'
test('同场重构按机位投影，不对 match 放宽逐字接点检查',()=>{
 const first={shot_id:'CLIP_008',scene_id:'L1',spatial_lock:{positions:[{character_id:'C2',world_mark:'甲'}]}}
 const next={shot_id:'CLIP_009',scene_id:'L1',spatial_lock:{cut_type:'reframe',layout:{points:{甲:[2,0]}},view:{eye:[0,-1],target:[0,0],hfov:45}}}
 const batch=[{...next,character_ids:['C1']}]
 assert.match(reframeReview(batch,[first,next]),/CLIP_009.*C2.*offscreen/u)
 next.spatial_lock.cut_type='match'
 assert.equal(reframeReview(batch,[first,next]),'')
})
test('重交仅沿用与原稿完全一致的同镜同场同事件原句，保留原回包',()=>{
 const base={shot_id:'CLIP_012',scene_id:'L1',event_ids:['E12'],dialogue:'我那时候刚刚回到老家。'}
 const row={...base,dialogue:'我那时侯刚刚回到老家。'}
 assert.deepEqual(retainRedesignLine(row,[base],[base]),base)
 assert.notEqual(row.dialogue,base.dialogue)
 for(const other of [{...row,event_ids:['E13']},{...row,dialogue:'他说过别的话。'}, {...row,scene_id:'L2'}])
  assert.equal(retainRedesignLine(other,[base],[base]),other)
 assert.equal(retainRedesignLine(row,[row],[base]),row)
 assert.equal(retainRedesignLine(row,[base],[base,base]),row)
})
