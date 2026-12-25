// Canonical, vendor-neutral projection. Build once from trusted role outputs,
// never from an LLM's proposed master, a rendered caption, or an audit opinion.
import {resolveToneStyle} from '../storyboard/prompt-linter.mjs'
import {describeLock,safeLock} from './spatial-fields.mjs'
import {cameraProse} from './optics.mjs'
import {fitsEdit} from './speech-clock.mjs'

const list=x=>Array.isArray(x)?x:[]
const text=x=>typeof x==='string'||typeof x==='number'?String(x).replace(/\s+/gu,' ').replace(/```/gu,'′′′').trim().replace(/[。；，,;]+$/u,''):''
const flat=x=>Array.isArray(x)?x.map(flat).filter(Boolean).join('、'):x && typeof x==='object'?Object.values(x).map(flat).filter(Boolean).join('；'):text(x)
const distinct=xs=>[...new Set(xs.map(text).filter(Boolean))]
const pick=(row,keys)=>Object.fromEntries(keys.filter(k=>row?.[k]!=null).map(k=>[k,structuredClone(row[k])]))
const opticalFields=['focal_length','full_frame_equivalent_mm','sensor_format','aperture','camera_height','camera_angle','shot_size','composition','focus_target','focus_point','depth_of_field','camera_motion','lighting','framing_must_include','lighting_contrast','light_quality','shadow_detail','lighting_change','color_temperature','white_balance','light_source']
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
const lightCue=/(?:[高中低]反差|[硬柔软]光|(?:high|low|medium)[- ]contrast|(?:hard|soft) lighting|[暖冷]?(?:顶|侧|逆|顺|主|补|烛|灯|窗|炉火|环境|钨丝|日|天)光|光源|暖光|冷光|吊灯|炉火|夕阳|晨光|夜光|\b(?:tungsten|sunlight|daylight|key light|backlight|lighting from)\b)/iu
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
// A numeric schedule is authoritative for the full utterance. Strip only
// complete rate clauses, never a local beat, a range or quoted dialogue.
export function scheduledTone(tone,rate){
  if(typeof tone!=='string' || !Number.isFinite(Number(rate)) || Number(rate)<=0)return tone
  return tone.replace(/(?:“[^”]*”|「[^」]*」|"[^"]*")|(?:^|(?<=[，,。；;]))\s*(?:(?:整体|全句|全段|平均|总体)(?:语速)?|语速)?(?:约|为|控制在)?每秒约?\s*\d+(?:\.\d+)?\s*字(?:左右)?\s*(?:[，,。；;]|$)/gu,
    s=>/^[“「"]/u.test(s)?s:'').replace(/[，,]\s*$/u,'')
}

export function soundForShot(track,{previous,next}={}){
  if(track.tone)track={...track,tone:scheduledTone(track.tone,track.rate)}
  if(typeof track.sfx!=='string' || track.sfxRoute!=='native')return track
  // Resolve only explicit adjacent sound bridges. Dialogue, quotations,
  // nonadjacent references and the original director notes stay untouched.
  const sound=track.sfx.replace(/“[^”]*”|「[^」]*」|"[^"]*"|(延续至|延续到|接至|接到|跨至|延至|承接|延续自?|接续自?|接自|沿用|上接|继续沿用|延用|下接|衔接至|切至|切到|切入|切|进入|留给|持续至|持续到|过渡到|过渡至)\s*(CLIP_\d+)\b(?:[ \t]+(?=的))?/gu,
    (match,cue,id)=>{
      if(!id)return match
      const forward=/[至到]$|^(?:下接|切入?|进入|留给)$/u.test(cue)
      return id===(forward?next:previous)?cue+(forward?'下一镜':'上一镜'):match
    })
  const fx=distinct(sound.split(/[。；，;]|(?<=声)(?:与|和)(?=轻音乐|[低深轻]?沉?钢琴|弦乐|配乐)/u).filter(s=>{
    if(!s || /^(?:[\p{Script=Han}]{0,5})(?:对白同期声|对白声|原声对白|台词声)$/u.test(s))return false
    if(/现场|演奏|琴键|琴弦|弹奏|收音机|街头|乐手|唱片机|电视机/u.test(s))return true
    if(track.music && s===track.music)return false
    return !/(?:配乐|轻音乐|背景音乐|钢琴(?:单音|旋律|压低|铺底)|弦乐(?:轻托|群|渐|相衬)|大提琴长音|BGM)/iu.test(s)
  })).join('；')
  return {...track,sfx:fx,sfxRoute:fx?'native':'none'}
}

// Only drop a redundant hold when the renderer emits the same window.
// Keep changed durations, new movement, negations and all position details.
export function cameraPathForTake(path,clip){
  const {editSec,durationSec}=clip
  if(typeof path!=='string' || !(editSec>0 && editSec<durationSec) || !fitsEdit(clip))return path
  return path.replace(/([，；,;])(?:素材余(?:量|段)|余下(\d+(?:\.\d+)?)秒)(?:继续保持|原位留稳|(?:保持|延续)(?:收势|收幅|原位|原姿态|原构图|原姿势|末态))(?=[。，；,;]|$)/gu,
    (full,_,length)=>length!=null && Math.abs(Number(length)+editSec-durationSec)>0.0005?full:'')
}

export function masterCamera(clip){
  const lock=clip.spatial?.lock
  const camera=pick({...lock?.optics,...clip.shotIR?.camera},opticalFields)
  if(!camera.shot_size && lock?.optics?.shot_size)camera.shot_size=lock.optics.shot_size
  if(lock?.optics?.camera_motion?.primary)camera.camera_motion=structuredClone(lock.optics.camera_motion)
  if(camera.camera_motion?.path)camera.camera_motion.path=cameraPathForTake(camera.camera_motion.path,clip)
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
// Director and action writer may describe one continuous operation at
// different granularity. Only elide an ordered, fully witnessed sequence
// with a single visible owner. Preserve the original evidence in 04.
function coveredOperation(body,handoff,actor){
  if(!actor || !body.includes(actor))return false
  const normalize=line=>line.replace(/^[左右]掌(?=回|托)/u,s=>s[0]+'手')
    .replace(/^([左右]手)回(?:到并托住|到|托)/u,'$1回托')
    .replace(/接稳后$/u,'接稳')
    .replace(/^双手(?:共同|一起)/u,'双手')
    .replace(/^([左右]手食指)(?:停在|放在)快门(?:按钮)?上(?:而|但)?不(?:下压|按下)$/u,'$1就位但不按快门')
  const cues=handoff.split(/[，,]/u).map(normalize)
  if(cues.length<2 || !/^[左右]手.+接稳$/u.test(cues[0]) || !/^双手/u.test(cues[1]))return false
  const lines=body.split(/[，,。；;]/u).map(line=>normalize(line.startsWith(actor)?line.slice(actor.length):line))
  const at=lines.indexOf(cues[0])
  if(at<0)return false
  let cursor=at+1
  for(const cue of cues.slice(1)){
    // A fully specified destination may occur as a later landing pose.
    // Never strip object names, hand changes or a negative condition.
    const [move,goal,...extra]=cue.split('至')
    if(extra.length || !move)return false
    const index=lines.findIndex((line,i)=>i>=cursor && (line===cue ||
      /^双手(?:举机|举起.+|抬起.+|托起.+)$/u.test(move) && line.startsWith(move+'至') && (!goal || lines.slice(i+1).includes(goal))))
    if(index<0 || lines.slice(cursor,index).some(s=>/递|交换|松手|放下|接过|移交|交给|转交|换手|再次|重新/u.test(s)))return false
    cursor=index+1
  }
  return true
}
// Match a single named actor's ordered hand movements. Do not drop an
// unmatched transfer, a negation, or a cue involving a different hand.
function coversHandoff(body,handoff,actors,owner){
  const normalize=s=>s.replace(/把(?=.{1,12}(?:放|搁|交|递))/gu,'将')
    .replace(/松开(?:手)?(?=[，,。；;]|$)/gu,'松手').replace(/上(?=松手)/gu,'后')
    .replace(/空着双手/gu,'双手空着').replace(/([左右]手)、(?=再)/gu,'$1')
    .replace(/确认(?:车身|物体)?不(?:再)?(?:倾动|晃动|动)后/gu,'确认稳固后')
    .replace(/空手(?:走|跑|移|迈步)?到(?:画[左右])?/gu,'空手到')
  const covers=(line,cue)=>{
    if(line===cue)return true
    if(cue==='双手空着上前')return /^双手空着(?:大步)?(?:跨|走|迈)(?:入|向|到)[^，,]{0,10}前/u.test(line)
    // The same support may be more specific in the filmed placement.
    const at=cue.match(/^(.{2,24}(?:靠稳|放稳|搁稳))(在)?(.{1,8}(?:旁|上|边))$/u)
    return !!at && line.startsWith(at[1]) && line.endsWith(at[3]) &&
      /^(?:在)?[\p{Script=Han}]{0,5}$/u.test(line.slice(at[1].length,-at[3].length)) && !/不|未|另|换|改|没/u.test(line)
  }
  // In a semicolon-separated list the second clause may start directly
  // with a hand. Match the entire sequence under the same explicit subject.
  if(owner && /^[左右双]手/u.test(handoff)){
    const ordered=s=>normalize(s).replace(/([左右双]手)先(?=把|将)/gu,'$1')
      .replace(/收进随身衣袋/gu,'收进衣袋').replace(/,/gu,'，')
    const sequence=ordered(handoff),count=sequence.split('，').length
    if(count>=2 && !/没|不|未|无|别|禁止/u.test(sequence)){
      for(const part of ordered(body).split(/[。；;]/u)){
        const clauses=part.split('，')
        for(const [index,clause] of clauses.entries()){
          if(!clause.startsWith(owner))continue
          const span=clauses.slice(index,index+count).join('，')
          if(span.slice(owner.length).replace(/^(?:说话|开口|回答|反问|转身)时/u,'')===sequence)return true
        }
      }
    }
  }
  const actor=actors.find(n=>handoff.startsWith(n))
  if(!actor)return false
  const cues=normalize(handoff.slice(actor.length)).split(/[，,]/u)
  if(!/^(?:左|右|双)手/u.test(cues[0]) || cues.some(c=>!c))return false
  const lines=normalize(body).split(/[，,。；;]/u)
  let seen=0,active=false
  for(let line of lines){
    line=line.replace(/^(?:画[左中右]|画面[左中右]侧?)?(?:前景|后景|背景)?/u,'')
    const who=actors.find(n=>line.startsWith(n))
    if(who){
      active=who===actor
      if(!active && !/^空手到/u.test(cues[seen]))seen=0
      line=line.slice(who.length)
    }
    if(!active)continue
    const cue=cues[seen]
    if(covers(line,cue)){
      if(++seen===cues.length)return true
    }else if(seen && /^空手到/u.test(cue) && !who)active=false
    else if(seen && /手|递|接|取|提|握|放|交/u.test(line))seen=0
  }
  return false
}
// Only 11 authors the narrative. A missing sequence is a visibly marked
// fallback, never attributed to 11. Supplement rather than concatenate every
// actor's full timeline and the previous camera's framing.
export function actionFromCrew(dir,v,performances,plan,resolve,cast=[],neighbors={}){
  const seq=v.action_sequence || {}
  const beats=distinct([seq['起势']||seq.start,seq['物理过程']||seq.process,seq['变化']||seq.change,seq['落点']||seq.end].map(flat))
  const hide=new Set(list(dir.spatial_lock?.positions).filter(p=>p?.screen_side==='offscreen').map(p=>p.character_id))
  const body=beats.length?beats.join('，'):flat(dir.action || plan.action)
  // A reviewed three-beat take was already written against the director's
  // prop_handoff. Appending that ledger after the landing replays transfers
  // and even offscreen actions from earlier scenes. The final reviewer gets
  // both sources separately. Keep the legacy supplementation for fragments.
  if(neighbors.reviewedVideo && plan?.staging && beats.length>=3 &&
    [seq.起势||seq.start,seq.物理过程||seq.process,seq.落点||seq.end].every(v=>text(v))){
    return {action:body.replace(/@?[CLP]\d{3}(?!\d)/gu,id=>resolve(id)),beats}
  }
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
  const parts=text(dir.prop_handoff).split(/([。；;])/u)
  const actors=dir.prop_handoff?distinct([...list(dir.spatial_lock?.positions),...performances].flatMap(p=>{
    const member=p?.character_id && list(cast).find(c=>c.id===p.character_id)
    return p?.character_id?[resolve(p.character_id),...list(member?.aliases).filter(n=>n.length>=2)]:[]
  })).sort((a,b)=>b.length-a.length):[]
  const visible=[...new Set([...list(dir.spatial_lock?.positions),...performances]
    .map(r=>r?.character_id).filter(id=>id && !hide.has(id)))]
  const solo=plan?.staging && detailed && visible.length===1?
    [resolve(visible[0]),...list(list(cast).find(c=>c.id===visible[0])?.aliases)]
      .find(name=>name?.length>=2 && body.includes(name)):null
  for(let i=0;i<parts.length;i+=2){
    let handoff=supplementary(parts[i].trim())[0]
    if(!handoff)continue
    // An explicit next-shot cue stays in the director's record, not
    // after the current closing pose. Never strip mixed or unknown cues.
    const future=handoff.match(/^[^，,：:。；;]{1,24}留给\s*(CLIP_\d+)$/u)
    if(future && future[1]===neighbors.next && !/不|未|勿|禁止|避免|CLIP_.*CLIP_/u.test(handoff))continue
    handoff=handoff.replace(/^承接\s*(CLIP_\d+)(?=[，,])/u,(all,id)=>id===neighbors.previous?'承接上一镜':all)
    // A continuity proposal is review evidence, not an extra beat after the
    // video writer's closing pose. Keep it in the director's review input.
    if(/^\s*(?:【衔接提案】|(?:按|根据|依照)?衔接提案\s*[，,：:])/u.test(handoff))continue
    if(!physical.test(handoff) || /无(?:交接|转移)|不交接|不转交/u.test(handoff))continue
    if(detailed && physical.test(body) && !/(?:接稳|接过|递给|交给|撤[左右]手|松手|放下|放到|归还|腾出|交还|留在|不背|空手|在地面|不在身上)/u.test(handoff))continue
    const previous=/^[；;]$/u.test(parts[i-1])?parts[i-2].trim():''
    const names=actors.filter(n=>previous.includes(n))
    const owner=names.length===1 && previous.startsWith(names[0])?names[0]:null
    if(!coversHandoff(body,handoff,actors,owner) && !coveredOperation(body,handoff,solo))cues.push(handoff)
  }
  return {action:uniqueAction(cues).replace(/@?[CLP]\d{3}(?!\d)/gu,id=>resolve(id)),beats}
}

export function buildShotMaster(source,clip,options={},lang='zh'){
  const lock=clip.spatial?.lock
  const names=new Map([...list(clip.bindings),...list(source.characters),...list(source.props),...list(source.scenes)].filter(r=>r?.name).map(r=>[r.id,{name:r.name,aliases:[r.name,...list(r.aliases)]}]))
  const camera=visualNames(masterCamera(clip),names)
  const actors=list(lock?.positions).map(p=>({...pick(p,['character_id','world_mark','screen_side']),...visualNames(pick(p,['facing','gaze_target']),names),name:names.get(p?.character_id)?.name}))
  const sound=pick(clip.audio,['speechRoute','mode','sourceMode','speaker','dialogue','timbre','accent','tone','rate','sfx','sfxRoute','music','musicRoute'])
  sound.dialogue??=clip.dialogue || '';sound.speaker??=clip.speaker || '';sound.mode??=clip.mode
  const cut={type:lock?.cut_type,in:lock?.match_in,out:lock?.match_out}
  const style=shotStyle(source.toneStyle || clip.toneStyle || options.toneStyle,camera,lang)
  return {id:clip.id,scene_id:clip.spatial?.sceneId || clip.shotIR?.director?.scene_id,duration_sec:clip.durationSec,owner,
    ...(lock?.layout?{layout:lock.layout,view:lock.view,cuts:lock.cuts}:{}),...(lock?.asymmetry?{asymmetry:lock.asymmetry}:{}),actors,camera,action:visualNames(clip.action || '',names),sound,cut,style,door:lock?.door?structuredClone(lock.door):undefined,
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
  const positions=safeLock(lock)?masterBlocking(master,clip):!lens && clip.spatial?.camera
  // English instructions already include composition and the key light.
  const extra=lang==='en'?[flat(optics.lighting?.fill_light)]:[flat(optics.composition),
    flat(typeof optics.lighting==='object'?{...optics.lighting,color_temperature:undefined}:optics.lighting)]
  return distinct([lens,positions,...extra]).join(lang==='en'?'; ':'；')
}
