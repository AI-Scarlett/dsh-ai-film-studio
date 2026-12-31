import {contextTrack,offCameraBeat} from './report.mjs'
import {hiddenProp} from '../crew/reference-coverage.mjs'
import {cutLedger,continuityIndex} from '../crew/edit-continuity.mjs'
import {actingIssues} from '../crew/acting-evidence.mjs'
import {keyLightProblem,lightSideConflict} from '../crew/facing-light.mjs'
import {ensembleLayout} from './ensemble-layout.mjs'
// Reconstruct the independent reader's input from one completed automatic
// draft. Never forward the run, provider settings, raw messages or verdicts.
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'
import {contentHash} from '../production-spec.mjs'
import {matchesReview} from '../crew/review-evidence.mjs'
import {copyPayload,assetAlias} from '../exporters/copy-prompt.mjs'
import {parsePack} from './audit.mjs'
import {dialogueLines} from './dialogue-lines.mjs'
import {parseSource} from './source.mjs'
import {productionTables} from './production-tables.mjs'
import {costumeForClip,wardrobeMap} from './costume-scope.mjs'
import {layoutErrors,screenMap,speechViews,validView,views} from './scene-space.mjs'
import {speechRelation} from './gesture-timing.mjs'
import {speechIntervalError} from './performance-time.mjs'
import {speechWindow} from './speech-clock.mjs'
import {bindCamera} from '../storyboard/staging.mjs'

const sha=text=>createHash('sha256').update(text).digest('hex')
const valid=v=>typeof v==='string' && !!v.trim()
const ids=(rows,key='id')=>rows.map(r=>r[key])
const unique=values=>new Set(values).size===values.length
const close=(a,b)=>Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)<0.0005
const keys=Array.from({length:13},(_,i)=>String(i).padStart(2,'0'))
function check(ok,message){
  if(!ok)throw Object.assign(new Error(message),{code:'AUDIT_PACKET_INVALID'})
}
function rows(value,where){
  check(Array.isArray(value),where+' 缺少清单')
  return value
}
function index(list,key,where){
  const values=ids(rows(list,where),key)
  check(values.every(valid) && unique(values),where+' 编号缺失或重复')
  return new Map(list.map(r=>[r[key],r]))
}

function verifyRun(s,markdown){
  check(valid(s?.runId) && ['draft','running'].includes(s.status) && !s.approved && !s.formal_delivery &&
    !s.retainedPrevious && !s.error,'仅可复核当前未批准草稿')
  check(valid(markdown) && markdown===s.markdown && !markdown.includes('\n## 独立场记回溯（文字草稿）'),'须使用本次原始导出稿')
  check(valid(s.text) && s.text===s.preflight?.raw,'原稿与预检记录不符')
  check(!rows(s.issues,'运行问题').some(r=>['error','blocker','fatal'].includes(r?.severity)) &&
    !s.preflight.timing?.blocked && !Object.keys(s.partial||{}).length,'存在未解决的阻断或未完成交付')
  const progress=index(s.progress,'id','岗位进度')
  check(progress.size===keys.length && keys.every(id=>progress.get(id)?.status==='draft'),'00–12 岗须全部完成草稿')
  check(s.reading?.result?.ok===true,'00 联合读稿尚未完成')
  for(const id of keys.slice(1)){
    const o=s.outputs?.[id]
    check(o?.role_id===id && o.status==='DRAFT' && o.data?.status==='DRAFT' &&
      o.generation_status==='completed' && o.audit_status==='passed' && o.stage_reviewed===true &&
      !o.scope_partial && !o.human_decision,id+' 岗不是完整复核草稿')
    check(markdown.includes('交付核对码 '+contentHash(o.data)),id+' 岗交付与导出核对码不匹配')
  }
}

function readSource(s){
  const doc=s.preflight.source,script=s.storyFlow?.script?.body
  check(!s.storyFlow || valid(script),'故事开发缺少已生成剧本')
  const text=script||s.text
  const reading=s.reading.result
  const parsed=parseSource(text,s.options,reading.corrections||[])
  const events=index(doc.events,'id','事件'),dialogues=index(doc.dialogues,'id','对白')
  check(events.size && same(ids(parsed.events),ids(doc.events)) && parsed.events.every((e,i)=>
    e.text===doc.events[i].text && e.line===doc.events[i].line),'原稿重新读入后事件或行号不一致')
  const turns=list=>list.map(({line,speaker,text,mode})=>[line,speaker,text,mode])
  const expected=turns(doc.dialogues)
  check(same(turns(parsed.dialogues),expected) && same(turns(rows(reading.turns,'00 发言')),expected),
    '原稿、联合读稿与对白台账的发言顺序、原句、说话人或声源不一致')
  // Independently check marked dialogue even if the event and shot ledgers
  // made the same omission. Non-dialogue quotations remain script evidence.
  const lines=text.split(/\r?\n/u)
  check(doc.dialogues.every(t=>lines[t.line-1]?.includes(t.text)),'原稿对应行没有完整对白')
  const unmatched=[...doc.dialogues]
  for(const t of dialogueLines(text)){
    const i=unmatched.findIndex(d=>t.line===d.line && t.text===d.text &&
      (!t.speaker || t.speaker===d.speaker) && (!t.voiceOver || d.mode==='voice_over'))
    check(i>=0,'原稿对白无法逐句核对，请先核实说话人、原句及行号')
    unmatched.splice(i,1)
  }
  // A bare action line may not have enough context for either parser to
  // identify its speaker. Do not certify silence when the text names a cue.
  for(const n of new Set(doc.events.map(e=>e.line))){
    const remaining=doc.dialogues.filter(t=>t.line===n).map(t=>t.text)
    for(const m of (lines[n-1]||'').matchAll(/(?:说|问|答|喊|道|叫(?:了一声)?|传来|画外音|旁白)\s*[：:]?\s*(?:“([^”]+)”|「([^」]+)」|『([^』]+)』|"([^"]+)")/gu)){
      const i=remaining.indexOf(m.slice(1).find(Boolean))
      check(i>=0,'原稿第 '+n+' 行发言未完整登记')
      remaining.splice(i,1)
    }
  }
  const source=doc.events.map(e=>{
    const matched=doc.dialogues.filter(t=>t.eventId===e.id)
    check(same(e.dialogueIds,ids(matched)),e.id+' 事件与对白归属不一致')
    return {...e,direction:e.direction||'',dialogues:matched}
  })
  check(doc.dialogues.every(d=>events.has(d.eventId) && valid(d.text) && valid(d.speaker)),'存在未归属的发言')
  return {doc,script,source,events,dialogues}
}

function checkGeometry(lock,id){
  check(lock && !layoutErrors(lock.layout).length && views(lock).every(validView),id+' 缺完整平面图或机位，不能复算投影')
  const screenProjections=[],angleCheck=[]
  for(const view of views(lock)){
    const group=screenMap(lock,view).map(({u,depth,...r})=>({...r,u:u==null?null:+u.toFixed(5),depth:+depth.toFixed(5)}))
    check(group.length && group.filter(r=>r.kind==='person').length===lock.positions.length,id+' 存在无法投影的人物或地标')
    screenProjections.push(group)
    // Compare the linear projection against an independent angle calculation.
    const [x,y]=view.eye,axis=Math.atan2(view.target[1]-y,view.target[0]-x)
    const halfRad=view.hfov*Math.PI/360
    angleCheck.push(group.map(row=>{
      const xy=lock.layout.points[row.key],dx=xy[0]-x,dy=xy[1]-y
      const delta=axis-Math.atan2(dy,dx),depth=Math.hypot(dx,dy)*Math.cos(delta)
      const u=depth>1e-6?Math.tan(delta)/Math.tan(halfRad):null
      check(Math.abs(depth-row.depth)<0.000006 && (u===null?row.u===null:
        Number.isFinite(row.u) && Math.abs(u-row.u)<0.000006),id+' 角度复算与投影不符')
      // Both products use the same (unnormalized) axis so its length
      // cancels. Show the operands to prevent mixing unit and world axes.
      const ax=view.target[0]-x,ay=view.target[1]-y
      const numerator=dx*ay-dy*ax,denominator=(dx*ax+dy*ay)*Math.tan(halfRad)
      const uFraction=u!==null && row.kind==='person' && Math.abs(denominator)>1e-6?
        {numerator,denominator}:undefined
      return {point:row.key,xy,...(uFraction?{uFraction}:{}),deltaDeg:+(delta*180/Math.PI).toFixed(6),hfovHalfDeg:view.hfov/2,
        depth:+depth.toFixed(6),u:u===null?null:+u.toFixed(6)}
    }))
  }
  return {screenProjections,angleCheck}
}

function checkText(c,r,review,previous){
  const id=c.id
  check(c.draftState==='draft' && c.reviewState==='model_reviewed' && c.sourceKind==='crew' &&
    !r.draft && !r.unitIssues?.length,id+' 不是完整复核稿')
  check(valid(c.prompt) && contentHash(c.prompt)===c.fingerprint && r.prompt===c.prompt,id+' 编译正文或指纹不符')
  check(same(c.review,review) && review.verdict==='APPROVED' &&
    !rows(review.issues,id+' 终审问题').some(x=>['A','B','error','blocker'].includes(x.severity)) &&
    !rows(review.rework_tasks,id+' 返工').some(x=>x.status!=='RESOLVED') &&
    Array.isArray(review.context_compared) && review.context_compared.includes(id) &&
    (!previous || review.context_compared.includes(previous)) &&
    matchesReview(review,c.prompt,c.fingerprint),id+' 终审结论、邻镜或原稿依据不符')
  const copy=copyPayload({mode:c.modality,compiled_prompt:c.prompt,reference_list:c.referenceList,prompt_dialect:c.dialect})
  check(!copy.errors.length && copy.rows.length && same(copy.rows,c.copy_bindings) &&
    copy.text===c.copy_prompt && r.copy_prompt===c.copy_prompt,id+' 投喂副本无法按原槽位还原')
  const q=review.prompt_quote?.trim()
  check(q===c.fingerprint || q===c.prompt || (valid(q) && Array.from(q).length>=8 &&
    c.prompt.includes(q) && c.copy_prompt.includes(q)),id+' 终审引文未命中正文与副本')
  const bindings=ids(copy.rows)
  check(unique(bindings) && same(ids(c.bindings),bindings) && same(ids(r.bindings),bindings),id+' 挂图顺序不一致')
  check(r.bindings.every((b,i)=>{
    const ref=c.referenceList[i]
    const slot=[ref.subject && c.dialect?.multiline ? '<Subject '+ref.subject+'>' : '',ref.slot].filter(Boolean).join(' / ')
    return b.name===ref.name && (!slot || slot===b.slot)
  }),id+' 挂图名称或槽位与原始清单不一致')
  return bindings
}

// Only the action beats share a serial clock. Camera and speech can run
// alongside them, but each must fit the edit, not just the generated clip.
export function checkStagingTracks(c,planned){
  const {id,staging}=c,edit=c.editSec??c.durationSec
  check(close(staging?.windowSec,edit) && Number.isFinite(staging.minimumSec) &&
    staging.minimumSec>=0 && staging.minimumSec<=edit+0.0005 && Number.isInteger(staging.limit) &&
    rows(staging.timeline,id+' 调度').length<=staging.limit,id+' 调度超出取用时长或动作上限')
  const within=row=>Number.isFinite(row?.startSec) && Number.isFinite(row.endSec) &&
    row.startSec>=0 && row.startSec<row.endSec && row.endSec<=edit+0.0005
  let cursor=0
  for(const [i,beat] of staging.timeline.entries()){
    check(within(beat) && beat.startSec>=cursor,id+' 动作轨第 '+(i+1)+' 项时间窗无效、越界或重叠')
    cursor=beat.endSec
  }
  if(staging.camera!==undefined || planned?.camera){
    check(within(staging.camera) && valid(staging.camera.primary),id+' 摄影轨时间窗无效或越界')
  }
  const speech=staging.speech
  if(speech!==undefined)check(within(speech) && (speech.limitSec===undefined ||
    Number.isFinite(speech.limitSec) && speech.limitSec>=speech.endSec && speech.limitSec<=edit+0.0005),
    id+' 发言时间窗无效或越界')
  if(planned){
    const selected=bindCamera(planned,c.shotIR?.camera?.camera_motion)
    check(same(staging.timeline,selected.timeline) && same(staging.speech,selected.speech) &&
      same(staging.camera,selected.camera) && staging.limit===selected.limit &&
      close(staging.minimumSec,selected.minimumSec) && close(staging.windowSec,selected.windowSec),
      id+' 动作、发言或摄影轨与预排及选用运镜不一致')
  }
}

function checkTiming(c,r,plan,previous,turn){
  const {id,audio,staging}=c,edit=c.editSec??c.durationSec
  check(['id','eventIds','dialogueIds','speaker','mode','durationSec','startSec','endSec','editSec']
    .every(k=>same(c[k],plan[k])),id+' 分配或时码与预排不一致')
  check(close(c.startSec,previous?.endSec??0) && edit>0 && edit<=c.durationSec &&
    close(c.endSec-c.startSec,edit) && close(r.startSec,c.startSec) && close(r.endSec,c.endSec) &&
    close(r.durationSec,c.durationSec) && close(r.editSec??r.durationSec,edit),id+' 剪辑时间轴不一致')
  check(audio?.clipId===id && audio.startSec===c.startSec && audio.endSec===c.endSec &&
    same(audio.dialogueIds,c.dialogueIds) && audio.speaker===c.speaker && audio.dialogue===c.dialogue &&
    audio.sourceMode===c.mode,id+' 声画起止秒或音轨归属不符')
  const sound=c.shotMaster?.sound
  check(sound && ['mode','speaker','dialogue','sourceMode','speechRoute','rate','sfxRoute','sfx','musicRoute','music']
    .every(k=>sound[k]===audio[k]),id+' 镜头主档与音轨不符')
  checkStagingTracks(c,plan.staging)
  const window=speechWindow(c)
  check(window!==null && same(window,r.speechWindow),id+' 发声时窗无效或与导出不符')
  if(!turn){
    check(!c.dialogue && !c.speaker && c.mode==='none' && audio.speechRoute==='none' &&
      !r.dialogue && !r.audio && !staging.speech,id+' 无对白镜含多余发言')
    return window
  }
  check(c.eventIds.includes(turn.eventId) && c.speaker===turn.speaker && c.dialogue===turn.text &&
    c.mode===turn.mode && (!turn.characterId || audio.voiceId===turn.characterId),id+' 原句、角色或声源错配')
  check(audio.speechRoute==='post' ? !r.dialogue && r.audio?.dialogue===turn.text && r.audio.speaker===turn.speaker :
    audio.speechRoute==='native' && !r.audio && r.dialogue===turn.text && r.mode===turn.mode,id+' 导出对白或声音路由不符')
  const speech=staging.speech
  check(window && close(window.startSec,speech?.startSec) && speech.endSec>speech.startSec &&
    speech.endSec<=window.endSec+0.0005,id+' 发言未落入有效时间窗')
  return window
}

function textEvidence(prompt,turn,i){
  const phrases=prompt.split('\n').flatMap(line=>/^\s*(?:绑定图|References\b|subject_definitions:)/iu.test(line)?[]:
    line.split(/(?<=[;；。！？]|[a-zA-Z”’"]\.) (?=[A-Z@])/u)).map(q=>q.trim()).filter(q=>{
    const body=q.replace(/@[\p{L}\p{N}_]+|<(?:Picture|Subject) \d+>/gu,'').trim()
    return Array.from(body).length>=8 && /\p{L}/u.test(body)
  })
  check(phrases.length,'实际投喂稿没有可逐字核对的正文')
  const terms=/\b(?:he|she|him|his|her|hers|herself|himself|man|woman|male|female)\b/giu
  return {cited:Object.fromEntries(phrases.map((q,j)=>['Q'+(i+1)+'_'+(j+1),q])),
    genderTerms:[...prompt.matchAll(terms)].map(m=>({term:m[0],context:prompt.slice(Math.max(0,m.index-18),m.index+18)})),
    pronouncedHan:turn?[{id:turn.id,characters:(turn.text.match(/\p{Script=Han}/gu)||[]).length}]:[]}
}

// A composite is a single physical slot. Reconstruct its contributors from
// both planning records, not from the reader's claims or the alias alone.
function checkLayout(c,plan,preflight,catalog,exported){
  const all=[c.bindings,c.copy_bindings,c.referenceList,plan.bindings]
  if(!all.some(group=>group?.some(b=>b?.kind==='layout' || /^layout:/iu.test(b?.id))))return
  const b=c.bindings.at(-1),id=b?.id,alias=b?.kind==='layout' && assetAlias(b)
  const registered=rows(preflight.assets,'预排主档').filter(a=>a.id===id)
  const parts=rows(b?.componentIds,c.id+' 合成图来源')
  const count=id?.match(/^layout:CLIP_\d+:(\d+)$/u)
  const ensemble=c.bindings.length>1
  check(alias && valid(id) && valid(b.name) && !catalog.has(id) &&
    registered.length===1 && registered[0].clipIds?.includes(c.id) && all.every(group=>same(ids(group),ids(c.bindings))) &&
    [...all.map(group=>group.at(-1)),registered[0]].every(r=>r.kind==='layout' && !r.parentId && r.id===id && r.name===b.name &&
      (r.alias===undefined || r.alias===alias) && (r.componentIds===undefined || same(r.componentIds,parts))) &&
    c.copy_bindings.at(-1).alias===alias && same(plan.bindings.at(-1).componentIds,parts) &&
    same(registered[0].componentIds,parts) && parts.length>1 && unique(parts) && (!count || Number(count[1])===parts.length),
    c.id+' 合成图槽位、别名或预排来源不符')
  if(ensemble){
    const group=ensembleLayout(b,ids(c.bindings).slice(0,-1),k=>catalog.get(k))
    const shots=preflight.shots.filter(s=>s.bindings?.some(a=>a.id===id)).map(s=>s.id)
    check(['multi_ref','ref_video'].includes(c.modality) && group && same(registered[0].clipIds,shots) &&
      registered[0].clipId===shots[0] && (shots[0]!==c.id || same(group.actors,parts)) &&
      same(ids(exported.bindings,'name'),ids(c.bindings,'name')),c.id+' 附加站位合成图成员、顺序或引用镜号不符')
    for(const [i,r] of c.bindings.slice(0,-1).entries()){
      const a=catalog.get(r.id),masters=preflight.assets.filter(m=>m.id===r.id)
      check(masters.length===1 && masters[0].clipIds?.includes(c.id) &&
        [...all.map(x=>x[i]),masters[0]].every(x=>x.name===a.name && !x.parentId && !x.componentIds?.length &&
          [a.kind,a.kind+'s'].includes(x.kind) && (x.alias===undefined || x.alias===group.aliases[i])) &&
        c.copy_bindings[i].alias===group.aliases[i],c.id+' 附加合成图直挂主档或别名不符')
    }
  }else check(c.modality==='multi_ref' && !/^layout:\d+$/u.test(id),c.id+' 合成图槽位不符')
  for(const key of parts){
    const a=catalog.get(key),initial=preflight.assets.filter(x=>x.id===key)
    check(valid(key) && !/^layout:/iu.test(key) && a && initial.length===1 &&
      [a,initial[0]].every(x=>valid(x.name) && x.name!==key && !x.parentId && !x.componentIds?.length && x.kind===a.kind),
      c.id+' 合成图组件缺失、嵌套或主档不符')
  }
  return {id,componentIds:parts,alias,...(ensemble?{ensemble:true,name:b.name}:{})}
}

function evidenceRows(c,turn,bindings,assets,costume,ledger,layout,contributors,blocks){
  const records=ledger.filter(r=>r[0]===c.id)
  const find=id=>{
    const found=records.filter(r=>r[1]===id)
    check(found.length===1 && found[0].slice(4,7).every(valid),c.id+' 逐镜状态或动作依据缺失或重复')
    return found[0]
  }
  const standalone=layout && !layout.ensemble
  const actual=standalone?layout.componentIds:layout?bindings.slice(0,-1):bindings
  const auditRows=actual.map(id=>{
    const entry=standalone?{id,use:'component',layoutId:layout.id}:{id,use:'direct'}
    const prop=assets.find(a=>a.id===id && a.kind==='prop')
    if(prop && (contributors.has(id) || prop.state_timeline.length>1)){
      const state=find(id)
      check(state[2]===(standalone?'道具合成参考':'道具参考'),c.id+' 合成图道具缺少画内状态')
      entry.state=state[4]
    }
    if(costume.some(g=>g.character_id===id)){
      const garment=costumeForClip(c,id,costume,blocks)
      check(garment,c.id+' '+id+' 服装与本镜场次不能唯一对应，核实 01 的 event_ids 和 09 的 applicable_blocks')
      const [,costumeId,mode,owner,condition,openingBeat11,endBeat11]=find(garment.costume_id)
      check(mode==='服装档案随角色核对' && owner===id,c.id+' 服装与角色错配')
      entry.costumeLedger={costume:costumeId,condition,openingBeat11,endBeat11}
    }
    return entry
  })
  for(const a of assets){
    if(actual.includes(a.id))continue
    if(a.kind==='prop' && a.state_timeline.some(t=>t.shot_id===c.id)){
      const state=find(a.id)
      const hidden=state[2]==='画外登记' && a.state_timeline.length>1 &&
        a.state_timeline.some(t=>t.shot_id===c.id && hiddenProp(t))
      check(state[2]==='道具登记，未直接挂图' || hidden,c.id+' 道具在画与挂图关系需另行核实')
      auditRows.push({id:a.id,use:a.state_timeline.length===1?'single_prop':'tracked_prop',state:state[4],...(hidden?{offscreen:true}:{})})
    }
    if(a.kind==='character' && turn?.mode==='voice_over' && turn.characterId===a.id){
      check(c.speaker===a.name && c.audio.speechRoute==='native',c.id+' 画外音无明确原声依据')
      auditRows.push({id:a.id,use:'voice_only',speaker:c.speaker,dialogue:turn.text})
    }
  }
  return auditRows
}

function assemble(s,markdown){
  verifyRun(s,markdown)
  const {source,events,dialogues,doc,script}=readSource(s)
  const byId=index(s.clips,'id','执行片'),actual=parsePack(markdown)
  check(byId.size && same(ids(actual),ids(s.clips)) && same(ids(s.preflight.shots),ids(s.clips)),'执行片、预排及导出镜号不一致')
  const role=(id,key)=>rows(s.outputs[id].data[key],id+' '+key)
  const director=role('04','shots'),camera=role('05','shot_camera_specs'),acting=role('06','shot_performances')
  const costume=role('09','costumes'),keyframes=role('10','image_tasks'),blocking=role('11','shots'),reviews=role('12','reviews')
  check(costume.every(g=>valid(g?.character_id) && valid(g?.costume_id)) && unique(ids(costume,'costume_id')),
    '09 服装缺少角色、档案 ID 或档案 ID 重复')
  const groups={'04':director,'05':camera,'06':acting,'10':keyframes,'11':blocking,'12':reviews}
  for(const [id,group] of Object.entries(groups))
    check(group.every(r=>byId.has(r.shot_id)),id+' 岗引用了未交付的执行片')
  const assets=[]
  for(const [n,k,field,kind] of [['07','character_visual_assets','character_id','character'],['08','scenes','scene_id','scene'],['09','props','prop_id','prop']]){
    for(const a of role(n,k)){
      const id=a[field],name=a.name||a.scene_name||doc.characters.find(v=>v.id===id)?.name
      check(valid(name),n+' 资产缺少名称')
      if(kind==='prop')check(rows(a.state_timeline,'道具状态').length &&
        unique(ids(a.state_timeline,'shot_id')) && a.state_timeline.every(t=>byId.has(t.shot_id)),'道具逐镜状态缺失、重复或不属于本次交付')
      assets.push({...a,id,name,kind})
    }
  }
  const catalog=index(assets,'id','资产')
  check(catalog.size,'资产主档为空')
  const blocks=s.outputs['01'].data.scene_blocks
  if(costume.some(g=>g.applicable_blocks?.length)){
    const eventsInBlocks=wardrobeMap(blocks).flatMap(([,keys])=>keys)
    check(eventsInBlocks.length===events.size && eventsInBlocks.every(id=>events.has(id)),
      '09 服装场次与原稿事件不一致，核对 01 的场次编号及事件归属')
  }
  const tables=productionTables({clips:s.clips,layoutMasters:assets,source:doc,propRecords:role('09','props'),roleEvidence:[{role:'01',sceneBlocks:blocks},{role:'09',costumes:costume}],
    assets:role('08','scenes').map(sceneLight=>({id:sceneLight.scene_id,kind:'scene',sceneLight}))}).join('\n')
  check(valid(tables) && markdown.includes(tables),'导出摄影、灯光、服装或道具表与岗位记录不符')
  const section=title=>{
    const parts=markdown.split('### '+title+'\n')
    check(parts.length===2,'导出缺少或重复 '+title)
    return parts[1]
  }
  const links=section('服装与道具逐镜核对依据').split('\n### ')[0]
  const exportTables=section('逐镜摄影与状态继承').split('### 服装与道具逐镜核对依据')[0]
  const ledger=links.split('\n').filter(l=>l.startsWith('| ') && l.endsWith('|')).slice(2)
    .map(l=>l.slice(1,-1).split('|').map(v=>v.trim()))
  check(ledger.every(r=>r.length===7 && byId.has(r[0])),'逐镜登记表列数或片号异常')
  const contributors=new Set(s.clips.flatMap(c=>c.bindings.filter(b=>b.kind==='layout').flatMap(b=>b.componentIds)))
  const comparisons=new Map(continuityIndex(s.clips,groups['04'],groups['06'],groups['05']).map(r=>[r.id,r]))
  const clips=s.clips.map((c,i)=>{
    const id=c.id,r=actual[i],previous=s.clips[i-1]
    const assigned={}
    for(const [n,group] of Object.entries(groups)){
      const records=group.filter(o=>o.shot_id===id)
      check(n==='06'?unique(ids(records,'character_id')):records.length===1,id+' '+n+' 岗逐镜记录缺失或重复')
      const evidence=records.map(row=>({version:n+'-v'+s.outputs[n].version,hash:contentHash(row)}))
      check(same(c.evidence?.[n],evidence),id+' '+n+' 岗归档与编译时版本不符')
      assigned[n]=n==='06'?records:records[0]
    }
    const dir=assigned['04'],performers=assigned['06'],video=assigned['11']
    check(same(c.shotIR?.director,dir) && same(c.shotIR.camera,assigned['05']) &&
      same(c.shotIR.video,video) && same(c.performances,performers) && same(c.images,[assigned['10']]),id+' 上游镜头档案不一致')
    const bindings=checkText(c,r,assigned['12'],previous?.id)
    const layout=checkLayout(c,s.preflight.shots[i],s.preflight,catalog,r)
    check(c.copy_bindings.every(b=>b.id===layout?.id || catalog.get(b.id)?.name===b.name) && same(video.asset_refs,bindings) &&
      same(ids(assigned['10'].reference_slots,'asset_id'),bindings),id+' 资产回溯或 10、11 号挂图顺序错误')
    check(rows(c.eventIds,id+' 事件').length && unique(c.eventIds) && c.eventIds.every(k=>events.has(k)),id+' 事件映射不全')
    check(rows(c.dialogueIds,id+' 发言').length<=1,id+' 多句对白须逐句核查，不能合并审计')
    const turn=dialogues.get(c.dialogueIds[0])
    check(!c.dialogueIds.length || turn,id+' 未知对白')
    const window=checkTiming(c,r,s.preflight.shots[i],previous,turn)
    if(turn?.mode==='on_screen' && turn.characterId){
      const row=performers.find(p=>p.character_id===turn.characterId)
      const error=speechIntervalError(row?.micro_timeline,c.staging.speech,window.endSec)
      check(!error,id+' 06 '+turn.characterId+' '+error)
    }
    const {screenProjections,angleCheck}=checkGeometry(dir.spatial_lock,id)
    check(dir.spatial_lock.positions.every(p=>screenProjections[0].some(point=>
      point.kind==='person' && point.name===p.character_id && point.side===p.screen_side)),id+' 人物屏幕侧与坐标不符')
    let speakerViews
    if(turn?.mode==='on_screen'){
      speakerViews=speechViews(dir.spatial_lock,turn.characterId,c.staging.speech,screenProjections)
      check(speakerViews?.some(v=>v.visible),id+' 画内发言人未入画或发声时机位不可核，须核对发声窗和内切点')
    }
    const auditRows=evidenceRows(c,turn,bindings,assets,costume,ledger,layout,contributors,blocks)
    const lightProblem=lightSideConflict(dir,assigned['05'])||keyLightProblem(dir.spatial_lock,assigned['05'])
    check(!lightProblem,id+' 05 '+lightProblem)
    const issues=actingIssues({shot_id:id,dialogue_character_id:turn?.characterId,dialogue_ids:c.dialogueIds,
      dialogue_mode:turn?.mode,character_ids:ids(performers,'character_id')},performers)
    check(!issues.length,id+' 06 '+issues.join('；'))
    const beatCheck={...comparisons.get(id),atZero:performers.map(a=>[a.character_id,a.start_pose]),firstMovement:c.staging.timeline[0]||null,
      firstStage:video.action_sequence?.起势||video.action_sequence?.start}
    check(valid(beatCheck.firstStage) && beatCheck.atZero.every(([who,pose])=>valid(who) && valid(pose)),id+' 缺少起姿或起势')
    const cue=offCameraBeat(c)
    if(cue){
      const label='画外动作原句：'+cue
      const lines=markdown.split('\n').filter(l=>l.startsWith('- '+id+' ｜ ') && l.includes(label))
      check(lines.length===1 && r.copy_prompt.includes(cue),id+' 画外动作时序与投喂稿或剪辑表不符')
      beatCheck.offCamera={edit:lines[0],events:c.eventIds.map(k=>events.get(k).text),
        director:dir.action,process:video.action_sequence.物理过程||video.action_sequence.process,copyQuote:cue}
    }
    const speechCheck=speechRelation(turn,performers)
    return {id,...(speechCheck?{speechCheck}:{}),events:c.eventIds,dialogueIds:c.dialogueIds,speaker:c.speaker,mode:c.mode,audio:c.audio,
      startSec:c.startSec,endSec:c.endSec,generatedSec:c.durationSec,editSec:c.editSec??c.durationSec,bindings,...(layout?{layout}:{}),copy_prompt:r.copy_prompt,staging:c.staging,speechWindow:window,
      screenProjections,...(screenProjections.length>1 && speakerViews?{speakerViews}:{}),auditRows,...textEvidence(r.copy_prompt,turn,i),angleCheck,beatCheck}
  })
  check(close(clips.at(-1).endSec,s.preflight.totalSec),'成片总时长不一致')
  check(same(clips.flatMap(c=>c.dialogueIds),ids(doc.dialogues)),'对白顺序、遗漏或重复')
  check(same([...new Set(clips.flatMap(c=>c.events))],ids(source)),'事件覆盖不全或顺序不符')
  check(new Set(clips.flatMap(c=>ids(c.auditRows))).size===catalog.size,'有资产缺少逐镜回溯依据')
  const {cuts,errors}=cutLedger(s.clips)
  check(!errors.length,errors.join('；'))
  const clipClock=clips.map(c=>({picture:[c.id,c.startSec,c.endSec],audio:[c.audio.clipId,c.audio.startSec,c.audio.endSec]}))
  const notes=markdown.split('\n').filter(l=>l.startsWith('- 拟音取舍｜')||l.startsWith('- 创作边界｜')||l.startsWith('- 发声时长按'))
  // Director suggestions and the final sound track are separate records.
  // Show what was actually exported, including explicit empty tracks.
  const mixSheet=clips.map(c=>({shot:c.id,speechRoute:c.audio.speechRoute,
    sfxRoute:c.audio.sfxRoute,finalSfx:c.audio.sfx||'',musicRoute:c.audio.musicRoute,
    writtenCue:c.copy_prompt.match(/(?:Ambient sound|环境音|音效)[:：]\s*[^.。\n]+/iu)?.[0]||''}))
  // Preserve exact, numbered antecedent context. The reader, not a pattern
  // match, must decide whether a pronoun has a unique referent.
  const mentions=s.text.split(/\r?\n/u).flatMap((line,i)=>/(?:他|她)(?!们|人|乡|方|日|处|国)/u.test(line)?
    [{line:i+1,text:line}]:[])
  const reference=mentions.length?{mentions,instruction:'逐处核实原文代词的指向，连同相邻句和人物关系判断。不能单凭称谓、职业、外貌或身份猜测性别；如指代有歧义仍须保留疑点并核查。'}:null
  // Supply only screenplay facts actually printed in the writer section.
  // The action-only script deliberately has no logline or weather columns.
  const writer=s.outputs['01']?.data
  const evidenceSection=markdown.split('### 岗位来源与逐片复核依据\n')[1]?.split('\n### ')[0]||''
  const writerLines=evidenceSection.split('\n').filter(l=>l.startsWith('- 01-v') &&
    l.endsWith('交付核对码 '+contentHash(writer)))
  const writerLine=writerLines.length===1?writerLines[0]:''
  const details=writerLine?evidenceSection.split(writerLine+'\n')[1]?.split('\n- ')[0]?.split('\n')||[]:[]
  const logline=writer?.logline
  const screenplay={}
  const captions=[]
  if(s.options?.contextCards?.length){
    const expected=contextTrack(s.options.contextCards,s.clips)
    check(expected && s.options.contextCards.every(c=>s.text.includes(c.text)) &&
      same(expected,markdown.split('\n').filter(line=>line.startsWith('- 原文字幕｜'))),
      '原文字幕、镜号或剪辑时窗与实际导出稿不符')
    captions.push(...expected)
  }
  for(const c of s.clips.slice(0,2)){
    if(!c.openingCaption)continue
    const instruction='- '+c.id+' ｜ '+c.startSec+'–'+c.endSec+' 秒 ｜ '+c.openingCaption
    const subtitle=c.openingCaption.match(/^仅后期叠字，禁止朗读，避开人物与动作区域。(开场|时空)字幕：([\d\p{Script=Han}，]+。?)$/u)
    check(subtitle && s.text.includes(subtitle[2]) && !c.dialogue &&
      (subtitle[1]!=='时空' || c.startSec===0 && c.copy_prompt.includes(subtitle[2])) &&
      (c.endSec-c.startSec)*6>=[...subtitle[2].replace(/。$/u,'')].length &&
      markdown.split('\n').filter(l=>l===instruction).length===1,
      '开场后期字幕与原文、剪辑时间或制作附录不一致')
    captions.push(instruction)
  }
  if(captions.length)screenplay.postCaption=captions
  if(valid(logline) && writerLine.includes(' ｜ '+logline+' ｜ '))screenplay.logline=logline
  const scenes=(Array.isArray(blocks)?blocks:[]).flatMap(b=>{
    const {scene_block_id,scene_name,time_weather}=b||{}
    const line='- '+[scene_block_id,scene_name,time_weather].join(' ｜ ')
    if(![scene_block_id,scene_name,time_weather].every(valid) ||
       !details.some(l=>l.trim()===line || l.trim().startsWith(line+' ｜ ')))return []
    return [{scene_block_id,scene_name,time_weather}]
  })
  if(scenes.length)screenplay.scenes=scenes
  // Report the exact scope of each join, including scene-index events.
  // This never populates the reviewer's response or proves coverage.
  const eventIndex=new Map(source.map(e=>[e.id,{id:e.id,shots:[],auditIds:new Set()}]))
  for(const clip of clips)for(const id of clip.events){
    const entry=eventIndex.get(id)
    entry.shots.push(clip.id)
    for(const row of clip.auditRows)entry.auditIds.add(row.id)
  }
  const eventScope=[...eventIndex.values()].map(({id,shots,auditIds})=>({id,shots,auditIds:[...auditIds]}))
  const eventGroups=new Map()
  for(const {id,shots,auditIds} of eventScope){
    if(!shots.length)continue
    const key=JSON.stringify([shots,auditIds])
    if(!eventGroups.has(key))eventGroups.set(key,{shots,events:[],auditIds})
    eventGroups.get(key).events.push(id)
  }
  const sharedEventScope=[...eventGroups.values()].filter(g=>g.events.length>1).map(g=>({
    ...g,checkStowed:clips.filter(c=>g.shots.includes(c.id)).flatMap(c=>c.auditRows
      .filter(r=>r.use==='tracked_prop' || r.offscreen).map(r=>({shot:c.id,id:r.id,use:r.use,state:r.state})))
  }))
  const storyContext=script?{mode:s.storyFlow.mode,scope:s.storyFlow.scope||'',locked:s.storyFlow.locked,
    adaptedSpeech:s.storyFlow.adaptedSpeech||[],...(Object.keys(screenplay).length?{screenplay}:{})}:null
  return {...(storyContext?{storyContext}:{}),...(reference?{reference}:{}),mixSheet,code:s.code||s.runId,runId:s.runId,sourceHash:sha(s.text),markdownHash:sha(markdown),original:s.text,
    ...(script?{script}:{}),source,eventScope,...(sharedEventScope.length?{sharedEventScope}:{}),dialogues:doc.dialogues,clips,assets,links,director,camera,acting,costume,keyframes,blocking,
    exportTables,clipClock,cutLedger:cuts,...(notes.length?{exportNotes:notes}:{})}
}

export function buildAuditPacket(s,markdown){
  try{return structuredClone(assemble(s,markdown))}
  catch(error){
    if(error?.code==='AUDIT_PACKET_INVALID')throw error
    check(false,'草稿结构不完整或不支持独立逐镜回读')
  }
}
