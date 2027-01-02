import {auditStages} from './stage-proof.mjs'
import {auditEvents} from './event-contract.mjs'
import {checkTask,reviewPatterns,uploadOrder,groupMessages} from './reading-contract.mjs'
import {isReading,checkReading,readProject} from './reading-pack.mjs'
import {actionWindows,checkClipEvidence,suppliedMasks} from './clip-evidence.mjs'
import {checkContinuity} from './continuity-readback.mjs'
import {splitUnits,unitHeader} from './import-units.mjs'
import {checkNativeEdits} from './edit-map.mjs'
import {auditNativeTable,executableTurns,compareSpeech} from './turn-proof.mjs'
import {deliverySchema,renderDelivery,checkNativeRef,importCase,checkCase} from './delivery-document.mjs'
import {checkHandoff} from './handoff-check.mjs'
import {prepareCopies} from '../exporters/copy-prompt.mjs'
import {readSections,unitFindings,readNativeSound} from './unit-audit.mjs'
import {parsePack} from './audit.mjs'
import {maskSchedule,maskReadback} from './mask-schedule.mjs'
import {checkProductionSpec} from './delivery-spec.mjs'

import {vendorCapabilities} from '../storyboard/vendor-capabilities.mjs'
import {checkPromptLimit} from '../storyboard/prompt-dialect.mjs'

// Recount both rendered forms. Never accept supplied counts, infer a channel
// from a brand, or treat a local text pass as vendor acceptance.
function readPromptLimits(clips,failures,warnings,accept){
  const profiles=vendorCapabilities()
  const groups=new Map()
  for(const c of clips){
    if(c.postOnly)continue
    const profile=profiles.find(p=>p.id===c.vendor || !accept && !c.unit && p.aliases?.includes(c.vendor))
    if(accept && c.unit && !c.declaredMode)warnings.push(c.id+' 未声明模态，仅按绑定推测 '+c.modality)
    if(accept && profile && c.modality && !profile.modes.includes(c.modality))
      failures.push(c.id+' '+profile.id+' 不支持 '+c.modality)
    if(accept && profile){
      const {min,max,enum:allowed}=profile.duration
      if(c.durationSec<min || c.durationSec>max || allowed?.length && !allowed.includes(c.durationSec))
        failures.push(c.id+' 生成时长不在 '+profile.id+' 档案范围内')
      if(profile.max_reference_images!=null && c.bindings?.length>profile.max_reference_images)
        failures.push(c.id+' 参考图数量超过 '+profile.id+' 档案上限')
      if(profile.pending_reasons?.length)warnings.push(profile.id+' 档案待核实 '+profile.pending_reasons.join('、'))
    }
    if(!profile || !profile.modes.includes(c.modality)){
      warnings.push(c.id+' 缺少可核验的渠道与模态，未判定提示词长度')
      continue
    }
    const key=profile.id+'/'+c.modality
    const raw=checkPromptLimit(c.prompt,profile,c.modality)
    const copy=c.copy_prompt?checkPromptLimit(c.copy_prompt,profile,c.modality):null
    if(!groups.has(key))groups.set(key,{vendor:profile.id,modality:c.modality,source:profile.source_url,
      counting:raw.counting,limit:raw.limit,status:'within_limit',shots:[]})
    const group=groups.get(key)
    group.shots.push({id:c.id,native:raw.value,copy:copy?.value??null,...(accept?{source:c.vendorSource||'header'}:{})})
    if(raw.ok===false || copy?.ok===false){
      group.status='over_limit'
      failures.push(c.id+' '+key+' 正文或挂图稿超过渠道上限 '+raw.limit+' '+raw.counting+'，请拆镜或精简后复核')
    }else if(raw.ok===null || copy?.ok===null){
      if(group.status!=='over_limit')group.status='unverified'
      warnings.push(key+' 渠道上限或计量方式未核实，不能判定是否超限')
    }
  }
  return [...groups.values()]
}

function summary(failures,warnings){
  const status=failures.length?'blocked':warnings.length?'review_required':'passed'
  return {status,ready:status==='passed',failures:new Set(failures).size,warnings:new Set(warnings).size}
}

function checkInventory(parsed,warnings){
  const {units,visible}=parsed
  const notes=visible.join('\n')
  const claimed=notes.match(/时间段[：:]\s*(\d+)\s*个/u)
  const phases=units.reduce((n,u)=>n+u.phases.length,0)
  if(claimed && +claimed[1]!==phases)warnings.push('动作时间段声明 '+claimed[1]+' 个，实际 '+phases+' 个')
  const shared=units.filter(u=>u.speechWindows.some((w,i,all)=>w.source==='phase' &&
    all.some((v,j)=>j<i && v.source==='phase' && v.start===w.start && v.end===w.end)))
  if(shared.length && /每句独占/u.test(notes))warnings.push('台词声明逐句独占，实际共用动作段 '+shared.map(u=>u.id).join('、'))
  const ids=new Set()
  let repeated=false
  for(const u of units){
    const m=u.origin?.match(/^S(\d+)(?:\s*[-–—~至]\s*S?(\d+))?$/iu)
    if(m && !u.sourceShots.length && !u.editRecord.sourceVersion){
      const start=+m[1],end=Number(m[2]||m[1])
      if(!Number.isSafeInteger(end) || end<start || end-start>=800){warnings.push(u.id+' 原镜范围不可读');continue}
      for(let n=start;n<=end;n++){
        if(ids.has(n))repeated=true
        ids.add(n)
      }
    }
    for(const job of u.post_masks){
      if(/逐张|[二三四五六七八九十\d]组四角/u.test(job.action))
        warnings.push(u.id+' '+job.target+' 多个目标共用一个区域，须拆分定位')
    }
  }
  if(repeated)warnings.push('原镜编号重复引用，最高 S'+[...ids].reduce((a,b)=>Math.max(a,b),0)+'，请补来源版本及拆分对照')
  if(!units.some(u=>u.post_masks.length) && units.some(u=>/核准贴图|跟踪替字|后期叠字|逐帧贴/u.test(u.prompt)))
    warnings.push('正文要求后期贴图或叠字，缺少带入出点及归一化区域的遮罩台账')
}

export function precheckDelivery(input,{full=false,all=false,promptLimits=false,accept=false,reading=false,source,peer,task}={}){
  if(typeof input==='string' && accept && (/^# [^\n]*全量包/mu.test(input)||isReading(input)))reading=true
  if(reading){
    accept=true
    if(typeof input!=='string')return {ok:false,status:'blocked',ready:false,failures:['阅读版须提交 Markdown'],warnings:[]}
  }
  if(accept)full=all=promptLimits=true
  const legacy=input?.schema==='dsh-full-case/1.0'?input:null
  const doc=legacy?importCase(legacy):input?.schema===deliverySchema?input:null
  if(doc)input=renderDelivery(doc)
  const channelErrors=[],channelNotes=[],upstreamErrors=[],upstreamNotes=[]
  let continuity,nativeTimeline
  const failures=[],warnings=[]
  const evidence={}
  if(doc && accept && doc.units.some(u=>Object.hasOwn(u,"nativeRef")))evidence.nativeRef=checkNativeRef(doc,failures)
  if(input?.schema && !doc && Array.isArray(input.units))
    failures.push('未支持的单元格式 '+String(input.schema).slice(0,80)+'，请导出 film-delivery/v1 或可回读 Markdown，不能只更改 schema 名称')
  let count=0,coverage,readback,parsed,native,lengths
  if(typeof input==='string'){
    parsed=unitHeader.test(input)?readSections(input):null
    const clips=parsed?.units.length?parsed.units:parsePack(input)
    if(!parsed?.units.length && /^## 一、素材资产提示词\s*$/mu.test(input) && /^### 镜头\s*(?:[SU]|CLIP_)?\d+/mu.test(input))native=clips
    if(parsed?.units.length)coverage={
      units:clips.length,pickups:parsed.pickups.length,
      overlays:clips.reduce((n,c)=>n+c.post_masks.length,0),
      inserts:clips.reduce((n,c)=>n+c.insertsBefore.length+(c.insertsAfter?.length||0),0),
    }
    if(coverage && clips.some(c=>c.postOnly)){
      coverage.postOnly=clips.filter(c=>c.postOnly).length
      coverage.generated=clips.length-coverage.postOnly
      coverage.inserts+=coverage.postOnly
      coverage.overlays-=clips.filter(c=>c.postOnly).reduce((n,c)=>n+c.post_masks.length,0)
    }
    if(coverage){
      const voiceOver=parsed.script.filter(t=>t.voiceOver).length
      readback={phases:clips.reduce((n,u)=>n+u.phases.length,0),bindings:clips.reduce((n,u)=>n+u.bindings.length,0),
        dialogue:parsed.script.length-voiceOver,voiceOver,speech:parsed.script.length,locked:parsed.script.filter(t=>t.locked).length,
        phaseSpeech:clips.reduce((n,u)=>n+u.speechWindows.filter(w=>w.source==='phase').length,0),
        timedSpeech:clips.reduce((n,u)=>n+u.speechWindows.length,0)}
    }
    count=clips.length
    if(accept){
      evidence.scope=reading?'reading':'production'
      evidence.task=task?'provided':'internal_only'
      if(task)checkTask(task,clips,readProject(input).fields,upstreamErrors)
      const generated=clips.filter(c=>!c.postOnly)
      if(reading||task?.events){
        const proof=reading?auditStages(readProject(input),clips,task,source):auditEvents({clips,events:task.events})
        evidence.proof=proof
        for(const i of proof.issues)(i.severity==='blocker'?upstreamErrors:upstreamNotes).push(
          (i.unit?i.unit+' ':'')+'岗位 '+i.role+' '+i.message)
      }
      if(reading){
        reviewPatterns(generated,warnings)
        evidence.uploadPlan=generated.map(c=>({id:c.id,slots:uploadOrder(c)}))
      }
      evidence.materials=generated.some(c=>c.modality&&c.modality!=='t2v')?'unverified':'not_applicable'
    }
    if(reading || isReading(input))checkReading(input,clips,upstreamErrors,upstreamNotes)
    if(promptLimits)lengths=readPromptLimits(clips,channelErrors,channelNotes,accept)
    if(parsed?.units.length){
      continuity=parsed.continuity
      if(accept){
        const generated=clips.filter(c=>!c.postOnly)
        const tracked=generated.filter(c=>c.editRecord.states?.length).length
        if(generated.length>1 && tracked<generated.length)
          warnings.push('跨镜结构化状态台账覆盖 '+tracked+'/'+generated.length+' 单元，未覆盖部分须按原文复核')
        checkInventory(parsed,warnings)
      }
    }
    if(!coverage && (accept || native || clips.some(c=>c.editSec!=null || c.editErrors?.length || c.editRecord?.takes || c.speechWindow!==undefined || c.dialogue))){
      for(const clip of clips)readNativeSound(clip,failures,warnings)
      if(accept)evidence.board=auditNativeTable(input,clips,failures,warnings)
      nativeTimeline=checkNativeEdits(clips,failures,warnings)
      const units=clips.map(c=>({...c,header:c.header||c.id,metadata:c.metadata||'',prompt:c.copy_prompt||c.prompt,
        phases:actionWindows(c.copy_prompt||c.prompt||'')}))
      continuity=checkContinuity({units,visible:splitUnits(input.split(/\r?\n/u)).visible})
      for(const o of continuity.observations)(o.severity==='blocker'?failures:warnings).push(o.unit+' '+o.message)
      if(accept && (native || /^###\s+镜头/mu.test(input))){
        coverage={units:units.length,pickups:0,overlays:suppliedMasks(input).length,inserts:0}
        const voices=units.flatMap(c=>c.speechWindows??(c.dialogue || c.audio?.dialogue?[{voiceOver:c.mode==='voice_over',timed:!!c.speechWindow}]:[]))
        const voiceOver=voices.filter(c=>c.voiceOver).length
        readback={phases:units.reduce((n,u)=>n+u.phases.length,0),bindings:units.reduce((n,u)=>n+u.bindings.length,0),
          dialogue:voices.length-voiceOver,voiceOver,speech:voices.length,locked:null,timedSpeech:voices.filter(c=>c.timed || c.source).length}
        if(units.length>1 && continuity.unitsWithStates<units.length)
          warnings.push('跨镜结构化状态台账覆盖 '+continuity.unitsWithStates+'/'+units.length+' 单元，未覆盖部分须按原文复核')
      }
    }
    if(legacy){
      checkCase(legacy,clips,failures)
      evidence.importedSchema=legacy.schema
      warnings.push('仅从单元 JSON 回读投喂与整段时码，未提供的全案章节、素材取用和摄影参数须另行核实')
    }
    if(accept||source!=null||peer!=null){
      const turns=executableTurns(clips)
      if(readback){
        readback.promptTurns=turns.length
        readback.promptOffscreen=turns.filter(t=>t.voiceOver).length
      }
      if(source!=null)evidence.source=compareSpeech(source,turns,'对照剧本',failures,warnings)
      if(peer!=null){
        const other=peer?.schema===deliverySchema?renderDelivery(peer):
          peer?.schema==='dsh-full-case/1.0'?renderDelivery(importCase(peer)):peer
        if(typeof other!=='string')failures.push('渠道对照须使用交付 Markdown 或 film-delivery/v1')
        else{
          const reference=parsePack(other)
          const peerFailures=[],peerNotes=[]
          auditNativeTable(other,reference,peerFailures,peerNotes)
          if(peerFailures.length)warnings.push('对照渠道自身有 '+peerFailures.length+' 条分镜表冲突，请分别验收两个文件')
          evidence.peer=compareSpeech(executableTurns(reference),turns,'对照渠道',failures,warnings)
        }
      }
    }
    checkClipEvidence(clips,parsed?.timeline??nativeTimeline,input,failures,warnings,{accept})
    failures.push(...maskReadback(input,clips))
    for(const item of unitFindings(input,parsed)) (item.severity==='blocker'?failures:warnings).push((item.location && !item.claim.startsWith(item.location)?item.location+' ':'')+item.claim)
    for(const [index,c] of clips.entries()){
      if(!c.prompt || c.draft)failures.push(c.id+' 无有效投喂正文或仍是待修复草稿')
      if(!c.unit && c.unitIssues?.some(i=>i.code==='copy_binding') && !failures.some(s=>s.startsWith(c.id+' ') || s.startsWith((index+1)+' 缺少固定挂图')))failures.push(c.id+' 绑定未通过')
    }
    if(clips.some(c=>c.unit)){
      for(const i of maskSchedule(clips).issues)(i.severity==='blocker'?failures:warnings).push(i.message)
    }
  }else{
    if(source!=null||peer!=null)failures.push('对照检查需要交付 Markdown 或 film-delivery/v1')
    if(promptLimits)channelErrors.push('渠道长度回读需要带厂商、模态和投喂原文的 Markdown 文件')
    const pack=structuredClone(input?.prompt_pack??input)
    if(Array.isArray(pack?.video_prompt_groups)){
      const segments=pack.video_prompt_groups.flatMap(g=>g.segments)
      count=segments.length
      for(const seg of segments)if(!seg?.copy_prompt || !Array.isArray(seg.copy_bindings) || !seg.format_check?.ok)failures.push(seg?.shot_id+' 缺少已复核的投喂正文或绑定表')
      if(accept || segments.some(s=>s?.edit_sec!=null || s?.source_takes!=null || s?.speech_window!==undefined))
        nativeTimeline=checkNativeEdits(segments,failures,warnings)
      if(segments.some(s=>s?.states!=null)){
        const units=segments.map(c=>({id:c.shot_id,header:c.shot_id,metadata:'',prompt:c.copy_prompt||c.compiled_prompt||'',
          phases:actionWindows(c.copy_prompt||c.compiled_prompt||''),editRecord:{states:Array.isArray(c.states)?c.states:[]}}))
        for(const c of segments)if(c.states!=null && !Array.isArray(c.states))failures.push(c.shot_id+' 剪辑依据 states 须为数组')
        continuity=checkContinuity({units,visible:[]})
        for(const o of continuity.observations)(o.severity==='blocker'?failures:warnings).push(o.unit+' '+o.message)
      }
      checkClipEvidence(segments,nativeTimeline,pack,failures,warnings,{accept})
      prepareCopies(pack)
      if(!pack.format_check?.ok)failures.push(...(pack.format_check?.errors?.length?pack.format_check.errors:['未通过交付校验']))
      failures.push(...maskReadback(pack.mask_schedule,segments))
      for(const m of pack.mask_schedule||[]){
        if(m.estimated)warnings.push(m.shot_id+' 整镜估算待定位')
      }
    }
  }
  const specChecks=checkProductionSpec(input,parsed,warnings,full||all,native)
  const handoff=(full||all) && checkHandoff(input,parsed,all,upstreamErrors,upstreamNotes,specChecks)
  if(!count)failures.push('没有可复核镜头')
  const checks=accept?{
    production:summary(failures,warnings),handoff:summary(upstreamErrors,upstreamNotes),channel:summary(channelErrors,channelNotes)
  }:undefined
  if(accept){
    evidence.groups={failures:groupMessages(failures.concat(upstreamErrors,channelErrors)),warnings:groupMessages(warnings.concat(upstreamNotes,channelNotes))}
    evidence.layers={text:summary([...failures,...upstreamErrors],[...warnings,...upstreamNotes]).status,
      compilation:'unverified',channel:checks.channel.status,materials:evidence.materials||'unverified',
      request:'unverified',provider:'not_run',review:'unverified'}
  }
  failures.push(...upstreamErrors,...channelErrors)
  warnings.push(...upstreamNotes,...channelNotes)
  const {status}=summary(failures,warnings)
  if(accept){
    const groups=new Map()
    for(const raw of new Set(warnings)){
      const message=raw.replace(/^(?:U|S)\d+(?:-\d+)?\s+/u,'').replace(/（S\d+）$/u,'')
      const kind=['正文有摄影与光影描述','基础摄影','摄影光影','状态继承','灯态编号没有登记','缺少可核验的渠道','未声明模态','无逐句净发声窗','摄影与光影仅见','可见福字','合计建议时长','未找到发声时窗','按分镜表原时长','缺素材内入出点'].find(s=>message.includes(s))||message
      const row=groups.get(kind)||{kind,count:0,example:raw}
      row.count++
      groups.set(kind,row)
    }
    evidence.warningGroups=[...groups.values()].filter(g=>g.count>1).sort((a,b)=>b.count-a.count)
  }
  return {...(accept||source!=null||peer!=null?{evidence}:{}),...(accept?{checks,continuity,timeline:parsed?.timeline??nativeTimeline}:{}),ok:!failures.length,status,ready:status==='passed',count,...(lengths?{promptLimits:lengths}:{}),...(handoff?{handoff}:{}),...(specChecks?{specChecks}:{}),...(coverage?{coverage}:{}),...(readback?{readback}:{}),failures:[...new Set(failures)],warnings:[...new Set(warnings)]}
}
