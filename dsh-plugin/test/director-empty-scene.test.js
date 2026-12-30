import test from 'node:test'
import assert from 'node:assert/strict'
import {directorOrder} from '../src/crew/director-order.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
const shot={shot_id:'CLIP_001',character_ids:[],prop_ids:[],dialogue_ids:[],dialogue_mode:'none',action:'商户催货，货物未送达',staging:{timeline:[]}}
const row={audience_focus:'仓库门口',edit_cue:'末尾切向仓库内。',spatial_lock:{camera_anchor:'仓库门口',camera_facing:'朝向仓库内部'},shot_id:shot.shot_id,action:'空场保持稳定。',camera:'只交代仓库空间。',sound_design:'仅环境声，无对白。',goal:'让观众先理解货物未送达。',info_change:'揭示货物未送达。',narrative_purpose:'以货物未送达的事实建立冲突。'}
test('无人无声源的空间空镜不能声称揭示未发生的交付',()=>{
 assert.deepEqual(directorOrder(shot,row).map(([field])=>field),['info_change','goal','narrative_purpose'])
 const next={...shot,action:'掌柜尚未还款。'}
 assert.deepEqual(directorOrder(next,{...row,info_change:'交代掌柜尚未还款。'}).map(([field])=>field),['info_change'])
})
test('地点、后镜才揭示或存在具体声画线索，留给导演逐项核对',()=>{
 for(const change of [{prop_ids:['P1']},{character_ids:['C1']},{dialogue_ids:['D1']},{dialogue_mode:'voice_over'},{staging:{timeline:[{cue:'空柜'}]}},{action:'仓库里没有人。'}])
  assert.deepEqual(directorOrder({...shot,...change},row),[])
 for(const change of [{camera:'构图露出登记表。'},{sound_design:'传来广播说明货物未送达。'},{action:'空镜中有字幕说明。'},{goal:'仅建立空间。',info_change:'下一镜才揭示货物未送达。',narrative_purpose:'不在此镜交代货物未送达。'}])
  assert.deepEqual(directorOrder(shot,{...row,...change}),[])
})
test('自动导演复核不能用通过结论覆盖空场信息矛盾',async()=>{
 const run=async candidate=>reviewCrewBatch({role:ROLES.find(r=>r.id==='04'),batch:[shot],draft:{shots:[candidate]},
  autoDraft:true,vendor:'seedance25@vercel-gateway',checkShot:()=>[],selection:{provider:'fixture',model:'offline'},
  bridge:{stageReview:true,completeJson:async()=>({decision:'pass',issues:[],patches:[]})}})
 await assert.rejects(run(row),/空镜/)
 await run({...row,info_change:'建立仓库空间。',goal:'明确地点。',narrative_purpose:'为后镜交代地点。'})
})
