import {hiddenProp} from '../crew/reference-coverage.mjs'
import {ensembleLayout} from './ensemble-layout.mjs'
import {costumeForClip} from './costume-scope.mjs'
import {lightSource,temperature} from './lighting.mjs'
import {assetAlias} from '../exporters/copy-prompt.mjs'

const words=values=>values.filter(v=>typeof v==='string'&&v.trim()).join('、')
const cell=v=>typeof v==='string'?v.replace(/[\r\n]+/gu,' ').replaceAll('|','／').replaceAll('<','‹').replaceAll('>','›').replaceAll('\x60','′').trim():''
const row=values=>'| '+values.map(cell).join(' | ')+' |'
function table(title,keys,rows){
  return rows.length?['','### '+title,'',row(keys),row(keys.map(()=>'---')),...rows.map(row)]:[]
}

// Render only evidence from this delivery, outside the text sent to a vendor.
// Missing fields stay empty. A trajectory is a single joint four-field record
// unless both boundary states were actually delivered.
function inheritance(clip,camera){
  const state=x=>['位置：'+cell(x.position_and_orientation),'动作接点：'+cell(x.action_endpoint),
    '道具：'+cell(x.prop_state),'运镜惯性：'+cell(x.camera_inertia)].join('；')
  if(clip.startState || clip.endState)return '起始状态：'+state(clip.startState||{})+'；结束状态：'+state(clip.endState||{})
  const director=clip.shotIR?.director||{},lock=director.spatial_lock||{},motion=camera.camera_motion
  const people=Array.isArray(lock.positions)?lock.positions:[]
  const places=people.filter(p=>p?.facing && (p.world_mark || p.screen_side)).map(p=>words([p.character_id,p.world_mark||p.screen_side,p.facing]))
  return state({
    position_and_orientation:places.length===people.length?words(places):'',
    action_endpoint:lock.match_in && lock.match_out?lock.match_in+' → '+lock.match_out:'',
    prop_state:director.prop_handoff,
    camera_inertia:typeof motion==='string'?motion:words([motion?.primary,motion?.speed,motion?.end_framing])
  })
}
const detail=values=>words(values).replace(/([。！？；])、/gu,'$1')
const list=v=>Array.isArray(v)?v:[]

// A composite occupies one slot, alone or after the direct references. An ambiguous source
// list must never provide partial evidence for costume, prop or voice rows.
function layoutSources({clips,assets,layoutMasters=assets}){
  const layouts=new Map()
  for(const c of list(clips)){
    if(!c?.id || c.sourceKind!=='crew' || !list(c.bindings).length ||
      ['t2v','i2v','start_end','v2v'].includes(c.modality))continue
    const b=c.bindings.at(-1)
    if(c.bindings.length>1 && (!['multi_ref','ref_video'].includes(c.modality) ||
      !ensembleLayout(b,c.bindings.slice(0,-1).map(a=>a.id),id=>list(layoutMasters).find(a=>a.id===id && a.kind!=='layout'))))continue
    if(b?.kind!=='layout' || b.parentId || !cell(b.id) || !cell(b.name))continue
    const ids=list(b.componentIds)
    if(!ids.length || ids.includes(b.id) || new Set(ids).size!==ids.length || ids.some(id=>{
      if(!cell(id) || cell(id)!==id || id.includes('、'))return true
      const matches=list(layoutMasters).filter(a=>a?.id===id)
      const master=matches[0]
      return matches.length!==1 || !cell(master.name) || master.name===id || master.parentId ||
        list(master.componentIds).length || !['character','scene','prop'].includes(master.kind)
    }))continue
    const ref=c.referenceList===undefined?b:list(c.referenceList).at(-1)
    if(c.referenceList!==undefined && (list(c.referenceList).length!==c.bindings.length ||
      ref?.kind!=='layout' || ref.id!==b.id || ref.name!==b.name))continue
    const alias=assetAlias(ref)
    if(alias)layouts.set(c,{id:b.id,alias,ids})
  }
  return layouts
}

// Join 09 by explicit shot/holder IDs. Costume IDs are records belonging
// to a character, never additional image slots. No guessed outfit changes.
export function continuityLinks(result,layouts=layoutSources(result)){
  const {clips,propRecords,roleEvidence}=result
  const costumes=list(roleEvidence).filter(r=>r && (r.role===undefined || r.role==='09')).flatMap(r=>list(r.costumes))
  const writers=list(roleEvidence).filter(r=>r && (r.role==='01' || r.role===undefined && Array.isArray(r.sceneBlocks)))
  const blocks=writers.length===1?writers[0].sceneBlocks:undefined
  const wearers=new Set(costumes.map(g=>g?.character_id).filter(Boolean))
  const links=[]
  for(const c of list(clips)){
    if(!c?.id || c.sourceKind!=='crew')continue
    const bound=new Set(list(c.bindings).flatMap(r=>[r?.id,r?.parentId]).filter(Boolean))
    const components=layouts.get(c)?.ids||[]
    // These two columns describe the whole shot, not an inferred action
    // by a particular wearer. A costume may be the only row for this shot.
    const video=c.shotIR?.video
    const seq=(!video?.shot_id || video.shot_id===c.id) && video?.action_sequence
    const start=seq?.起势||seq?.start||'',end=seq?.落点||seq?.end||''
    for(const actor of wearers){
      if(!bound.has(actor) && !components.includes(actor))continue
      const v=costumeForClip(c,actor,costumes,blocks)
      if(!v)continue
      links.push([c.id,v.costume_id,'服装档案随角色核对',v.character_id,detail([v.description,v.condition]),start,end])
    }
    for(const p of list(propRecords)){
      if(!p?.prop_id)continue
      for(const s of list(p.state_timeline)){
        if(s?.shot_id!==c.id)continue
        const use=hiddenProp(s)?'画外登记':bound.has(p.prop_id)?'道具参考':
          components.includes(p.prop_id)?'道具合成参考':'道具登记，未直接挂图'
        links.push([c.id,p.prop_id,use,Array.isArray(s.holder)?words(s.holder):s.holder,detail([s.position,s.condition]),start,end])
      }
    }
  }
  return links
}
export function productionTables(result){
  const {clips,assets}=result
  const layouts=layoutSources(result)
  const shots=clips.filter(c=>c.sourceKind==='crew' && c.shotIR?.camera).map(c=>{
    const v=c.shotIR.camera
    return [c.id,v.shot_size,v.focal_length,v.aperture,v.camera_height,v.camera_angle,v.composition,
      Array.isArray(v.framing_must_include)?words(v.framing_must_include):v.framing_must_include,
      v.focus_target,v.depth_of_field,lightSource(v),temperature(v),v.camera_motion?.primary??v.camera_motion,
      v.lighting_contrast,v.light_quality,v.shadow_detail,inheritance(c,v)]
  })
  const scenes=assets.filter(a=>a.kind==='scene' && a.sceneLight).map(a=>{
    const v=a.sceneLight
    return [a.id,v.light_source,v.color_temperature,v.lighting_contrast,v.light_quality,v.shadow_detail,v.lighting_purpose]
  })
  // Voice-only characters have source IDs and exact original dialogue,
  // but must never consume a visual slot merely to close a coverage check.
  const voices=clips.flatMap(c=>{
    if(c.sourceKind!=='crew' || c.mode!=='voice_over' || !c.speaker || !c.dialogue || c.audio?.speechRoute!=='native')return []
    const t=list(result.source?.dialogues).filter(t=>list(c.dialogueIds).includes(t.id) && t.mode===c.mode &&
      t.speaker===c.speaker && t.text===c.dialogue && t.characterId)
    return t.length===1 && !layouts.get(c)?.ids.includes(t[0].characterId) &&
      !list(c.bindings).some(b=>b.id===t[0].characterId || b.parentId===t[0].characterId)?
      [[c.id,t[0].characterId,c.speaker,c.dialogue]]:[]
  })
  return [
    ...table('逐镜摄影与状态继承',['镜号','景别','焦距','光圈','机高','角度','构图','必入画','焦点','景深','主光','色温','运镜','反差','光质','阴影','状态继承'],shots),
    ...table('服装与道具逐镜核对依据',['镜号','档案 ID','登记方式','人物或持有人','09 状态','11 全镜起势','11 全镜落点'],continuityLinks(result,layouts)),
    ...table('合成参考图来源',['镜号','合成图 ID','固定挂图名','来源主资产 ID'],
      [...layouts].map(([c,b])=>[c.id,b.id,b.alias,b.ids.join('、')])),
    ...table('原声画外音依据',['镜号','角色 ID','发言人','原句'],voices),
    ...table('场景灯光登记表',['场景 ID','主光','色温','反差','光质','阴影','叙事作用'],scenes)
  ]
}
