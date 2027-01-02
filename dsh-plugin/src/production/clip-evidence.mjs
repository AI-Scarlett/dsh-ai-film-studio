import {checkActionText} from './action-consistency.mjs'
// Evidence common to imported units, native clipboard Markdown and compiled
// segments. Source-time motion and edit-local voice windows use distinct clocks.
import {phaseWindows} from './import-units.mjs'
import {quantityConflicts} from '../prop-counts.mjs'

import {invalidRegion,normalizedBox} from './import-schedule.mjs'
import {withoutSpeech} from './speech-quotes.mjs'

const list=a=>Array.isArray(a)?a:[]
export function actionWindows(prompt){
  const bracketed=phaseWindows(prompt)
  if(bracketed.length)return bracketed
  // Native Chinese prompts place markers inline without square brackets.
  const markers=[...prompt.matchAll(/(?:^|[。！？；\s])(\d+(?:\.\d+)?)(?:s|秒)?\s*[-–—~至]\s*(\d+(?:\.\d+)?)(?:s|秒)[ \t]+/giu)]
  return markers.map((m,i)=>({start:+m[1],end:+m[2],body:prompt.slice(m.index+m[0].length,markers[i+1]?.index).trim()}))
}

export function lostActions(phases,takes){
  if(!takes?.length)return []
  return phases.filter(p=>!/^(?:仅)?(?:留白|剪辑余量|无动作余量|前摇余量|尾帧保持|保持落幅|静止余量|handles?\b)/iu.test(p.body) &&
    !takes.some(([a,b])=>Math.min(b,p.end)-Math.max(a,p.start)>.0005))
}

export function suppliedMasks(input){
  if(typeof input!=='string')return list(input?.mask_schedule)
  const section=input.split(/^### 后期遮罩秒数表\s*$/mu)[1]?.split(/^#/mu)[0]||''
  return section.split('\n').filter(s=>s.startsWith('|')).slice(2).map(s=>{
    const [,shot_id,target,,,region,text]=s.split('|').map(v=>v.trim())
    return {shot_id,target,region,text}
  })
}
function checkMasks(c,text,rows,warn,fail,accept){
  const jobs=rows.filter(r=>r?.shot_id===(c.id??c.shot_id))
  if(c.unit)jobs.push(...c.post_masks.filter(r=>r.region))
  const details=jobs.map(j=>[j.target,j.asset_id,j.action,j.text,j.region].join(' '))
  const requested=c.editRecord?.requiredMasks??c.required_masks
  if(requested!==undefined){
    if(!Array.isArray(requested) || !requested.every(x=>typeof x==='string' && x.trim()))fail('requiredMasks 须为非空目标名数组')
    else {
      const available=[...jobs]
      for(const key of requested){
        const index=available.findIndex(j=>[j.target,j.asset_id,j.id,[j.asset_id,j.target].filter(Boolean).join(' ')].includes(key))
        if(index===-1)fail('缺少指定后期目标 '+key)
        else available.splice(index,1)
      }
    }
  }
  for(const j of jobs){
    const region=normalizedBox(j.region??'')
    if(!c.unit && invalidRegion(region))fail((j.target||'后期任务')+' 遮罩矩形越界、倒置或尺寸无效')
    else if(accept && !/\[[\s\d.,]+\]|全幅|全屏|全画幅|全画面|x\s*[:=：]\s*\d+(?:\.\d+)?%/iu.test(region))
      warn((j.target||'后期任务')+' 缺归一化区域，须定位跟踪')
  }
  if(!accept)return
  // Co-visible physical surfaces need separate tracking coordinates. Successive
  // captions at the same location are intentionally allowed.
  const regions=new Map(),copies=new Map()
  for(const j of jobs){
    if(!Number.isFinite(j.start_sec)||!Number.isFinite(j.end_sec))continue
    const match=(j.action||'').match(/(纸条|纸张|红纸|卡片|标签|标牌|信封|票据|贴纸|结心)\s*([0-9一二三四五六七八九十]+)/u)
    const box=normalizedBox(j.region).match(/\[[\s\d.,]+\]/u)?.[0]
    if(!box)continue
    let coords
    try{coords=JSON.parse(box)}catch{continue}
    if(coords.length!==4)continue
    const name=match?match[1]+match[2]:''
    const previous=regions.get(coords.join())
    if(previous && previous.start_sec<j.end_sec-.0005 && j.start_sec<previous.end_sec-.0005){
      const message=previous.target+' 和 '+j.target+' 同时使用相同遮罩框，核对独立载体'
      if(name && previous.name && name!==previous.name)fail(message)
      else warn(message)
    }
    if(!previous || j.end_sec>previous.end_sec)regions.set(coords.join(),{...j,name})
    if(match && /同文|字形完全一致|文字完全相同|同一段(?:文字|题字)|同一份文案/u.test(text)){
      const value=String(j.text||'').replace(/\s/gu,'')
      const prior=copies.get(match[1])
      if(prior && prior.value!==value)fail(prior.target+' 和 '+j.target+' 标明同文的载体贴字不一致')
      else copies.set(match[1],{value,target:j.target})
    }
  }
  // Semantic clues are review leads. Never infer exact artwork or timecodes.
  const paper=/手写字|毛笔字|纸(?:面|上|条).{0,16}(?:字迹|文字|字形)|字形.{0,12}纸条/u
  const paperTargets=details.filter(t=>/纸条|纸面|红纸|信纸|手写|毛笔|墨迹|贴字/u.test(t))
  if(paper.test(text) && !paperTargets.length)
    warn('纸面文字缺少对应后期目标，核对载体与逐张贴字')
  if(/福字/u.test(text) && !details.some(t=>/福/u.test(t)))warn('可见福字缺少对应贴图或遮罩，请区分各载体')
  if(/(?:后期叠字|跟踪替字|逐帧贴字|核准贴图|两行完整手写字)/u.test(text) && !jobs.length)
    warn('正文指定后期文字，本镜缺少遮罩台账')
  const count=text.match(/(\d{1,3}|[二两三四五六七八九十])张[^。；\n]{0,12}纸条/u)?.[1]
  const sheets=Number(count)||'零一二三四五六七八九十'.indexOf(count?.replace('两','二'))
  if(sheets>1 && /字形|贴字|逐张|并排|一字排开/u.test(text) && paperTargets.length<sheets)
    warn('纸条 '+sheets+' 张，识别到 '+paperTargets.length+' 个后期任务，请核对逐张定位')
}

export function checkClipEvidence(clips,timeline,input,failures,warnings,{accept=false}={}){
  const masks=suppliedMasks(input)
  const entries=new Map(timeline?.units.map(u=>[u.id,u]))
  const cuts=new Map()
  if(typeof input==='string'){
    const appendix=input.split(/^#{2,4} (?:七、)?剪辑说明\s*$/mu)[1]?.split(/^#/mu)[0]||''
    for(const m of appendix.matchAll(/^- (\S+) ｜ ([\d.]+)–([\d.]+) 秒 ｜ (.*)$/gmu)){
      if(/提案.{0,40}未批准|未批准.{0,40}提案/u.test(m[4]))continue
      const entries=cuts.get(m[1])||[]
      entries.push([+m[2],+m[3]])
      cuts.set(m[1],entries)
    }
  }
  if(accept && timeline){
    // Only explicit targets in project metadata count. Keep insertions
    // separate from generated footage, never infer cuts to hit the target.
    const targets=typeof input==='string'
      ? [...input.split(/^##\s/mu)[0].matchAll(/^(?:[-*>]\s*)?(?:体量[：:][^\n]*?)?(?:剪辑目标|目标成片时长|成片目标|目标时长)[：:\s约]*([\d.]+)\s*(?:秒|s\b)/gimu)].map(m=>Number(m[1]))
      : [input?.header?.targetSec??input?.targetSec]
    const values=[...new Set(targets.filter(t=>Number.isFinite(t) && t>0))]
    const end=timeline.programEndSec
    if(values.length>1)warnings.push('目标时长有多个不同值，请统一剪辑目标')
    if(values.length===1 && Number.isFinite(end)){
      timeline.targetSec=values[0]
      timeline.deltaSec=Number((end-values[0]).toFixed(3))
      if(timeline.deltaSec)warnings.push('剪辑目标 '+timeline.targetSec+' 秒，已排 '+end+' 秒，需'+(timeline.deltaSec>0?'缩短 ':'补足 ')+Math.abs(timeline.deltaSec)+' 秒，请核对逐镜取用和发声窗')
    }
    const whole=timeline.units.flatMap(u=>u.voices||[]).filter(v=>v.basis==='whole').length
    if(whole)timeline.estimatedSpeech=whole
  }
  if(accept && typeof input==='string'){
    const ids=new Set(clips.map(c=>c.id))
    let music=false
    for(const line of input.split(/\r?\n/u)){
      if(/^#{1,6} /u.test(line))music=/配乐|音乐曲线/u.test(line)
      if(music && line.startsWith('|'))for(const [key] of line.matchAll(/\bU\d+[a-z]?\b/giu))
        if(!ids.has(key))warnings.push(key+' 配乐表引用未登记单元，请核对拆镜或重排后的编号')
    }
  }
  for(const c of clips){
    const id=c.id??c.shot_id
    const entry=entries.get(id)
    const text=c.copy_prompt||c.prompt||c.compiled_prompt||''
    const origin=c.origin && /^S\d+$/u.test(c.origin)?'（'+c.origin+'）':''
    const warn=s=>warnings.push(id+' '+s+origin)
    const fail=s=>failures.push(id+' '+s)
    const times=cuts.get(id)
    const program=entry?.program??[c.startSec,c.endSec]
    if(times?.some(pair=>pair.some((t,i)=>!Number.isFinite(t)||Math.abs(t-program[i])>.0005)))
      fail('剪辑附录与成片入出点不符，须按剪入时长重算')
    const phases=c.phases??actionWindows(text)
    const takes=(c.segments??entry?.takes??[]).map(s=>s.source)
    for(const p of lostActions(phases,takes))warn('动作段 '+p.start+'–'+p.end+'s 与素材取用无交集，请核对动作落点')
    const visual=withoutSpeech(text.split(/(?:声音设计|音效设计|overall_soundscape)[：:]/iu)[0])
    for(const msg of quantityConflicts(visual))fail(msg)
    checkActionText(visual,fail,warn)
    if(accept && entry?.voices?.some(v=>v.basis==='whole'))warn('无逐句净发声窗，仅按整镜估算，剪辑前需标明入出点')
    for(const [type] of visual.matchAll(/(?:顶灯|吊灯|壁灯)(?=[^。；\n]{0,9}(?:亮起|铺满暖光|亮了))/gu)){
      if(new RegExp('(?:阴影(?:与辅光)?|光源|主光|光质)[：:][^。；\\n]{0,32}'+type+'未开','u').test(visual))
        warn(type+'亮灯动作与摄影灯态冲突，请核实开关事件')
    }
    if(/(?:齐声|同时开口)/u.test(visual) && /[\p{L}]{1,12}，嘴唇清晰张合/u.test(text))
      warn('群声与单人口型同时出现，请核对合声、声线与画内对象')
    if(/(?:片名|标题).{0,16}(?:居中|入画|字面)/u.test(visual) && /无画面文字/u.test(visual))
      warn('片名入画与禁字冲突，须注明后期合成或核准首帧')
    checkMasks(c,visual,masks,warn,fail,accept)
    if(accept){
      if(/【[^】\n]{0,18}(?:硬伤已修|已软化|修复S\d+|改稿备注|待修改)[^】\n]*】/u.test(visual))
        warn('投喂正文夹带修订批注，请移入制作备注')
      if(/(?:光圈\s*f\s*\/|机位高度|机高\s*[\d约])/iu.test(c.metadata||'') &&
        !/(?:f\s*\/\s*\d|光圈|机位高度|机高|景深|反差|光质|阴影)/iu.test(visual))
        warn('摄影与光影仅见制作备注，复制正文缺少镜头参数，请按镜补入')
      for(const p of phases){
        if(/^(?:标题卡|片名卡)[｜|，。：:\s]/u.test(p.body) && p.end-p.start<3)
          warn('片名卡仅 '+Number((p.end-p.start).toFixed(3))+' 秒，建议独立排版并预留至少 3 秒')
      }
      if(c.speechWindows?.length>2)warn('单元包含 '+c.speechWindows.length+' 段发声，核对分句、口型和拆镜')
      const scene=c.metadata?.match(/场景[：:]\s*[\x60*]*(SC(?:ENE)?_\d+)/u)?.[1]?.replace('SC_','SCENE_')
      const bound=[...text.split('\n')[0].matchAll(/@SC(?:ENE)?_(\d+)/gu)].map(m=>'SCENE_'+m[1])
      if(scene && bound.length && !bound.includes(scene))warn('标称场景 '+scene+' 与绑定场景 '+bound.join('、')+' 不符')
    }
  }
  for(const id of cuts.keys())if(!clips.some(c=>(c.id??c.shot_id)===id))failures.push(id+' 剪辑附录无对应成片镜头')
}
