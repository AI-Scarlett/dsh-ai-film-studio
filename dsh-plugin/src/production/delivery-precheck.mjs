import {checkHandoff} from './handoff-check.mjs'
import {unitHeader} from './import-units.mjs'
import {prepareCopies} from '../exporters/copy-prompt.mjs'
import {readSections,unitFindings} from './unit-audit.mjs'
import {parsePack} from './audit.mjs'
import {maskSchedule,maskReadback} from './mask-schedule.mjs'
import {checkProductionSpec} from './delivery-spec.mjs'

import {vendorCapabilities} from '../storyboard/vendor-capabilities.mjs'
import {checkPromptLimit} from '../storyboard/prompt-dialect.mjs'

// Recount both rendered forms. Never accept supplied counts, infer a channel
// from a brand, or treat a local text pass as vendor acceptance.
function readPromptLimits(clips,failures,warnings){
  const profiles=vendorCapabilities()
  const groups=new Map()
  for(const c of clips){
    const profile=profiles.find(p=>p.id===c.vendor || p.aliases?.includes(c.vendor))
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
    group.shots.push({id:c.id,native:raw.value,copy:copy?.value??null})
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

export function precheckDelivery(input,{full=false,all=false,promptLimits=false}={}){
  const failures=[],warnings=[]
  let count=0,coverage,readback,parsed,native,lengths
  if(typeof input==='string'){
    parsed=unitHeader.test(input)?readSections(input):null
    const clips=parsed?.units.length?parsed.units:parsePack(input)
    if(!parsed?.units.length && /^## 一、素材资产提示词\s*$/mu.test(input) && /^### 镜头\s*\d+/mu.test(input))native=clips
    if(parsed?.units.length)coverage={
      units:clips.length,pickups:parsed.pickups.length,
      overlays:clips.reduce((n,c)=>n+c.post_masks.length,0),
      inserts:clips.reduce((n,c)=>n+c.insertsBefore.length+(c.insertsAfter?.length||0),0),
    }
    if(coverage){
      const voiceOver=parsed.script.filter(t=>t.voiceOver).length
      readback={phases:clips.reduce((n,u)=>n+u.phases.length,0),bindings:clips.reduce((n,u)=>n+u.bindings.length,0),
        dialogue:parsed.script.length-voiceOver,voiceOver,speech:parsed.script.length,locked:parsed.script.filter(t=>t.locked).length,
        phaseSpeech:clips.reduce((n,u)=>n+u.speechWindows.filter(w=>w.source==='phase').length,0),
        timedSpeech:clips.reduce((n,u)=>n+u.speechWindows.length,0)}
    }
    count=clips.length
    if(promptLimits)lengths=readPromptLimits(clips,failures,warnings)
    failures.push(...maskReadback(input,clips))
    for(const item of unitFindings(input,parsed)) (item.severity==='blocker'?failures:warnings).push((item.location && !item.claim.startsWith(item.location)?item.location+' ':'')+item.claim)
    for(const c of clips){
      if(!c.prompt || c.draft)failures.push(c.id+' 无有效投喂正文或仍是待修复草稿')
      if(!c.unit && c.unitIssues?.some(i=>i.code==='copy_binding') && !failures.some(s=>s.startsWith(c.id+' ')))failures.push(c.id+' 绑定未通过')
    }
    if(clips.some(c=>c.unit)){
      for(const i of maskSchedule(clips).issues)(i.severity==='blocker'?failures:warnings).push(i.message)
    }
  }else{
    if(promptLimits)failures.push('渠道长度回读需要带厂商、模态和投喂原文的 Markdown 文件')
    const pack=structuredClone(input?.prompt_pack??input)
    if(Array.isArray(pack?.video_prompt_groups)){
      const segments=pack.video_prompt_groups.flatMap(g=>g.segments)
      count=segments.length
      for(const seg of segments)if(!seg?.copy_prompt || !Array.isArray(seg.copy_bindings) || !seg.format_check?.ok)failures.push(seg?.shot_id+' 缺少已复核的投喂正文或绑定表')
      prepareCopies(pack)
      if(!pack.format_check?.ok)failures.push(...(pack.format_check?.errors?.length?pack.format_check.errors:['未通过交付校验']))
      failures.push(...maskReadback(pack.mask_schedule,segments))
      for(const m of pack.mask_schedule||[]){
        if(m.estimated)warnings.push(m.shot_id+' 整镜估算待定位')
      }
    }
  }
  const handoff=(full||all) && checkHandoff(input,parsed,all,failures,warnings)
  const specChecks=checkProductionSpec(input,parsed,warnings,full||all,native)
  if(!count)failures.push('没有可复核镜头')
  const status=failures.length?'blocked':warnings.length?'review_required':'passed'
  return {ok:!failures.length,status,ready:status==='passed',count,...(lengths?{promptLimits:lengths}:{}),...(handoff?{handoff}:{}),...(specChecks?{specChecks}:{}),...(coverage?{coverage,readback}:{}),failures:[...new Set(failures)],warnings:[...new Set(warnings)]}
}
