import { capabilityFor } from '../storyboard/vendor-capabilities.mjs'
import { vendorAllowedDurations } from '../storyboard/engine.mjs'
import { supportsNativeAudio } from '../storyboard/audio-policy.mjs'
import { normalizeModality } from '../storyboard/modalities.mjs'

const list = a => Array.isArray(a) ? a : []
const idFor = (prefix, index) => prefix + String(index + 1).padStart(3, '0')
const unique = values => [...new Set(values.filter(Boolean))]

// Only the dramatic action is filmable; keep captions, dialogue and camera
// transitions in their respective source records, never in the visual prose.
function performance(text, lines) {
  let value = String(text || '')
  for (const line of lines) if (line.text) value = value.replaceAll(line.text, '')
  return value.replace(/字幕[：:]\s*(?:“[^”]*”|「[^」]*」|"[^"]*"|[^。；\n）]*)[。；]?/gu, '')
    .replace(/（\s*）/gu,'').replace(/[（）]/gu,'')
    .replace(/^(?:⚬|[-*•])?\s*(?:场景|动作|画面与动作|画面动作|特写镜头|全景收尾|后景家人反应|一家四口反应|父母反应|视频提示词|景别与运镜)[：:]\s*/u,'')
    .replace(/(?:画面|镜头)?(?:切至|反切至|切换到|切到|切向|转场至|硬切至?|切(?=正反打|中景|全景|手部|面部|近景|特写))/gu,'；')
    .replace(/(?:正反打|蒙太奇|分屏|“”|""|「」|（\s*）)/gu,'')
    .replace(/(?:画外音\/|旁白\/)/gu,'').replace(/[：:，、；。\s]+$/u,'').replace(/^[：:，、；。\s]+/u,'').trim()
}

// A suggested storyboard is not a second screenplay. Only attach reference
// metadata on explicit links or matching visible words in the same act.
function referenceFor(event, shots, evidence) {
  const explicit = shots.find(s=>s.id===event.shotId || list(s.eventIds).includes(event.id))
  if (explicit) return explicit
  const candidates = shots.filter(s=>event.act == null || s.act == null || s.act===event.act)
  const words = unique(evidence.slice(0,512).match(/[\p{Script=Han}]{2}|[a-z]{4,}/giu) || [])
  let best, score = 1
  for (const shot of candidates) {
    const haystack = `${shot.title} ${shot.text}`
    const weight = words.reduce((sum,word)=>sum+Number(haystack.includes(word)),0)
    if (weight>score) { score=weight; best=shot }
  }
  return best
}

export function buildMaster(source, options={}) {
  const lines = list(source.dialogues), shots = list(source.shots)
  const events = list(source.events).slice()
  const byId = new Map(lines.map(d=>[d.id,d]))
  const linked = new Set(events.flatMap(e=>list(e.dialogueIds)))
  const eventIds = new Set(events.map(e=>e.id))
  for (const line of lines) {
    if (linked.has(line.id) || eventIds.has(line.eventId)) continue
    const row = {line:line.line,act:line.act,direction:line.direction,dialogueIds:[line.id]}
    const at = events.findIndex(e=>e.line>line.line)
    events.splice(at<0 ? events.length : at,0,row)
  }
  if (!events.length) events.push(...shots.map(s=>{
    const rows=String(s.text || '').split(/\r?\n/u)
    const details=rows.find(row=>/^detailed_description:/u.test(row))?.replace(/^detailed_description:\s*/u,'')
    const prose=rows.filter(row=>!/^(?:景别与运镜|参考资产|挂图清单|时间范围|制作备注|时长|对白|厂商)[：:]/u.test(row)).join('。')
    return {...s,id:undefined,shotId:s.id,text:details || prose || s.title}
  }))
  const lineIds = new Map()
  for (const d of lines) if (d.eventId) {
    if (!lineIds.has(d.eventId)) lineIds.set(d.eventId,[])
    lineIds.get(d.eventId).push(d.id)
  }
  const master=[]
  for (const e of events) {
    const dialogueIds=unique([...list(e.dialogueIds),...list(lineIds.get(e.id))])
    const spoken=dialogueIds.map(id=>byId.get(id)).filter(Boolean)
    const d=spoken[0]
    const embedded=e.shotId && shots.find(s=>s.id===e.shotId && list(s.eventIds).includes(e.id))
    if (embedded) {
      // An inline shot already owns its dialogue and reaction beats. Never
      // move a voice-over to a previous silent shot or re-rank by similarity.
      master.push({id:idFor('M',master.length),title:embedded.title,act:e.act,line:e.line,
        eventIds:[e.id],dialogueIds,dependsOn:[...list(e.dependsOn)],sourceShotId:embedded.id,
        camera:embedded.camera,action:embedded.action,refs:[...embedded.refs],toneStyle:source.toneStyle || '',
        sourceDurationSec:Math.max(0,embedded.endSec-embedded.startSec) || 0,
        parts:stageShot(source,embedded,spoken)})
      continue
    }
    let action=performance(e.direction || d?.direction || e.text,spoken)
    if (d?.mode==='voice_over') action=''
    else if (d?.speaker && !action.startsWith(d.speaker)) action=d.speaker+action
    const ref = referenceFor(e,shots,`${action} ${spoken.map(row=>row.text).join(' ')}`)
    const title = e.title || action.split(/[，。；]/u)[0].slice(0,32) || ref?.title || d?.speaker || `镜头 ${master.length+1}`
    const prev=master.at(-1)
    // Narration belongs to the current image, not to a new speaking face.
    if (d?.mode==='voice_over' && prev && prev.act===e.act && !prev.dialogueIds.length) {
      if (e.id) prev.eventIds.push(e.id)
      prev.dialogueIds.push(...dialogueIds)
      prev.setting=false
      continue
    }
    const setting=/^场景[：:]/u.test(e.text) && !dialogueIds.length
    const combined=prev?.setting && !setting && prev.act===e.act
    if (combined) master.pop()
    master.push({id:idFor('M',master.length),title,action,act:e.act,line:e.line,setting,environment:combined ? prev.action : '',eventIds:unique([...(combined ? prev.eventIds : []),e.id]),dialogueIds,
      dependsOn:combined ? prev.dependsOn : [...list(e.dependsOn)],sourceShotId:ref?.id || '',refs:unique([...list(e.refs),...list(ref?.refs)]),
      toneStyle:source.toneStyle || '',sourceDurationSec:ref ? Math.max(0,ref.endSec-ref.startSec) || 0 : 0})
  }
  return master
}

const cameraCut=/(?:[，,。；;\s→]+|^)(?:再|随后|然后)?(?:镜头)?切(?:换至|至|到|换|回)?|(?<=景|特写)切(?:至|到)?/u
const trimBeat=s=>String(s || '').replace(/^[，、。；：,;\s]+|[，、。；：,;\s]+$/gu,'')

// A physical or editorial transition can require multiple clips even when the
// line itself fits. Only use the alternate video prose as a fallback, never
// concatenate two descriptions of the same performance.
function stageShot(source,shot,spoken) {
  const action=trimBeat(shot.action)
    .replace(/说到[“「"][^”」"]+[”」"](?:时)?[，,]?/gu,'')
    .replace(/一听[“「"][^”」"]+[”」"]字/gu,'闻言')
    .replace(/[“”「」"]/gu,'')
    .replace(/(?:最后|随后|然后)?切回[^。；：]*镜头(?:（[^）]*）)?[：:]/gu,'；')
    .replace(/(?:镜头)?切(?:换至|换到|至|到)/gu,'；')
  const places=shot.refs.filter(id=>list(source.scenes).some(s=>s.id===id))
  const cameras=String(shot.camera || '').split(cameraCut).map(s=>trimBeat(s).replace(/^(?:先拍|先)/u,'').replace(/正反打[。]?/gu,''))
  const changesPlace=places.length>1 && cameras.length>1
  const parts=[]
  const add=(text,line,index=0)=>{
    const camera=cameras[index] || (cameras.length===1 && !/切回/u.test(shot.action) ? cameras[0] : '')
    const refs=shot.refs.filter(id=>!changesPlace || !places.includes(id) || id===places[Math.min(index,places.length-1)])
    const clean=trimBeat(text).replace(/^(随后|接着|此时)/u,'')
    const visual=performance(clean || line?.direction || shot.title,spoken)
    parts.push({action:visual,camera,refs,dialogueIds:line?[line.id]:[],sfx:parts.length?undefined:shot.sfx,music:shot.music})
  }
  // A change of speaker is a stronger boundary than a descriptive semicolon.
  // When available, partition by explicit names instead of reusing a whole
  // group on each reaction or manufacturing another speaker's action.
  const beats=action.split(spoken.length>1 || places.length>1 ? /[；;。]/u : /[；;]/u).map(trimBeat).filter(Boolean)
  if (spoken.length>1) {
    let offset=0
    const starts=spoken.map((d,i)=>{
      if(!i) return 0
      const person=list(source.characters).find(c=>c.id===d.characterId)
      const names=unique([d.speaker,...list(person?.aliases),d.speaker.replace(/^\d+岁(?:老)?/u,'')])
      const at=beats.findIndex((v,j)=>j>offset && names.some(n=>v.startsWith(n)))
      offset=at>offset ? at : Math.min(beats.length,offset+1)
      return offset
    })
    spoken.forEach((line,i)=>add(beats.slice(starts[i],starts[i+1]).join('，'),line,i))
  } else {
    const line=spoken[0]
    const partsByScene=changesPlace || cameras.length>1 || /切回|听完[，,]|拍完|随后反应/u.test(shot.action)
    let sequence=partsByScene ? beats : [beats.join('，')]
    if (partsByScene && sequence.length===1) {
      const split=action.split(/(?<=[。，,])(?=(?:此时|随后|这时|然后|进屋时|出门后|入内后|进入室内))/u)
      if(split.length>1) sequence=[trimBeat(split[0]),trimBeat(split.slice(1).join(''))]
    }
    if(changesPlace && sequence.length===1) {
      const alt=shot.prompt.split(/(?:镜头)?切(?:换至|换到|至|到)/u)
      if(alt.length>1) sequence=alt.map(trimBeat)
    }
    // An explicit two-beat performance such as fetching an item and then
    // speaking has the dialogue on the speaking beat, not on the retrieval.
    if(line && !partsByScene && beats.length===2 && /祝福|开口|说道|问道|喊道/u.test(beats[1]) && !/说|喊|问/u.test(beats[0])) sequence=beats
    const speaking=sequence.findIndex(v=>/开口|说话|说道|喊道|问道|数落|祝福/u.test(v))
    sequence.forEach((part,index)=>add(part,index===Math.max(0,speaking)?line:null,index))
  }
  return parts
}

// Clock the spoken form of numbers without changing the verbatim transcript.
function numberUnits(value) {
  if (value.length>4 || value.startsWith('0')) return value.length
  let units=0, zero=false
  for (const [i,digit] of [...value].entries()) {
    if (digit==='0') {zero=true;continue}
    if (zero) {units++;zero=false}
    if (!(i===0 && value.length===2 && digit==='1')) units++
    if (i<value.length-1) units++
  }
  return units
}

function voice(line) {
  const slow=/小女孩|小男孩|儿童|童声|哭腔|哽咽|抽噎|颤抖|慢速|放慢|结巴/u.test(`${line.speaker} ${line.direction}`)
  const rate=slow ? 3 : 3.8
  const bufferSec=1.5
  const measure=text=>{
    let units=0, pauses=0, english=0
    for (const token of text.match(/\d+|[a-z]+(?:['’][a-z]+)*|…+|./giu) || []) {
      if (/^\d/u.test(token)) units+=numberUnits(token)
      else if (/\p{Script=Han}/u.test(token)) units++
      else if (/^[a-z]/iu.test(token)) english++
      else if (token.startsWith('…')) pauses+=0.5
      else if (/[，、；,;：:]/u.test(token)) pauses+=0.12
      else if (/[。！？!?]/u.test(token)) pauses+=0.2
    }
    // Short punctuation can fit within the ordinary breath allowance.
    return Math.ceil(units/rate+english/(slow?2.2:2.8)+Math.max(0,pauses-0.5))
  }
  return {rate,bufferSec,measure}
}

function splitSpeech(text,clock,max) {
  const tokens=text.match(/(?:\d+(?:\.\d+)?|[a-z]+(?:['’][a-z]+)*|\S|\s)[\s。！？，；：、…!?.,:;”」）]*/giu) || []
  const parts=[]
  let pending=''
  for (const token of tokens) {
    if (pending && clock.measure(pending+token)+clock.bufferSec>max) {
      const boundary = [...pending.matchAll(/[。！？，；、…!?.,;\s]+/gu)].at(-1)
      const at = boundary ? boundary.index+boundary[0].length : 0
      const split = at>pending.length/4 && clock.measure(pending.slice(at)+token)+clock.bufferSec<=max ? at : pending.length
      parts.push(pending.slice(0,split))
      pending=pending.slice(split)
    }
    pending+=token
  }
  if (pending) parts.push(pending)
  return parts
}

const movements=/起身|站起|蹲下|坐下|坐上|走向|走进|跑出|转身|退后|后退|跑去|伸手|推着|推出|解开|扒开|递给|接过|抱起|鞠躬|套进|系好|牵住|夹起|咬下|拦住/gu
function actionCost(text) {
  const moves=text.match(movements) || []
  const motion=moves.reduce((sec,m)=>sec+(/解开|套进|系好|推出|推着/u.test(m)?3:1.5),0)
  // Adjectives (clothing, setting) are simultaneous, not spoken syllables.
  const expressions=(text.match(/低头|抬头|抬眼|凝视|落泪|抿嘴|微笑|停住|眨眼|缩起|绞动|点头|摇头|仰头|回头/gu) || []).length
  return {count:moves.length,sec:Math.max(1,motion,Math.min(3,expressions))}
}

function visualBeats(action,max,limit) {
  const beats=[]
  let current=''
  const clauses=action.split(/(?<=[，；。！？,;])/u).flatMap(clause=>{
    const cost=actionCost(clause)
    if (cost.count<=limit && cost.sec+0.5<=max) return [clause]
    const cuts=[...clause.matchAll(movements)].slice(1).map(match=>match.index)
    return [0,...cuts].map((start,i)=>clause.slice(start,cuts[i]))
  })
  for (const clause of clauses) {
    const candidate=actionCost(current+clause)
    if (current && (candidate.count>limit || candidate.sec+0.5>max || /；$/u.test(current) || /。$/u.test(current) && actionCost(current).count>0)) {
      beats.push(current);current=''
    }
    current+=clause
  }
  if (current) beats.push(current)
  return beats.map(value=>value.replace(/[，；。\s]+$/u,''))
}

export function planClips(source,master,options={}) {
  const profile=capabilityFor(options.vendor || 'minimax-h3@api')
  const issues=[], clips=[]
  const issue=(severity,message)=>issues.push({severity,message})
  const allowed=profile ? (vendorAllowedDurations(profile) || []).filter(n=>options.maxSec==null || options.maxSec==='' || n<=Number(options.maxSec)) : []
  const max=allowed.at(-1)
  if (!max) {
    issue('error',profile ? `${profile.id} 没有满足单镜上限 ${options.maxSec} 秒的时长` : `未识别视频模型：${options.vendor}`)
    return {clips,totalSec:0,issues}
  }
  const modality=options.modality ? normalizeModality(options.modality) : ['ref_video','multi_ref','t2v','i2v'].find(m=>profile.modes.includes(m)) || profile.modes[0]
  if (!profile.modes.includes(modality)) issue('error',`${profile.id} 不支持所选模态 ${options.modality}`)
  const byId=new Map(list(source.dialogues).map(d=>[d.id,d]))
  const audioMode=options.audioMode || 'native_sync'
  if (byId.size && audioMode==='native_sync' && !supportsNativeAudio(profile,true)) issue('error',`${profile.id} 不支持原生对白，请更换模型或确认后期配音`)
  const used=new Set()
  let totalSec=0
  const budget=String(options.durationBudget || 'auto')
  const preferred=Number(budget.match(/^(\d+)(?:[-–]\d+)?s?\+?$/u)?.[1]) || 0
  const preferredMin=allowed.find(n=>n>=preferred) || max
  for (const shot of master.flatMap(s=>s.parts?.length ? s.parts.map(part=>({...s,...part})) : [s])) {
    const speeches=[]
    for (const id of shot.dialogueIds) {
      const line=byId.get(id)
      if (!line || used.has(id) || !line.text) {issue('error',`${shot.id} 对白 ${id} 缺失或重复`);continue}
      used.add(id)
      const clock=voice(line)
      for (const dialogue of splitSpeech(line.text,clock,max)) speeches.push({line,clock,dialogue})
    }
    const beats=visualBeats(shot.action,max,profile.max_actions || 1)
    const count=Math.max(1,beats.length,speeches.length)
    const clauses=beats.length===1 ? beats[0].split(/[，。；]/u).filter(Boolean) : []
    for (let index=0;index<count;index++) {
      const {line,clock,dialogue=''}=speeches[index] || {}
      const speaker=line?.speaker || ''
      const mode=line?.mode || (line?'on_screen':'none')
      const visual=(clauses.length>=count ? clauses.slice(Math.floor(index*clauses.length/count),Math.floor((index+1)*clauses.length/count)).join('，') : beats[index]) ||
        (mode==='on_screen' ? `${speaker}延续前句神态，${index===count-1?'说完后自然收势':'随语意自然换气'}` : '镜头保持在当前场景，延续现场自然动态')
      const action=index===0 && shot.environment ? `${visual}。${shot.environment}` : visual
      const speechSec=clock?.measure(dialogue) || 0
      const {sec:actionSec,count:actions}=actionCost(visual)
      const cameraSec=/跟拍|上摇|推近|拉远|横移|缓推/u.test(`${shot.camera || ''} ${action}`) ? 3 : 1
      const bufferSec=clock?.bufferSec ?? (actions?0.5:0.25)
      const minSec=Math.max(speechSec+bufferSec,actionSec+Math.min(bufferSec,0.5),cameraSec)
      const durationSec=allowed.find(n=>n>=Math.max(minSec,preferredMin)) || max
      const id=idFor('CLIP_',clips.length)
      if (minSec>max || actions>profile.max_actions) issue('error',`${id} 最少需 ${minSec} 秒，含 ${actions} 项动作，超出模型或单镜预算，请重新拆分`)
      clips.push({id,masterId:shot.id,sourceShotId:shot.sourceShotId,eventIds:[...shot.eventIds],dialogueIds:line?[line.id]:[],refs:[...list(shot.refs)],
        ...(shot.parts?{camera:shot.camera || '',sfx:index===0?shot.sfx:undefined,music:shot.music}:{}),
        title:shot.title,act:shot.act,dialogue,speaker,mode,action,modality,vendor:profile.id,audioMode,durationSec,startSec:totalSec,endSec:totalSec+durationSec,minSec,
        clocks:{speechSec,actionSec,cameraSec,bufferSec,rate:clock?.rate || 0}})
      totalSec+=durationSec
    }
  }
  for (const id of byId.keys()) if (!used.has(id)) issue('error',`原始对白 ${id} 未分配`)
  if (!clips.length) issue('error','没有可规划的导演镜头')
  const target=Number(options.targetSec || source.targetSec)
  const strict=options.lockedDuration || options.strictDuration || ['timed','strict_time'].includes(options.mode)
  if (target>0 && (totalSec>target || (strict && totalSec!==target))) issues.push({severity:strict?'error':'warning',code:'target_duration',message:`预计总时长 ${totalSec} 秒，目标 ${target} 秒；请调整预算或审核改编，不自动删改对白`})
  if (strict && !(target>0)) issue('error','严格控时需要有效的目标总时长')
  return {clips,totalSec,issues}
}
