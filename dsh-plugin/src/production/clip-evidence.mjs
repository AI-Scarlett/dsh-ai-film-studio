// Evidence common to imported units, native clipboard Markdown and compiled
// segments. Source-time motion and edit-local voice windows use distinct clocks.
import {phaseWindows} from './import-units.mjs'
import {quantityConflicts} from '../prop-counts.mjs'

import {invalidRegion} from './import-schedule.mjs'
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
    const region=String(j.region??'')
    if(!c.unit && invalidRegion(region))fail((j.target||'后期任务')+' 遮罩矩形越界、倒置或尺寸无效')
    else if(accept && !/\[[\s\d.,]+\]|全幅|全屏|全画幅|全画面|x\s*[:=：]\s*\d+(?:\.\d+)?%/iu.test(region))
      warn((j.target||'后期任务')+' 缺归一化区域，须定位跟踪')
  }
  if(!accept)return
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
      if(c.speechWindows?.length>2)warn('单元包含 '+c.speechWindows.length+' 段发声，核对分句、口型和拆镜')
      const scene=c.metadata?.match(/场景[：:]\s*[\x60*]*(SC(?:ENE)?_\d+)/u)?.[1]?.replace('SC_','SCENE_')
      const bound=[...text.split('\n')[0].matchAll(/@SC(?:ENE)?_(\d+)/gu)].map(m=>'SCENE_'+m[1])
      if(scene && bound.length && !bound.includes(scene))warn('标称场景 '+scene+' 与绑定场景 '+bound.join('、')+' 不符')
    }
  }
  for(const id of cuts.keys())if(!clips.some(c=>(c.id??c.shot_id)===id))failures.push(id+' 剪辑附录无对应成片镜头')
}
