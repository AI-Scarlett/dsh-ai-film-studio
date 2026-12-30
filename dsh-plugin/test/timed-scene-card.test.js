import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {planProduction} from '../src/production/plan.mjs'

const script=['16:9。晚上九点的照相馆，小林穿灰背心。','1 0-8 小林说“学校已经放假了。”',
  '2 8-16 小林拉开门，一把木椅在门边。小林说“进来吧。”','无字幕。'].join('\n')
const card='\n【场景A：照相馆】全片同一场景。'
const options={vendor:'seedance25@vercel-gateway',modality:'t2v',mode:'faithful',targetSec:16}

test('已登记的单场景按时码稿设定绑定，引用对白中的其他地名不转场',()=>{
  const raw=parseSource(script)
  const doc=parseSource(script+card)
  assert.equal(raw.scenes.length,0)
  assert.equal(doc.scenes.length,1)
  assert.equal(doc.scenes[0].name,'照相馆')
  assert.deepEqual(doc.events.map(e=>[e.locationId,e.refs]),[['L001',['L001']],['L001',['L001']]])
  assert.deepEqual(doc.events.map(({locationId,refs,...e})=>e),raw.events)
  for(const k of ['characters','dialogues','continuityNotes','toneStyle','intent'])assert.deepEqual(doc[k],raw[k])
  assert.equal(parseSource((script+card).replaceAll('照相馆','理发铺')).events[1].locationId,'L001')
})

test('单条资产、多个场景、时窗断裂及场景证据冲突均不分配场景编号',()=>{
  for(const text of [
    script,script+card.replace('全片同一场景。',''),script+card+'\n【场景B：学校】',
    script+card.replace('照相馆','学校'),script.replace('的照相馆','的“照相馆”')+card,
    script.replace('的照相馆','的照相馆和学校')+card,script.replace('8-16','9-16')+card,
    script.replace('拉开门','来到学校，拉开门')+card,script.replace('拉开门','画面切至街上，小林拉开门')+card,
    script.replace('小林拉开门','医院里，小林拉开门')+card
  ]){
    const doc=parseSource(text)
    assert.equal(doc.events.length,2,text)
    assert.ok(doc.events.every(e=>!e.locationId && !e.refs?.length),text)
  }
})

function lock(actor){
  return {
    axis_id:'entrance',camera_side:'A',camera_anchor:'门内距门框三米',camera_facing:'店门',cut_type:'reestablish',
    transition_reason:'以店门交代木椅和门的位置',match_in:'店门闭合',match_out:'店门敞开',
    positions:[{character_id:actor,world_mark:'操作位',screen_side:'auto',facing:'门外',gaze_target:'店门'}],reference_ids:[],
    layout:{points:{店门:[0,0],操作位:[-0.7,-0.5],椅位:[1,-0.3]},landmarks:['店门'],slots:[],
      openings:[{place:'店门',kind:'门',operation:'单扇向内拉开',passable:true}],
      furniture:[{name:'木椅',count:1,places:['椅位'],facing:'朝向店门'}]},
    view:{eye:[0,-3],target:[0,0],hfov:54},
    door:{id:'店门',active_leaf:'single',hinge_side:'left',swing:'inward',view_side:'inside',actor_id:actor,
      actor_side:'inside',motion:'pull',from:'closed',to:'open'},
    optics:{camera_facing:'店门',composition:'门框居中',focus_target:'门框',depth_of_field:'中等景深',
      lighting:'顶灯',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'门框浅影',color_temperature:'4000K',
      focal_length:'35mm',aperture:'f/4',camera_height:'眼平',camera_angle:'平视',shot_size:'中全景',
      framing_must_include:['门框','手','木椅'],camera_motion:{primary:'固定机位'}}
  }
}

test('手工绑定不能替代门扇参数、复用旧哈希、放行错误施力方向或代替审批',async()=>{
  const run=(text,edits)=>planProduction({text,options,edits})
  const edit=p=>{
    const c=p.clips.find(c=>c.spatial.hinged)
    return {[c.id]:{sourceHash:c.sourceHash,spatialLock:lock(p.source.characters[0].id)}}
  }
  const original=await run(script),declared=await run(script+card)
  for(const p of [original,declared])assert.ok(p.issues.some(i=>i.code==='spatial_unresolved' && i.severity==='error'))
  const unbound=await run(script,edit(original))
  assert.ok(unbound.issues.some(i=>i.code==='spatial_conflict' && i.message.includes('scene_id')))
  await assert.rejects(()=>run(script+card,edit(original)),/过期修订/u)
  const edits=edit(declared)
  const result=await run(script+card,edits)
  assert.equal(result.status,'draft',JSON.stringify(result.issues))
  assert.ok(result.clips.every(c=>c.spatial.sceneId==='L001'))
  assert.equal(result.approved,false)
  assert.equal(result.totalSec,16)
  Object.values(edits)[0].spatialLock.door.motion='push'
  const bad=await run(script+card,edits)
  assert.ok(bad.issues.some(i=>i.severity==='error' && i.message.includes('应为 pull')))
})
