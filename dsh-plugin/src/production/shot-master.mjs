// Canonical, vendor-neutral projection. Build once from trusted role outputs,
// never from an LLM's proposed master, a rendered caption, or an audit opinion.
import {resolveToneStyle} from '../storyboard/prompt-linter.mjs'
import {describeLock,safeLock} from './spatial-fields.mjs'
import {cameraProse} from './optics.mjs'

const list=x=>Array.isArray(x)?x:[]
const text=x=>typeof x==='string'||typeof x==='number'?String(x).replace(/\s+/gu,' ').replace(/```/gu,'′′′').trim().replace(/[。；，,;]+$/u,''):''
const flat=x=>Array.isArray(x)?x.map(flat).filter(Boolean).join('、'):x && typeof x==='object'?Object.values(x).map(flat).filter(Boolean).join('；'):text(x)
const distinct=xs=>[...new Set(xs.map(text).filter(Boolean))]
const pick=(row,keys)=>Object.fromEntries(keys.filter(k=>row?.[k]!=null).map(k=>[k,structuredClone(row[k])]))
const opticalFields=['focal_length','full_frame_equivalent_mm','sensor_format','aperture','camera_height','camera_angle','shot_size','composition','focus_target','focus_point','depth_of_field','camera_motion','lighting','framing_must_include','color_temperature','white_balance','light_source']
const owner=Object.freeze({timing:'00',dialogue:'00',voice:'03',scene_id:'04',actors:'04',cut:'04',door:'04',camera:'05',delivery:'06',reference_ids:'10',action:'11'})

// Keep bilingual descriptions grouped: a comma inside a translation is NOT a
// boundary. Never remove a clause containing unrelated locked texture / genre.
function splitStyle(style){
  let depth=0,start=0
  const chunks=[]
  for(let i=0;i<style.length;i++){
    const ch=style[i]
    if(ch==='（'||ch==='(')depth++
    if(ch==='）'||ch===')')depth=Math.max(0,depth-1)
    if(!depth && /[，、,；;。]/u.test(ch)){chunks.push([start?style[start-1]:'',style.slice(start,i)]);start=i+1}
  }
  chunks.push([start?style[start-1]:'',style.slice(start)])
  return chunks
}
const depthCue=/(?:浅|深|大|小|中等?|极浅|极深)景深|背景(?:柔焦|虚化)|全景清晰|散景|\b(?:bokeh|(?:shallow|deep) (?:focus|depth of field|dof))\b/iu
const focusCue=/^(?:焦点(?:在|落|锁|对)|对焦|聚焦|focus (?:on|at))/iu
const tempCue=/(?:色温|白平衡|\b\d{3,5}\s*[kK]\b|\bwhite balance\b)/iu
const lightCue=/(?:[暖冷]?(?:顶|侧|逆|顺|主|补|烛|灯|窗|炉火|环境|钨丝|日|天)光|光源|暖光|冷光|吊灯|炉火|夕阳|晨光|夜光|\b(?:tungsten|sunlight|daylight|key light|backlight|lighting from)\b)/iu
const immutableCue=/胶片|电影|颗粒|皮肤|纹理|质感|写实|现实|时代|禁止|严禁|不得|no\b|film|grain|realism|texture|cinematic/iu
export function shotStyle(global,camera={},lang='zh'){
  const base=resolveToneStyle({tone_style:text(global).replace(/^Tone & Style:\s*/iu,'')},{lang})
  const depth=text(camera.depth_of_field),focus=text(camera.focus_target || camera.focus_point)
  const light=flat(camera.lighting) || text(camera.light_source)
  const temp=text(camera.color_temperature || camera.white_balance) || (tempCue.test(light)?light:'')
  if(!depth && !focus && !light && !temp)return base
  let result=''
  for(const [delimiter,part] of splitStyle(base)){
    const cue=part.trim()
    const local=(depth && depthCue.test(cue)) || (focus && focusCue.test(cue)) || (light && lightCue.test(cue)) || (temp && tempCue.test(cue))
    if(/^(?:禁止|严禁|不得|避免|不使用|no\b|avoid\b)/iu.test(cue)){result+=(result?delimiter:'')+part;continue}
    if(local && !immutableCue.test(cue))continue
    if(local && immutableCue.test(cue) && depth && depthCue.test(cue)){
      // In a mixed style phrase retain the film stock/texture and remove only
      // the overridable optical default, not the rest of the sentence.
      const remaining=part.replace(/(?:极|超|较)?(?:浅|深|大|小|中等?)景深(?:虚化)?(?:（[^）]*）)?|\b(?:shallow|deep) (?:depth of field|focus|dof)\b/giu,'').replace(/(?:与|和|配合|并用|采用|\s+and\s*)$/iu,'').trim()
      if(remaining)result+=(result?delimiter:'')+remaining
      continue
    }
    result+=(result?delimiter:'')+part
  }
  return result.trim() || resolveToneStyle({},{lang})
}

// A description can mention live music, so strip only score cues not intended
// for the location track. Keep stage dialogue and actual instrument noises.
export function soundForShot(track){
  if(typeof track.sfx!=='string' || track.sfxRoute!=='native')return track
  const fx=distinct(track.sfx.split(/[。；，;]|(?<=声)(?:与|和)(?=轻音乐|[低深轻]?沉?钢琴|弦乐|配乐)/u).filter(s=>{
    if(!s || /^(?:[\p{Script=Han}]{0,5})(?:对白同期声|对白声|原声对白|台词声)$/u.test(s))return false
    if(/现场|演奏|琴键|琴弦|弹奏|收音机|街头|乐手|唱片机|电视机/u.test(s))return true
    if(track.music && s===track.music)return false
    return !/(?:配乐|轻音乐|背景音乐|钢琴(?:单音|旋律|压低|铺底)|弦乐(?:轻托|群|渐|相衬)|大提琴长音|BGM)/iu.test(s)
  })).join('；')
  return {...track,sfx:fx,sfxRoute:fx?'native':'none'}
}

export function masterCamera(clip){
  const lock=clip.spatial?.lock
  const camera=pick({...lock?.optics,...clip.shotIR?.camera},opticalFields)
  if(lock?.optics?.camera_motion?.primary)camera.camera_motion=structuredClone(lock.optics.camera_motion)
  return {...camera,...pick({...clip.shotIR?.camera,...lock},['camera_anchor','camera_facing'])}
}

// Human-facing fields can reference stable IDs in the source data. Translate
// only registered IDs in the visual prose; never touch slots or quoted speech.
function visualNames(value,lookup){
  if(Array.isArray(value))return value.map(v=>visualNames(v,lookup))
  if(value && typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,visualNames(v,lookup)]))
  if(typeof value!=='string')return value
  return value.replace(/(?:不越过?|保持|沿|位于)?L\d{3}(?:_C\d{3}-C\d{3})?[^，。；\s]{0,8}轴(?:线)?[AB]?侧?/gu,'保持同侧取景')
    .replace(/@?([CLP]\d{3})(?!\d)/gu,(all,id,index,raw)=>{
      const n=lookup.get(id)
      if(!n)return all
      const before=raw.slice(0,index),after=raw.slice(index+all.length)
      return n.aliases.some(a=>a && a.length>=2 && (before.endsWith(a) || after.startsWith(a)))?'':n.name
    })
}

const notAnAction=/^(?:(?:本镜|当前镜头|此处|本场|画面中)?(?:无(?:需|人|对白|发言|听者|动作|交接|道具|物品|可见|相关|额外|变化|台词|反应|声源|打断)|不适用|无$|无。|同上|待核|待确认|未知|没有|不新增|无须)|(?:none|n\/a)\b)/iu
const instruction=/画外声源|没有听者|无需反应|不补写|不设计|不作|不额外|不替|本镜为说话|当前发言人|保持画外|无需交接|不再复述|不重复|前镜|上镜|下镜|台词|不跟读|不要|禁止|交给\d|焦距|光圈|\b\d+\s*mm\b|(?:^|[，。])切(?:至|到|回)|(?:配乐|后期|字幕|音效|环境声)/iu
const physical=/捧|端起|托住|握|接稳|接过|递|放置|提起|提着|牵|手|持有|持机|手持|收起|拎|触碰|放在|放下|放到|扶|揽|抱|交还|脱下|穿好|松开|按住|留在|不背|在地面|不在身上/u
function supplementary(v){return text(v).split(/[。；;]/u).filter(t=>t && !notAnAction.test(t) && !instruction.test(t) && !/[“”「」]/u.test(t))}
function uniqueAction(cues){
  const result=[]
  for(const cue of cues){
    const s=text(cue)
    if(!s || result.some(old=>old===s || (s.length>3 && old.includes(s))))continue
    result.push(s)
  }
  return result.join('；')
}
// Only 11 authors the narrative. A missing sequence is a visibly marked
// fallback, never attributed to 11. Supplement rather than concatenate every
// actor's full timeline and the previous camera's framing.
export function actionFromCrew(dir,v,performances,plan,resolve){
  const seq=v.action_sequence || {}
  const beats=distinct([seq['起势']||seq.start,seq['物理过程']||seq.process,seq['变化']||seq.change,seq['落点']||seq.end].map(flat))
  const hide=new Set(list(dir.spatial_lock?.positions).filter(p=>p?.screen_side==='offscreen').map(p=>p.character_id))
  const body=beats.length?beats.join('，'):flat(dir.action || plan.action)
  const cues=[body]
  const detailed=beats.length>=3 && beats.some(s=>/[，；。]/u.test(s))
  const reaction=supplementary(dir.reaction)[0]
  if(reaction && !detailed)cues.push(reaction)
  for(const p of performances){
    if(!p?.character_id || hide.has(p.character_id))continue
    const actor=resolve(p.character_id)
    const listening=supplementary(p.listening_response)[0]
    const movement=list(p.micro_timeline).flatMap(m=>supplementary(m?.action || m?.motion || m))[0]
    const detail=detailed?'':(listening || movement)
    if(!detail || body.includes(detail))continue
    // A whole sentence may describe another person or an off-screen voice;
    // prefix the actor only to a bare motion, never to someone else's name.
    if(!actor || detail.includes(actor))cues.push(detail)
    else if(/^(?:微|略|轻|缓|目光|眼|视线|头|手|嘴|唇|眉|点头|停|抬|低|看|望|转|侧|闭|凝|皱|吸|呼|松|伸|收|垂|抓|捏|动作|肩|身)/u.test(detail))cues.push(`${actor}${detail}`)
  }
  for(const handoff of supplementary(dir.prop_handoff)){
    if(!physical.test(handoff) || /无(?:交接|转移)|不交接|不转交/u.test(handoff))continue
    if(detailed && physical.test(body) && !/(?:接稳|松手|放下|放到|归还|腾出|交还|留在|不背|空手|在地面|不在身上)/u.test(handoff))continue
    cues.push(handoff)
  }
  return {action:uniqueAction(cues).replace(/@?[CLP]\d{3}(?!\d)/gu,id=>resolve(id)),beats}
}

export function buildShotMaster(source,clip,options={},lang='zh'){
  const lock=clip.spatial?.lock
  const names=new Map([...list(clip.bindings),...list(source.characters),...list(source.props),...list(source.scenes)].filter(r=>r?.name).map(r=>[r.id,{name:r.name,aliases:[r.name,...list(r.aliases)]}]))
  const camera=visualNames(masterCamera(clip),names)
  const actors=list(lock?.positions).map(p=>({...pick(p,['character_id','screen_side']),...visualNames(pick(p,['facing','gaze_target']),names),name:names.get(p?.character_id)?.name}))
  const sound=pick(clip.audio,['speechRoute','mode','sourceMode','speaker','dialogue','timbre','accent','tone','rate','sfx','sfxRoute','music','musicRoute'])
  sound.dialogue??=clip.dialogue || '';sound.speaker??=clip.speaker || '';sound.mode??=clip.mode
  const cut={type:lock?.cut_type,in:lock?.match_in,out:lock?.match_out}
  const style=shotStyle(source.toneStyle || clip.toneStyle || options.toneStyle,camera,lang)
  return {id:clip.id,scene_id:clip.spatial?.sceneId || clip.shotIR?.director?.scene_id,duration_sec:clip.durationSec,owner,
    actors,camera,action:visualNames(clip.action || '',names),sound,cut,style,door:lock?.door?structuredClone(lock.door):undefined,
    reference_ids:list(clip.bindings).map(b=>b.id)}
}

export function masterBlocking(master,clip){
  const lock=clip.spatial?.lock
  if(!safeLock(lock))return ''
  const resolver=id=>clip.bindings?.find(b=>b.id===id)?.name || master.actors.find(a=>a.character_id===id)?.name || id
  const positions=describeLock({...lock,positions:master.actors,door:master.door},resolver,{positionsOnly:true})
  // Match cuts can carry an occupied hand / contact across the cut. Other
  // transitions may refer to an entirely different shot, not this setup.
  const contact=master.cut.type==='match'?supplementary(master.cut.in).filter(s=>physical.test(s) && !master.action.includes(s) && !/构图|机位|近景|特写|画外|取景框|反打/u.test(s) && !master.actors.some(a=>a.screen_side==='offscreen' && [a.name,a.character_id].some(n=>n && s.includes(n)))):[]
  return distinct([positions,...contact]).join('；')
}

export function masterCameraText(master,clip,lang){
  const lock=clip.spatial?.lock, optics=master.camera
  const lens=cameraProse(optics,lang)
  if(!safeLock(lock))return distinct([lens,flat(optics.composition),flat(optics.lighting),!lens && clip.spatial?.camera]).join('；')
  const positions=masterBlocking(master,clip)
  return distinct([lens,positions,flat(optics.composition),flat(optics.lighting)]).join(lang==='en'?'; ':'；')
}
