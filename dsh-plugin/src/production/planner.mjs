import {fitSpokenGroups} from './timed-boundary.mjs'
import {eventWindows} from './event-windows.mjs'
import {voice,speechTokens,OII_VOICE_PAD,oiiSpeechSeconds} from './speech-clock.mjs'
export {OII_VOICE_PAD,oiiSpeechSeconds}
import {stageDialogue,speechAction} from './dialogue-staging.mjs'
import {motionEvidence,timingKey} from './motion-review.mjs'
import {simultaneousAction,stagePerformance,cameraOption,planGroups,movementOf,moveIndex,detailOnly} from '../storyboard/staging.mjs'
import {complexCuts,hold,matchReaction} from './complex-cuts.mjs'
import {fitSilentTakes,adaptEdit,canAdapt,insertCut,trimSpeechGaps} from './auto-edit.mjs'
import { capabilityFor } from '../storyboard/vendor-capabilities.mjs'
import { vendorAllowedDurations } from '../storyboard/engine.mjs'
import { supportsNativeAudio } from '../storyboard/audio-policy.mjs'
import { normalizeModality } from '../storyboard/modalities.mjs'

const list = a => Array.isArray(a) ? a : []
const idFor = (prefix, index) => prefix + String(index + 1).padStart(3, '0')
const unique = values => [...new Set(values.filter(Boolean))]
const actionTitle = action => action.split(/[，。；]/u)[0].slice(0,32)

// Only the dramatic action is filmable; keep captions, dialogue and camera
// transitions in their respective source records, never in the visual prose.
function performance(text, lines) {
  let value = String(text || '')
  for (const line of lines) if (line.text) {
    // Preserve the boundary between a speaking cue and the next action.
    // Only strip a quoted turn when its content matches the actual line.
    const exact=['“”','「」','『』','""'].map(pair=>pair[0]+line.text+pair[1]).find(q=>value.includes(q))
    value=exact?value.replace(exact,'；'):value.replaceAll(line.text,'')
  }
  if(lines.length)value=value.replace(/\[(?:对白|OS(?:\/画外音)?|画外音|旁白)\]/giu,'').replace(/\x60?\bLOCKED\b\x60?/gu,'')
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
    if(e.post){
      if(master.length)master.at(-1).eventIds.push(e.id)
      continue
    }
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
    let action=performance(e.action || e.direction || d?.direction || e.text,spoken)
    // A note about missing delivery direction is not an observable action.
    if(!e.action && spoken.length===1 && d?.mode==='on_screen' && action===(e.direction || d.direction) &&
       /^(?:语气原文未载|原文未载语气|原文未说明语气|语气未载)[。.]?$/u.test(action))action=''
    if (d?.mode==='voice_over' && !e.action) action=''
    else if (!e.action && d?.speaker && !action.startsWith(d.speaker)) action=d.speaker+action
    const ref = referenceFor(e,shots,`${action} ${spoken.map(row=>row.text).join(' ')}`)
    const title = e.title || actionTitle(action) || ref?.title || d?.speaker || `镜头 ${master.length+1}`
    const prev=master.at(-1)
    const sameScene=prev && prev.act===e.act && prev.sceneLine===e.sceneLine
    const locks=source.intent?.locks
    // A numbered performance immediately followed by its speaker is one
    // image with sound. Retain both event IDs and the original line cue.
    if(e.sceneLine && sameScene && prev.camera && !prev.dialogueIds.length &&
      !prev.sourceShotId && !shots.length && !locks?.shotCount && !locks?.shotDuration && !locks?.camera &&
      d?.mode==='on_screen' && spoken.length===1 && prev.action.includes(d.speaker) && !/说完|转场|切至|切到|切换|画外/u.test(d.direction||'') &&
      !/切至|转场|切换到|说完后|说完才|之后才|随后才|画外|离场/u.test(prev.action)){
      if(e.sfx)prev.sfx=[prev.sfx,e.sfx].filter(Boolean).join('；')
      prev.eventIds.push(e.id)
      prev.dialogueIds.push(...dialogueIds)
      continue
    }
    if(e.sceneLine && d?.mode==='on_screen' && action===d.speaker)action+='开口说话'
    // Narration belongs to the current image, not to a new speaking face.
    if (d?.mode==='voice_over' && !e.action && sameScene && !prev.dialogueIds.length) {
      if(e.sfx)prev.sfx=[prev.sfx,e.sfx].filter(Boolean).join('；')
      if (e.id) prev.eventIds.push(e.id)
      prev.dialogueIds.push(...dialogueIds)
      prev.setting=false
      continue
    }
    const setting=/^场景[：:]/u.test(e.text) && !dialogueIds.length
    const combined=prev?.setting && !setting && sameScene
    if (combined) master.pop()
    master.push({id:idFor('M',master.length),title,action,act:e.act,line:e.line,setting,environment:combined && !e.locationId ? prev.action : '',eventIds:unique([...(combined ? prev.eventIds : []),e.id]),dialogueIds,
      ...(e.sfx?{sfx:e.sfx}:{}),
      ...(e.sceneLine?{sceneLine:e.sceneLine,scriptScene:e.scriptScene,locationId:e.locationId,camera:e.camera}:{}),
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
  const staged=trimBeat(shot.action)
    .replace(/说到[“「"][^”」"]+[”」"](?:时)?[，,]?/gu,'')
    .replace(/一听[“「"][^”」"]+[”」"]字/gu,'闻言')
    .replace(/[“”「」"]/gu,'')
    .replace(/(?:最后|随后|然后)?切回[^。；：]*镜头(?:（[^）]*）)?[：:]/gu,'；')
  const action=staged.replace(/(?:画面|镜头)?切(?:换至|换到|至|到)/gu,'；')
  const places=shot.refs.filter(id=>list(source.scenes).some(s=>s.id===id))
  const cameras=String(shot.camera || '').split(cameraCut).map(s=>trimBeat(s).replace(/^(?:先拍|先)/u,'').replace(/正反打[。]?/gu,''))
  const changesPlace=places.length>1 && cameras.length>1
  const parts=[]
  const add=(text,line,index=0)=>{
    const camera=cameras[index] || (cameras.length===1 && !/切回/u.test(shot.action) ? cameras[0] : '')
    const refs=shot.refs.filter(id=>!changesPlace || !places.includes(id) || id===places[Math.min(index,places.length-1)])
    const clean=trimBeat(text).replace(/^(随后|接着|此时)/u,'')
    const visual=performance(clean || (shot.oii && line?'':line?.direction || shot.title),spoken)
    const speechOnly=shot.oii && line && !visual
    parts.push({action:speechOnly?speechAction(line):visual,...(speechOnly?{speechOnly:true}:{}),camera,refs,dialogueIds:line?[line.id]:[],sfx:parts.length?undefined:shot.sfx,music:shot.music})
  }
  // An explicit two-size cut is a separate clip, not an instruction to
  // inject a cut inside a single take. Keep the source duration and line once.
  const framing=shot.oii && staged.match(/^(中全景|全景|远景|中景|近景|特写)切(?:至|到)?([^，,。；]{0,5}(?:全景|近景|中景|特写))[，,：:](.+)$/u)
  if(framing && spoken.length<=1){
    const [,opening,landing,body]=framing
    const [first,...rest]=body.split(/[，,]/u)
    if(rest.length){
      const startsSpeaking=/开口|说话|说道|喊道|问道|哭诉|泣诉/u.test(first)
      add(first,startsSpeaking?spoken[0]:null)
      add(rest.join('，'),startsSpeaking?null:spoken[0],1)
      const [initial,final]=String(shot.oii.size||'').split(/\s*→\s*/u)
      parts[0].camera=final?initial:opening
      parts[1].camera=[landing,final,shot.oii.movement,shot.oii.lens].filter(Boolean).join('；')
      return parts
    }
  }
  // A change of speaker is a stronger boundary than a descriptive semicolon.
  // When available, partition by explicit names instead of reusing a whole
  // group on each reaction or manufacturing another speaker's action.
  const beats=action.split(spoken.length>1 || places.length>1 ? /[；;。]/u : /[；;]/u).map(trimBeat).filter(Boolean)
  if (spoken.length>1) {
    // In a reverse shot the visible actor can react to a later offscreen
    // question. Preserve the cue with the response, not the opening line.
    if(shot.oii && spoken.length===2 && spoken[0].mode==='on_screen' &&
      spoken[1].mode==='voice_over' && /[？?]\s*$/u.test(spoken[1].text) &&
      !changesPlace && cameras.length===1 && beats.length===1){
      const cut=beats[0].split(/[，,](?=听(?:到|完)[^，,。；]{0,14}(?:追问|问话|提问|问句|询问)(?:之)?后[，,])/u)
      if(cut.length===2 && cut.every(Boolean)){
        add(cut[0],spoken[0])
        add(cut[1],spoken[1])
        return parts
      }
    }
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

function splitSpeech(text,clock,max,preferSentences=false) {
  const tokens=speechTokens(text)
  const parts=[]
  let pending=''
  for (const token of tokens) {
    if (pending && clock.measure(pending+token)+clock.bufferSec>max) {
      let offset=0
      const ends=new Set(speechTokens(pending).map(t=>(offset+=t.length)))
      const boundaries=[...pending.matchAll(/[。！？，；、…!?.,;\s]+/gu)].filter(m=>ends.has(m.index+m[0].length))
      // A sentence end is usually a better handoff than the last comma
      // of the next phrase. Avoid cutting on the decimal point in a number.
      const strong=preferSentences && boundaries.findLast(b=>/[。！？；…!?;]/u.test(b[0]) &&
        clock.measure(pending.slice(0,b.index+b[0].length))>=(max-clock.bufferSec)*0.6)
      const boundary=strong || boundaries.at(-1)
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
const stagedMovements=new RegExp(movements.source+'|掏出|举起|捡起|弯下腰|推开|关上|放回|放下|捧起|摔倒|扶起|跪下|爬起|冲出|冲进|抽出|甩出|递出|取出|拿起|抛出|接住|扔下|转头','gu')
function actionCost(text,pattern=movements) {
  const moves=text.match(pattern) || []
  const motion=moves.reduce((sec,m)=>sec+(/解开|套进|系好|推出|推着/u.test(m)?3:1.5),0)
  // Adjectives (clothing, setting) are simultaneous, not spoken syllables.
  const expressions=(text.match(/低头|抬头|抬眼|凝视|落泪|抿嘴|微笑|停住|眨眼|缩起|绞动|点头|摇头|仰头|回头/gu) || []).length
  return {count:moves.length,sec:Math.max(1,motion,Math.min(3,expressions))}
}

function visualBeats(action,max,limit,pattern=movements,refine=false) {
  const beats=[]
  let current=''
  const clauses=action.split(/(?<=[，；。！？,;])/u).flatMap(clause=>{
    const cost=actionCost(clause,pattern)
    if (cost.count<=limit && cost.sec+0.5<=max) return [clause]
    const cuts=[...clause.matchAll(pattern)].slice(1).map(match=>match.index)
    return [0,...cuts].map((start,i)=>clause.slice(start,cuts[i]))
  })
  for (const clause of clauses) {
    const candidate=actionCost(current+clause,pattern)
    const background=refine && /^(?:旁边|一旁|背景(?:中|里)?|前景(?:中|里)?|身后|脚边|一侧)(?:是|为|有|可见|摆着|放着|躺着|散落着)/u.test(clause)
    const boundary=/；$/u.test(current) || /。$/u.test(current) && actionCost(current,pattern).count>0
    if (current && (candidate.count>limit || candidate.sec+0.5>max || boundary && !background)) {
      beats.push(current);current=''
    }
    current+=clause
  }
  if (current) beats.push(current)
  return beats.map(value=>value.replace(/[，；。\s]+$/u,''))
}

// Reserve each utterance before distributing spare time. If a camera move
// cannot fit, never take time from another speaker to hide the conflict.
function cutLengths(rows,span,allowed,ledger=false){
  const maxMs=allowed.at(-1)*1000
  const speech=rows.map(c=>Math.max(1,Math.round((c.clocks.spokenSec??c.clocks.speechSec??0)*1000)))
  const needs=rows.map(({clocks:c,minSec},i)=>ledger?Math.max(speech[i],Math.round(minSec*1000)):Math.max(speech[i],c.actionSec*1000,c.cameraSec*1000))
  const sum=values=>values.reduce((n,x)=>n+x,0)
  const min=sum(needs)<=span?needs:sum(speech)<=span?speech:rows.map(()=>1)
  const ceiling=Math.max(maxMs,Math.ceil(span/rows.length),...min)
  let room=span-sum(min),weight=sum(needs),capacity=rows.length*ceiling-sum(min)
  const lengths=min.map((floor,i)=>{
    capacity-=ceiling-floor
    const extra=Math.max(room-capacity,Math.min(ceiling-floor,Math.round(room*needs[i]/weight)))
    room-=extra;weight-=needs[i]
    return floor+extra
  })
  // Use unused take handles inside the same source shot. Move a boundary
  // only if both spoken/action floors fit and it saves a vendor increment.
  if(sum(needs)<=span && span<=rows.length*maxMs){
    const budgets=rows.map((c,i)=>allowed.find(n=>n>=c.durationSec && n*1000>=lengths[i])*1000)
    for(const [i,c] of rows.entries()){
      const shorter=allowed.findLast(n=>n>=c.durationSec && n*1000<budgets[i])
      if(!shorter)continue
      const excess=lengths[i]-shorter*1000
      if(excess<=0 || shorter*1000<needs[i])continue
      const neighbor=[i-1,i+1].find(j=>budgets[j]-lengths[j]>=excess)
      if(neighbor==null)continue
      lengths[i]-=excess;lengths[neighbor]+=excess;budgets[i]=shorter*1000
    }
  }
  return lengths
}

// An OII cut owns a fixed interval; vendor padding belongs to the take only.
// Allocate in integer milliseconds and commit only after validating every cut.
function conformCuts(source,clips,allowed,issues,ledger=false){
  const cuts=[]
  let infeasible=false
  let index=0,cursor=0
  for(const shot of ledger?source.events:source.shots){
    const start=Math.round(shot.startSec*1000),end=Math.round(shot.endSec*1000)
    const rows=[]
    while(index<clips.length && (ledger?clips[index].eventIds.length===1 && clips[index].eventIds[0]===shot.id:
      clips[index].sourceShotId===shot.id))rows.push(clips[index++])
    if(!rows.length || !Number.isFinite(shot.startSec) || !Number.isFinite(shot.endSec) || start!==cursor || end-start<rows.length){
      issues.push({code:'source_timecode',severity:'error',message:`${shot.id} 时码不连续、缺失或无法分配，未套用原片时间轴`})
      return null
    }
    // A numbered screenplay interval owns its full running time, including
    // holds. Split only within that interval, never across a neighbouring line.
    if(ledger){
      const need=rows.reduce((sum,c)=>sum+Math.round(c.minSec*1000),0)
      const capacity=rows.length*allowed.at(-1)*1000
      const over=rows.filter(c=>Math.round(c.minSec*1000)>allowed.at(-1)*1000)
      if(need>end-start || capacity<end-start || over.length){
        const timing={eventId:shot.id,line:shot.line,startSec:start/1000,endSec:end/1000,
          minimumSec:need/1000,capacitySec:capacity/1000,shortfallSec:Math.max(0,need-end+start)/1000,
          clips:rows.map(c=>({id:c.id,minimumSec:c.minSec,spokenSec:c.clocks.spokenSec??c.clocks.speechSec,
            stagingSec:c.clocks.actionSec,bufferSec:c.clocks.bufferSec})),
          ...(over.length?{overLimit:over.map(c=>c.id)}:{})}
        const cause=over.length?over.map(c=>c.id).join('、')+' 单片超出渠道上限 '+allowed.at(-1)+' 秒':
          timing.shortfallSec>0?'动作与发声至少需 '+timing.minimumSec+' 秒，缺 '+timing.shortfallSec+' 秒':
          '当前 '+rows.length+' 段最多可取用 '+timing.capacitySec+' 秒，须调整分段'
        issues.push({code:'source_timecode',severity:'error',timing,
          message:shot.id+' 第'+shot.line+'行的时窗无法容纳该组动作、发声或渠道时长限制。原定 '+(end-start)/1000+' 秒，'+cause+'，未改动原时码'})
        // Report every infeasible fixed interval in one pass. The cursor
        // here belongs to the source, never to a proposed longer timeline.
        infeasible=true
        cursor=end
        continue
      }
    }
    const lengths=cutLengths(rows,end-start,allowed,ledger)
    if(!lengths.every(n=>Number.isSafeInteger(n) && n>0) || lengths.reduce((a,b)=>a+b,0)!==end-start){
      issues.push({code:'source_timecode',severity:'error',message:shot.id+' 片段取用时长合计与原时窗不符，未变更时间轴'})
      return null
    }
    for(const [i,c] of rows.entries()){
      const next=cursor+lengths[i]
      const editSec=(next-cursor)/1000
      cuts.push([c,{startSec:cursor/1000,endSec:next/1000,editSec,durationSec:allowed.find(n=>n>=Math.max(editSec,c.durationSec)) || allowed.at(-1)}])
      cursor=next
    }
  }
  if(index!==clips.length){issues.push({code:'source_timecode',severity:'error',message:'存在无原镜时码的片段，未套用原片时间轴'});return null}
  if(infeasible)return null
  for(const [clip,timing] of cuts)Object.assign(clip,timing)
  return cursor/1000
}

function episodicTiming(source,clips,allowed,issues,options){
  const [min,max]=source.episodeRangeSec||[]
  if(!source.episodes?.length || !min || min>max || source.oii)return
  const links=new Map(source.events.map(e=>[e.id,e]))
  for(const c of clips){
    const e=links.get(c.eventIds[0]);c.episode=e?.episode;c.scriptScene=e?.scriptScene
    if(e?.locationId && !c.refs.includes(e.locationId))c.refs.push(e.locationId)
  }
  for(const ep of source.episodes){
    const group=clips.filter(c=>c.episode===ep.number)
    let seconds=group.reduce((s,c)=>s+c.durationSec,0)
    // Keep spoken text intact. Prefer time for observed action and reactions;
    // never extend locked material or exceed a vendor's discrete take budget.
    if(!source.intent?.locks?.shotDuration && !source.shots.length && !options.targetSec && !source.targetSec){
      while(seconds<min){
        const choice=group.map(c=>({c,next:allowed.find(n=>n>c.durationSec),weight:(c.durationSec-c.minSec)/(c.dialogue?1:2)}))
          .filter(({c,next})=>next && seconds+next-c.durationSec<=max).sort((a,b)=>a.weight-b.weight)[0]
        if(!choice)break
        seconds+=choice.next-choice.c.durationSec;choice.c.durationSec=choice.next
      }
    }
    ep.plannedSec=seconds
    if(seconds<min || seconds>max)issues.push({severity:'warning',code:'episode_duration',message:`第${ep.number}集预排${seconds}秒，要求${min}–${max}秒；需复核拆镜和节奏。`})
  }
  let cursor=0
  for(const c of clips){c.startSec=cursor;cursor+=c.durationSec;c.endSec=cursor}
  return cursor
}

// Measure the edited scene separately from the vendor take. Trim only the
// unused rounding tail of a speaking take, never the voice or action handles.
export function screenplayBudget(source,clips,options,issues,staging=false){
  if(source.oii || source.episodes?.length || source.shots.length || !source.scriptScenes?.length || !clips.length)return {}
  const target=options.targetSec ?? source.targetSec
  const locks=source.intent?.locks
  const trim=!locks?.shotDuration && (!options.durationBudget || options.durationBudget==='auto') &&
    clips.every(c=>c.sceneLine && c.minSec<=c.durationSec) && source.scriptScenes.every(s=>s.durationSec>0)
  const sum=(rows,get)=>rows.reduce((n,c)=>n+get(c),0)
  const speechBudget=sum(clips,c=>c.dialogue?c.minSec:0)
  if(target>0 && speechBudget>target)issues.push({code:'speech_budget',severity:'warning',
    message:'仅含对白片的声画重叠预算已需 '+speechBudget+' 秒，超过目标 '+target+' 秒。保留台词和语速，需试读核对。'})
  const sceneBudgets=source.scriptScenes.map(scene=>{
    const rows=clips.filter(c=>c.sceneLine===scene.line)
    const generationSec=sum(rows,c=>c.durationSec)
    const speechSec=sum(rows,c=>c.dialogue?c.minSec:0)
    let remaining=Math.max(0,generationSec-(scene.durationSec||generationSec))
    if(trim)for(const c of rows){
      const slack=c.dialogue || staging?Math.min(remaining,c.durationSec-c.minSec):0
      c.editSec=staging?Math.round((c.durationSec-slack)*1000)/1000:c.durationSec-slack
      remaining-=slack
    }
    const rawSec=sum(rows,c=>c.editSec??c.durationSec)
    const plannedSec=staging?Math.round(rawSec*1000)/1000:rawSec
    if(plannedSec>scene.durationSec && scene.durationSec>0)issues.push({code:'scene_budget',severity:'warning',line:scene.line,
      message:'第'+scene.number+'场预排 '+plannedSec+' 秒，场次目标 '+scene.durationSec+' 秒，其中含对白片至少需 '+speechSec+' 秒。'})
    return {scene:scene.number,line:scene.line,targetSec:scene.durationSec,generationSec,plannedSec,speechSec}
  })
  if(trim){
    let cursor=0
    for(const c of clips){
      c.startSec=cursor
      cursor=staging?Math.round((cursor+c.editSec)*1000)/1000:cursor+c.editSec
      c.endSec=cursor
    }
  }
  return {speechBudget,sceneBudgets}
}

// A single path inherited by multiple dialogue parts belongs to the
// motivating piece only. Preserve framing/lens notes on the other pieces.
function stationaryView(camera,movement){
  const fields=String(camera||'').split('；')
  const view=fields.map(field=>{
    if(field!==movement)return field
    return field.match(/^(?:中近景|中全景|近景|全景|远景|中景|(?:大|极)?特写)/u)?.[0]
  }).filter(Boolean)
  return [...view,'固定机位'].join('；')
}

// Splitting "A runs out, hands the bag to B" can leave only B named on
// the handover. Carry the explicit subject within this one source action.
// Stop at a new actor, a voice-only cue or an ambiguous opening.
function splitActor(beats,characters,action,evidence){
  const names=list(characters).flatMap(c=>[c.name,...list(c.aliases)]
    .filter(n=>typeof n==='string' && n.length>=2).map(name=>({name,id:c.id})))
  const actors=text=>new Set(names.filter(a=>text.includes(a.name)).map(a=>a.id))
  const ids=actors(beats[0])
  if(ids.size!==1 || !names.some(a=>beats[0].startsWith(a.name)))return []
  const [id]=ids,result=[]
  // A pronoun is not itself an actor reference. Allow a checked posture
  // after the named actor's own hand movements in this one sentence.
  // Require the entire lead-in: an unregistered recipient can also be
  // an antecedent even if the cast table has just one entry.
  const solo=list(characters).length===1 && characters[0].name
  const ownHands=solo && beats[0].startsWith(solo) && !/[。！？\n]/u.test(action) &&
    beats[0].slice(solo.length).split(/[，,；;]/u).every(part=>
      /^(?:收回|放下|抬起|伸出)[左右双]手$/u.test(part) ||
      /^(?:[左右]手)?(?:把|将)(?:手机|书本?|杯子|水杯|茶杯|碗|筷子)(?:翻扣|扣|放|放回)(?:在|到)?(?:桌上|桌面上?|桌边|桌角|一旁)$/u.test(part))
  for(const [i,b] of beats.entries()){
    if(/画外|出画|离场|画中|照片|只闻|背后传来|不入镜|镜头切|想象|回忆中|没有|尚未|准备|打算/u.test(b))break
    // An unchecked clause may already be folded into a preceding shot.
    // The next bare verb cannot then resolve back to its first name.
    if(/[，,；;。][他她]们?(?:落座|坐下|起身|站起身?)/u.test(b))break
    if(!i)continue
    if(i===1 && ownHands && /^[他她](?:落座|坐下|起身|站起身?)$/u.test(b) &&
       evidence.some(e=>e.kind==='posture' && e.cue===b)){
      result[i]=id
      continue
    }
    if(!/^(?:随后|然后|接着|再|并|随即)?(?:把|将|走[向进出到]|跑[向进出到]|冲[向进出到]|递[给到出向]|交[给到]|伸手|拿起|捡起|转身|弯腰|蹲下)/u.test(b))break
    result[i]=id
    if([...actors(b)].some(actor=>actor!==id))break
  }
  return result
}

// A timed row records the exact prefix preceding its quoted turn. Locate
// that boundary in the ordered cuts, even when an earlier beat mentions
// speech or the cue is just a name and 说. Scope both sides to this cut.
function timedTurnCue(event,shot,beats,line){
  if(event?.startSec==null || event.dialogueIds?.length!==1 || event.dialogueIds[0]!==line.id ||
    shot.eventIds.length!==1 || shot.cutPlan || !line.direction || !event.action)return
  const prefix=trimBeat(line.direction)
  if(!prefix || !shot.action.startsWith(prefix) || !event.action.startsWith(line.direction))return
  const quoted=event.action.slice(line.direction.length).trimStart()
  if(!['“”','「」','『』'].some(pair=>quoted.startsWith(pair[0]+line.text+pair[1])))return
  let offset=0
  for(const [index,beat] of beats.entries()){
    const start=shot.action.indexOf(beat,offset)
    if(start<0 || start>=prefix.length)return
    offset=start+beat.length
    if(prefix.length<=offset){
      const direction=prefix.slice(start)
      // A new sentence naming the speaker follows the staged work, even
      // when another character performed it. A held pose (举着) or a cue
      // followed by the performer (跟着) need not imply concurrent speech.
      const lead=direction.match(/^(.+[。！？])\s*([^。！？]+)$/u)
      const named=line.mode==='on_screen' && line.speaker && lead?.[2].startsWith(line.speaker) &&
        /^(?:低声|轻声|小声|笑着|微笑着|缓缓)?(?:开口说|说|说道|问|问道|答|答道|回答|喊|喊道)$/u.test(lead[2].slice(line.speaker.length))
      const before=named && !simultaneousAction(lead[1],12) && !/正在|持续|仍在|过程中|话音未落/u.test(lead[1])?lead[1].length:undefined
      return {index,direction,before,tail:trimBeat(beat.slice(prefix.length-start))}
    }
  }
}

// Use the same reading clock as the exported caption track. Allocate only
// vendor-supported takes, before staging. Fixed edits remain read-only.
export const captionMs=card=>Math.max(2000,[...card.text].length*200)
export function fitCaptionTakes(cards,clips,allowed,limit){
  const required=cards.reduce((n,c)=>n+captionMs(c),0)
  const lengths=clips.map(c=>c.durationSec)
  let total=lengths.reduce((a,b)=>a+b,0)
  if(!lengths.length || total*1000>=required)return
  while(total*1000<required){
    let best=-1,step=Infinity
    for(const [i,n] of lengths.entries()){
      const next=allowed.find(t=>t>n)
      if(next && !(limit>0 && total+next-n>limit) &&
        (next-n<step || (next-n===step && n<lengths[best]))){best=i;step=next-n}
    }
    if(best<0)return
    total+=step
    lengths[best]+=step
  }
  return lengths
}

export function planClips(source,master,options={},adaptive=false,cutVersion=5,motion) {
  const profile=capabilityFor(options.vendor || 'minimax-h3@api')
  const issues=list(source.issues).filter(i=>i.code==='source_timecode'), clips=[]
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
  const used=new Set(),offsets=new Map()
  let totalSec=0
  const budget=String(options.durationBudget || 'auto')
  const preferred=Number(budget.match(/^(\d+)(?:[-–]\d+)?s?\+?$/u)?.[1]) || 0
  const preferredMin=allowed.find(n=>n>=preferred) || max
  const staging=adaptive && cutVersion>=3
  const schedules=new Map()
  const cast=list(source.characters).flatMap(c=>[c.name,...list(c.aliases)]).filter(n=>n?.length>=2)
  const adapt=adaptive && canAdapt(source,options)
  const refs=new Map((adapt && !source.oii && !options.locks?.camera && !options.locks?.shotCount?list(source.shots):[]).map(r=>[r.id,r]))
  // Editable scripts can trim handles independently of the vendor take.
  // Use the same clock for splitting, the edit floor and source readback.
  const wouldSplit=cutVersion>=5 && adapt && !source.oii && [...byId.values()].some(line=>{
    const clock=voice(line)
    return clock.measure(line.text)+clock.bufferSec>max
  })
  const ledger=!source.oii && !source.shots?.length && !!source.events?.length &&
    source.events.every(e=>Number.isFinite(e.startSec) && Number.isFinite(e.endSec))
  const precise=source.oii || (ledger && cutVersion>=5 && adaptive) || (adapt && cutVersion>=4 && (wouldSplit || Number(options.targetSec??source.targetSec)>0) &&
    ![options.locks,source.intent?.locks].some(l=>l?.camera || l?.shotCount))
  const enabled=adapt && cutVersion>=1 && ![options.locks,source.intent?.locks].some(l=>l?.camera || l?.shotCount)
  const originals=new Map(list(source.shots).map(r=>[r.id,r]))
  const events=new Map(list(source.events).map(e=>[e.id,e]))
  const split=master.flatMap(s=>{
    if(enabled){
      // Only the shot's own action may supply boundaries. A reference shot
      // can span unrelated events and cannot be replayed for each of them.
      const candidates=s.eventIds.map(id=>events.get(id)).filter(Boolean)
      let raw=s.parts?originals.get(s.sourceShotId):candidates.find(e=>e.action)
      if(!raw && !s.dialogueIds.length){
        const row=candidates.find(e=>/^(?:动作|画面与动作|画面动作)[：:]/u.test(e.text))
        if(row)raw={...row,action:row.text.replace(/^[^：:]+[：:]\s*/u,'')}
      }
      const rows=complexCuts(source,s,raw,s.dialogueIds.map(id=>byId.get(id)),cutVersion)
      if(rows)return rows.map((part,i)=>({...s,...part,environment:i?'':s.environment}))
    }
    const insert=insertCut(s,refs.get(s.sourceShotId),source.intent?.locks)
    if(insert)return insert.map((part,i)=>({...s,...part,insertPart:i+1,environment:i?'':s.environment}))
    if(!s.parts?.length)return [s]
    const raw=originals.get(s.sourceShotId)
    const parts=enabled && cutVersion>=5 && !hold.test([s.camera,s.action,raw?.oii?.editing].join(' '))?
      stageDialogue(motion,s,raw,s.dialogueIds.map(id=>byId.get(id))):s.parts
    const move=raw?.oii?.movement || parts[0].camera
    const shared=staging && enabled && s.parts.length>1 && s.parts.every(part=>part.camera===s.parts[0].camera) &&
      movementOf(move) && movementOf(move)!=='static' && !hold.test(s.camera)
    const moving=shared?moveIndex(parts.map(p=>p.action),move):-1
    return parts.map((part,i)=>({...s,...part,...(shared && i!==moving?
      {camera:stationaryView(part.camera,move),stationary:true}:{})}))
  })
  for (const shot of split) {
    const speeches=[]
    for (const id of shot.dialogueIds) {
      const line=byId.get(id)
      if (!line || used.has(id) || !line.text) {issue('error',`${shot.id} 对白 ${id} 缺失或重复`);continue}
      const [start,end]=shot.cutPlan?.voiceSlice || [0,line.text.length]
      if(start!==(offsets.get(id)||0) || end<=start || end>line.text.length){
        issue('error',shot.id+' '+id+' 跨镜发声区间重叠或缺失')
        continue
      }
      offsets.set(id,end)
      if(end===line.text.length)used.add(id)
      const clock=voice(line,precise)
      for (const dialogue of splitSpeech(line.text.slice(start,end),clock,max,cutVersion>=5 && enabled && !source.oii)) speeches.push({line,clock,dialogue})
    }
    const original=originals.get(shot.sourceShotId)
    const continuous=hold.test([shot.camera,shot.action,original?.oii?.editing].join(' '))
    const refine=enabled && !continuous
    const limit=profile.max_actions || 1
    const overloaded=refine && (shot.action.match(stagedMovements)||[]).length>limit
    const pattern=shot.cutPlan || overloaded?stagedMovements:movements
    const fields=shot.cutPlan?.fields
    const sourceSec=shot.parts && original?original.endSec-original.startSec:(!shot.sourceShotId?shot.sourceDurationSec:0)
    const expression=fields?.expression || (!shot.cutPlan && original?.oii?.expression) || ''
    const framing=fields?.size || shot.camera || ''
    const movement=shot.stationary?'固定机位':fields?.movement || (!shot.cutPlan && original?.oii?.movement) || shot.camera || ''
    const rawMove=/连续推近|镜头推近/u.test(framing+shot.action)?'推近':movement
    const evidence=refine && cutVersion>=4?motionEvidence(motion,shot,framing,rawMove,cast):[]
    let beats=staging ? planGroups(shot.action,{evidence,maxSec:max,maxActions:limit,sourceSec,continuous:!refine,expression,framing,sourceMove:rawMove})
      :visualBeats(shot.action,max,limit,pattern,refine)
    if(staging && refine && cutVersion>=5 && !source.oii && !shot.cutPlan && !shot.sourceShotId &&
      !rawMove && !expression && !framing && !shot.environment && speeches.length===1 && beats.length>=2){
      const speech=speeches[0],event=events.get(speech.line.eventId)
      beats=fitSpokenGroups(beats,{event,action:shot.action,speech,evidence,limit,max,cast,
        locate:pair=>timedTurnCue(event,shot,pair,speech.line)})
    }
    // A numbered hands-only insert followed by a separate line has no
    // visible mouth. Preserve its action and give the speaker a new view.
    const faceCut=staging && refine && shot.sceneLine && !shot.sourceShotId &&
      detailOnly(framing) && speeches.length && speeches.every(s=>s.line.mode==='on_screen' && s.line.line>shot.line) &&
      !/边.{1,8}边|同时|说着|开口|喊道|问道/u.test(shot.action)
    // If a single action and the spoken line each fit but require the
    // mouth at different times, give the line a clean adjacent shot.
    const first=speeches[0]
    const timed=staging && refine && !faceCut && first && speeches.every(s=>s.line===first.line)?
      timedTurnCue(events.get(first.line.eventId),shot,beats,first.line):undefined
    const candidate=staging && refine && !faceCut && beats.length===1 && first?.line.mode==='on_screen' &&
      speeches.every(row=>row.line===first.line) && stagePerformance({action:beats[0],beforeQuote:timed?.before,evidence,framing,sourceMove:rawMove,
        windowSec:max,expression,speaking:true,speaker:first.line.speaker,cast,speechSec:first.clock.measure(first.dialogue)})
    const overflow=candidate?.minimumSec>max && candidate.timeline.length>0
    const before=overflow && candidate.speech?.endSec<=candidate.timeline[0].startSec
    const after=overflow && candidate.speech?.startSec>0.25
    const separate=faceCut || before || after
    const offset=before?speeches.length:0
    const anchored=!separate && beats.length>1?timed:undefined
    const subjects=refine && staging && shot.sceneLine && !shot.sourceShotId && !shot.refs?.length &&
      !speeches.length && beats.length>1?splitActor(beats,source.characters,shot.action,evidence):[]
    const movingPart=staging?offset+moveIndex(beats,rawMove,evidence):0
    // Budget splitting can create silent setup beats before a late utterance.
    // Keep the complete voice sequence contiguous and in source order.
    const cue=refine && speeches.length && beats.length>speeches.length ?
      beats.findIndex(b=>/开口|说道|问道|哽咽着说|喊道|高喊|开口道|笑问|追问|质问|哭诉|泣诉|回答|叮嘱|倒数声|道歉|喊话/u.test(b)):-1
    // A separate screenplay line after a numbered action belongs at
    // the end of that setup. Explicit "speaks while moving" still wins.
    const late=staging && cue<0 && shot.sceneLine && speeches.length===1 &&
      speeches[0].line.line>shot.line && !simultaneousAction(shot.action,8) && !/说完|说着|喊着/u.test(shot.action)
    const speechStart=anchored?.index ?? (separate?(before?0:beats.length):Math.max(0,Math.min(late?beats.length-1:cue,beats.length-speeches.length)))
    const count=separate?beats.length+speeches.length:Math.max(1,beats.length,speechStart+speeches.length)
    const clauses=!staging && beats.length===1 ? beats[0].split(/[，。；]/u).filter(Boolean) : []
    for (let index=0;index<count;index++) {
      const {line,clock,dialogue=''}=speeches[index-speechStart] || {}
      const speaker=line?.speaker || ''
      const mode=line?.mode || (line?'on_screen':'none')
      const face=separate && !!line
      const visual=face && index===speechStart?speaker+'开口说话':(clauses.length>=count ? clauses.slice(Math.floor(index*clauses.length/count),Math.floor((index+1)*clauses.length/count)).join('，') : beats[index-offset]) ||
        (mode==='on_screen' ? `${speaker}延续前句神态，${index===count-1?'说完后自然收势':'随语意自然换气'}` : '镜头保持在当前场景，延续现场自然动态')
      const action=index===0 && shot.environment ? `${visual}。${shot.environment}` : visual
      const speechSec=clock?.measure(dialogue) || 0
      const {sec:motionSec,count:actions}=actionCost(visual,pattern)
      // Three independent beats at 0.6 s each plus the visible reaction
      // and shutter tail. A spoken digit estimate alone clips the last beat.
      const countdown=shot.cutPlan?.voiceSlice?.[0]>0 && dialogue
      // A repeated pickup needs at least two motion cycles. This is a
      // lower time bound, never a claim about the number of actual props.
      const repeated=cutVersion>=2 && shot.cutPlan && /捡起|拾起|捡拾|拿起|取出/u.test(visual) &&
        /一([个件根枚张只颗])一?\1|逐[个件根枚张只颗]/u.test(visual+(shot.cutPlan.fields.expression||''))
      // Keep the source view for a continuous shot. A split inherits a
      // travelling move only on the piece that actually carries the travel.
      const parked=count>1 && index!==movingPart && movementOf(rawMove) && movementOf(rawMove)!=='static'
      const localMove=parked || face?'固定机位':rawMove
      const id=idFor('CLIP_',clips.length)
      const extra=refine && motion?.retakes?.[timingKey({id,masterId:shot.id,action,dialogue,speaker,mode})]
      // A quoted utterance in a timed row can be followed by a reaction.
      // Locate the exact source suffix inside this cut, not in its siblings.
      const event=line && shot.eventIds?.length===1 && list(source.events).find(e=>e.id===line.eventId)
      const quote=event && event.startSec!=null && event.dialogueIds.length===1 &&
        event.action?.match(/^[^“「『]*(?:“([^”]+)”|「([^」]+)」|『([^』]+)』)([^“「『]+)$/u)
      const local=anchored?.index===index?anchored:undefined
      const suffix=quote && quote.slice(1,4).includes(line.text) && trimBeat(quote[4])
      const tail=local?.tail && suffix && suffix.startsWith(local.tail)?local.tail:suffix
      const afterQuote=tail && !/^(?:同时|一边|说着|说话间|说话时|话音未落|话还没说完|没等|不等|边说)/u.test(tail) &&
        visual.endsWith(tail) && visual.indexOf(tail)===visual.lastIndexOf(tail)?visual.length-tail.length:undefined
      const direction=local?.direction ?? line?.direction
      const leadIn=direction?.match(/^(.+[。！？])[^。！？]*$/u)?.[1]
      // A distinct completed action before the vocal cue is sequential.
      // An ongoing pose or touch may overlap the spoken line.
      const timedBefore=!separate && timed?.index===index?timed.before:undefined
      const beforeQuote=timedBefore ?? (event?.startSec!=null && leadIn && visual.startsWith(leadIn) &&
        !simultaneousAction(leadIn,12) && !/正在|着|持续|仍在|保持/u.test(leadIn) &&
        (/停下|松开|收回|站起|坐下|落座|放下|合上|关上|打开|走到|转过身|转身|咽下|说完|点头|抬头/u.test(leadIn) ||
          local && /掏出|取出|拿起|放回|接过/u.test(leadIn))?leadIn.length:undefined)
      const setup={action:visual,beforeQuote,afterQuote,evidence:extra?[...evidence,...extra]:evidence,framing:face?'平视近景':framing,sourceMove:localMove,expression,speechSec,speaking:mode==='on_screen',speaker,cast,
        locked:!refine,maxActions:limit,countdown:!!countdown,voiceCue:!!shot.cutPlan?.voiceSlice}
      const estimate=staging && stagePerformance({...setup,windowSec:Math.min(max,sourceSec||Math.max(speechSec,3))})
      const actionSec=Math.max(estimate?estimate.minimumSec:motionSec,countdown?2.5:0,repeated?3:0)
      const cameraSec=estimate?(estimate.camera.primary==='static'?0:estimate.camera.endSec):/跟拍|上摇|推近|拉远|横移|缓推/u.test(`${shot.camera || ''} ${action}`) ? 3 : 1
      const bufferSec=clock?.bufferSec ?? (actions?0.5:0.25)
      const voiceFloor=precise && cutVersion>=4?Math.round((speechSec+bufferSec)*1000)/1000:speechSec+bufferSec
      const minSec=estimate?Math.max(voiceFloor,estimate.minimumSec,countdown?3:0,repeated?3.5:0)
        :Math.max(speechSec+bufferSec,actionSec+Math.min(bufferSec,0.5),cameraSec)
      const durationSec=allowed.find(n=>n>=Math.max(minSec,preferredMin)) || max
      if(staging)schedules.set(id,setup)
      let cutPlan=shot.cutPlan,camera=shot.camera || ''
      if(staging && (beats.length>1 || separate || parked)){
        const view={...fields}
        // Parenthetical action labels on a size describe the whole source
        // take. Do not telegraph a later action in the first frame.
        if(view.size){
          const size=view.size.replace(/（[^）]*[一-龥][^）]*）/gu,'')
          if(size){camera=camera.replace(view.size,size);view.size=size}
        }
        // With a cut followed by an explicitly located continuous move,
        // the first piece owns only the opening size. The second owns the
        // remaining range, so neither prompt repeats the full camera path.
        const sizes=original?.oii?.size?.split(/\s*→\s*/u)
        if(!shot.cutPlan && count===2 && movingPart===1 && sizes?.length>=2 && sizes.every(Boolean) &&
           /(?:硬切|顺切|分切|切至|切到)/u.test(original.oii.editing) &&
           /镜头|摄影机/u.test(beats[1]) && movementOf(beats[1])===movementOf(rawMove) && movementOf(rawMove)){
          view.size=index?sizes.slice(1).join(' → '):sizes[0]
          camera=camera.replace(original.oii.size,view.size)
        }
        if(parked){
          camera=stationaryView(camera,movement)
          view.movement='固定机位'
        }
        if(face){
          camera='平视近景'
          Object.assign(view,{size:camera,movement:'固定机位'})
        }
        const reason=faceCut?'局部特写接说话者近景':separate?'动作与发声分时':'动作落点与取景变化'
        cutPlan={...shot.cutPlan,reason:[shot.cutPlan?.reason,reason].filter(Boolean).join('、'),fields:view}
      }
      if (!staging && (minSec>max || actions>profile.max_actions)) issue('error',`${id} 最少需 ${minSec} 秒，含 ${actions} 项动作，超出模型或单镜预算，请重新拆分`)
      clips.push({id,masterId:shot.id,sourceShotId:shot.sourceShotId,eventIds:[...shot.eventIds],dialogueIds:line?[line.id]:[],refs:[...list(shot.refs)],
        ...(shot.sceneLine?{sceneLine:shot.sceneLine,scriptScene:shot.scriptScene,locationId:shot.locationId,camera:shot.camera,actionLine:shot.line}:{}),
        ...(subjects[index]?{continuingActor:subjects[index]}:{}),
        ...(shot.insertPart?{camera:shot.camera,insertPart:shot.insertPart}:{}),
        ...(shot.parts || shot.cutPlan?{camera:shot.camera || '',sfx:index===offset?shot.sfx:undefined,music:shot.music}:{}),
        ...(shot.sfx && index===offset?{sfx:shot.sfx}:{}),
        ...(cutPlan?{cutPlan:{...cutPlan},camera,sfx:index===offset?shot.sfx:undefined}:{}),
        title:shot.title,act:shot.act,dialogue,speaker,mode,action,modality,vendor:profile.id,audioMode,durationSec,startSec:totalSec,endSec:totalSec+durationSec,minSec,
        clocks:{speechSec,actionSec,cameraSec,bufferSec,rate:clock?.rate || 0,...(precise?{spokenSec:speechSec}:{})}})
      totalSec+=durationSec
    }
  }
  if(enabled && refs.size)matchReaction(clips,refs,list(source.characters))
  // Number after the vendor budget pass, including continuations of long dialogue.
  for(let i=0;i<clips.length;){
    const start=i++
    if(!clips[start].cutPlan)continue
    while(i<clips.length && clips[i].cutPlan && clips[i].masterId===clips[start].masterId)i++
    // An auto-title describes the opening beat only. A later cut may have
    // a different subject. Use its own verbatim source clause, never a
    // generated hold, a line of dialogue or a replacement for a named shot.
    const first=clips[start]
    const event=first.eventIds.length===1 && events.get(first.eventIds[0])
    const raw=event && !event.title && !event.shotId && !first.sourceShotId && event.action
    for(let j=start;j<i;j++){
      const c=clips[j]
      Object.assign(c.cutPlan,{part:j-start+1,total:i-start})
      if(j===start || typeof raw!=='string' || first.title!==actionTitle(raw) || c.title!==first.title ||
        c.eventIds.length!==1 || c.eventIds[0]!==event.id || c.action===first.action || !raw.includes(c.action))continue
      const title=actionTitle(c.action)
      if(title && !/[“”「」『』"\n\r]/u.test(title) && raw.split(/[，。；]/u).includes(title))c.title=title
    }
  }
  for (const id of byId.keys()) if (!used.has(id)) issue('error',`原始对白 ${id} 未分配`)
  if (!clips.length) issue('error','没有可规划的导演镜头')
  // Only the last continuation carries an editorial caption. Reserve
  // 5 displayed characters per second before trading trim handles.
  const reading=new Map()
  for(const task of list(source.postTasks)){
    if(task.label!=='叙事字幕')continue
    const clip=clips.findLast(c=>c.eventIds.includes(task.eventIds?.[0]))
    const seconds=Math.max(2,Array.from(task.text||'').length/5)
    const duration=allowed.find(n=>n>=seconds)
    if(!clip || reading.has(clip) || clip.dialogueIds.length || !duration || ((source.intent?.locks?.shotDuration || options.locks?.shotDuration) && seconds>clip.durationSec)){
      issue('error','叙事字幕没有独立、无对白且足够长的画面窗口，需至少 '+seconds+' 秒')
      continue
    }
    reading.set(clip,seconds)
    clip.minSec=Math.max(clip.minSec,seconds)
    clip.durationSec=Math.max(clip.durationSec,duration)
  }
  const cards=list(options.contextCards)
  const flexibleCards=cards.length && cards.every(c=>typeof c?.text==='string') &&
    !byId.size && !ledger && !source.oii && !source.shots?.length && !source.scheduleBrief &&
    !source.scriptScenes?.some(s=>s.durationSec>0) && !source.durationRangeSec && canAdapt(source,options)
  const captionTakes=flexibleCards && (
    (cutVersion>=6 && enabled && !reading.size && !source.postTasks?.length &&
      !source.events.some(e=>e.startSec!=null || e.endSec!=null) &&
      fitSilentTakes(clips,allowed,options.targetSec,cards.reduce((n,c)=>n+captionMs(c),0))) ||
    fitCaptionTakes(cards,clips,allowed,Number(options.targetSec??source.targetSec)))
  if(captionTakes)clips.forEach((c,i)=>{c.durationSec=captionTakes[i]})
  if(reading.size || captionTakes){
    totalSec=0
    for(const c of clips){c.startSec=totalSec;totalSec+=c.durationSec;c.endSec=totalSec}
  }
  if(source.oii && clips.length)totalSec=conformCuts(source,clips,allowed,issues) ?? totalSec
  totalSec=episodicTiming(source,clips,allowed,issues,options)??totalSec
  const budgets=screenplayBudget(source,clips,options,issues,staging && adapt)
  if(adapt && !ledger)totalSec=adaptEdit(source,clips,options,issues)??totalSec
  if(budgets.sceneBudgets && clips.at(-1)?.editSec!=null)totalSec=clips.at(-1).endSec
  // A fixed ledger owns the edit. Never recut globally before applying it.
  if(ledger && clips.length){
    const budget=eventWindows(source.events,clips,max)
    const canMove=budget && enabled && staging && cutVersion>=5 && source.intent?.mode!=='strict_time' &&
      options.eventTiming==='flexible' && options.storyMode==='direct' &&
      !source.scheduleBrief && !source.postTasks?.length && !source.scriptScenes?.length &&
      !source.issues?.some(i=>i.severity==='error') && !issues.some(i=>i.severity==='error') &&
      !source.events.some(e=>hold.test(e.action||'')) &&
      !(source.durationRangeSec && (budget.durationSec<source.durationRangeSec[0] || budget.durationSec>source.durationRangeSec[1])) &&
      (!(options.targetSec>0) || Math.round(options.targetSec*1000)===Math.round(budget.durationSec*1000))
    const flexible=canMove && budget.cuts
    if(canMove && budget.reason==='scene_boundary' && !source.scenes?.length &&
       source.events.every(e=>!e.locationId))budget.needsSceneEvidence=true
    const timeline=flexible?{...source,events:source.events.map((e,i)=>({...e,
      startSec:budget.cuts[i].startSec,endSec:budget.cuts[i].endSec}))}:source
    const conformed=conformCuts(timeline,clips,allowed,issues,true)
    if(conformed!=null){
      totalSec=conformed
      if(flexible){
        const changes=budget.cuts.filter(r=>r.startSec!==r.originalStartSec || r.endSec!==r.originalEndSec)
        const moved=new Map(changes.map(r=>[r.eventId,r]))
        for(const c of clips)if(moved.has(c.eventIds[0]))c.eventWindow=moved.get(c.eventIds[0])
        issues.push({severity:'warning',code:'event_retime',changes,
          message:'按同场景弹性分段调整 '+changes.length+' 个事件的取用时窗，保留原文、事件顺序和总时长 '+totalSec+' 秒，须试读核验。'})
      }
    }else if(budget){
      const fault=issues.find(i=>i.code==='source_timecode' && i.timing)
      if(fault){
        fault.timing.budget=budget
        fault.message+='。'+({total_shortfall:'全片最低时长仍缺 '+budget.shortfallSec+' 秒，移动切点无法解决',
          take_capacity:'当前素材总容量不足，须重新分镜',scene_boundary:'无可确认的同场景余量，禁止跨场借时',
          local_shortfall:'同场景有可用余量，本次保留原时码，候选切点见 timing.budget.cuts'})[budget.reason]
      }
    }
  }
  if(cutVersion>=5 && enabled && !source.oii){
    totalSec=trimSpeechGaps(clips,schedules,budgets,issues,ledger)??totalSec
  }
  if(staging)for(const c of clips){
    const setup=schedules.get(c.id)
    const windowSec=c.editSec??c.durationSec
    let stage=stagePerformance({...setup,windowSec})
    // The spoken estimate deliberately excludes short punctuation. Where
    // a later reaction would otherwise start at the exact last syllable,
    // reserve breath from unused time within this shot. Never shorten the
    // action, move the onset, override a timed slice, or expand the cut.
    // A one-word call can need this pause as much as a long sentence.
    if(Number.isInteger(setup.afterQuote) && !setup.countdown && !setup.voiceCue && setup.speechSec>0 &&
      stage.speech?.limitSec===stage.speech?.endSec && stage.speech && stage.minimumSec+0.35<=windowSec){
      const withBreath=stagePerformance({...setup,windowSec,speechSec:setup.speechSec+0.35})
      if(withBreath.minimumSec<=windowSec && withBreath.speech?.startSec===stage.speech.startSec &&
        withBreath.speech.limitSec===withBreath.speech.endSec){
        stage=withBreath
        stage.speech.breathSec=0.35
      }
    }
    const option=cutVersion>=4 && cameraOption(stage,setup)
    if(option)stage.cameraOption=option
    c.staging=stage
    c.clocks.cameraSec=stage.camera.primary==='static'?0:stage.camera.endSec
    if(stage.timeline.length>stage.limit || stage.minimumSec>windowSec || c.minSec>c.durationSec){
      issues.push({severity:'error',clipId:c.id,code:'staging_window',
        message:c.id+' 取用 '+windowSec+' 秒，'+stage.camera.label+'与动作至少需 '+stage.minimumSec+' 秒，主动作 '+stage.timeline.length+' 项，上限 '+stage.limit+' 项。请调整锁定条件或在动作落点拆镜，禁止加速或删减原动作。'})
    }
  }
  const target=Number(options.targetSec || source.targetSec)
  const strict=options.lockedDuration || options.strictDuration || ['timed','strict_time'].includes(options.mode)
  if (target>0 && (totalSec>target || (strict && totalSec!==target))) issues.push({severity:strict?'error':'warning',code:'target_duration',message:`预计总时长 ${totalSec} 秒，目标 ${target} 秒；请调整预算或审核改编，不自动删改对白`})
  if (strict && !(target>0)) issue('error','严格控时需要有效的目标总时长')
  for(const [clip,seconds] of reading)if((clip.editSec??clip.durationSec)<seconds)
    issue('error',clip.id+' 叙事字幕阅读时间不足 '+seconds+' 秒')
  return {clips,totalSec,generationSec:clips.reduce((n,c)=>n+c.durationSec,0),issues,...budgets}
}
