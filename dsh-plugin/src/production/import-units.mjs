// Select real production sections, never examples in code fences. A storyboard
// group can have the same U number as the later, executable prompt.
import {clockSeconds} from './import-schedule.mjs'

const clean=s=>s.replace(/[\\*\x60]/gu,'').trim()
const heading=/^#{3,5}\s+(?:单元\s*)?(U\d+)\b(.*)$/iu
const replacement=/^#{3,5}\s+(?:应急单镜|补拍镜头|补拍单镜|补拍)\s*.*?\b(S\d+)\b(.*)$/iu
export const unitHeader=/^#{3,5}[ \t]+(?:单元[ \t]*)?[\\*\x60]*U\d+\b/imu
const range=/(\d+:\d{2}(?:\.\d+)?)\s*[-–—~至]\s*(\d+:\d{2}(?:\.\d+)?)/u
const duration=/(?:^|[\s[【（(])(\d+(?:\.\d+)?)\s*(?:s\b|秒)/iu
export function splitUnits(lines){
  const rows=[],visible=[],units=[],pickups=[]
  let section=null,fence=false,payload=null
  for(const [i,line] of lines.entries()){
    const delim=/^ {0,3}\x60{3}/u.test(line)
    visible.push(fence||delim?'':line)
    if(delim){
      if(fence && payload){
        section.prompt=payload.join('\n').trim()
        section=null
      }
      payload=!fence && section && /^ {0,3}\x60{3}(?:text|txt)?\s*$/iu.test(line)?[]:null
      fence=!fence
      continue
    }
    if(fence){payload?.push(line);continue}
    if(!/^#{1,6}\s/u.test(line)){
      if(section)section.metadata+=line+'\n'
      continue
    }
    section=null
    const title=clean(line)
    const pickup=title.match(replacement)
    const m=pickup||title.match(heading)
    if(!m)continue
    section={id:m[1].toUpperCase(),unit:true,imported:true,header:line,headerLine:i+1,
      prompt:'',metadata:'',dialogueIds:[],eventIds:[]}
    if(pickup)section.pickup=true
    rows.push(section)
  }
  const groups=new Map()
  for(const u of rows){
    const title=clean(u.header)
    if(!u.pickup && !u.prompt && /^(?:\s*-\s*[\x60*]*S\d+[｜|]|\s*\|\s*[\x60*]*S\d+[\x60*]*\s*\|)/imu.test(u.metadata)){
      if(!groups.has(u.id))groups.set(u.id,[])
      groups.get(u.id).push(u)
      continue
    }
    if(u.pickup)pickups.push(u)
    else units.push(u)
  }
  const missingGroups=[]
  for(const [id,rows] of groups)if(!units.some(u=>u.id===id))missingGroups.push(...rows)
  const defaults=visible.slice(0,(rows[0]?.headerLine??1)-1).flatMap(line=>{
    const m=clean(line).match(/^(?:制作草稿|全片档案|视频厂商档案|厂商档案)[：: ·]*[^@\n]*?([\w.-]+@[\w.-]+)(?:\s*[·｜|]\s*(?:模态[：:]\s*)?([a-z0-9_]+)\b)?/iu)
    return m?[m]:[]
  })
  let cursor=0,editCursor=0
  for(const u of [...units,...pickups]){
    const title=clean(u.header)
    const meta=clean(u.metadata).split('\n').map(s=>s.match(/^\s*[-*]?\s*时长\s*[：:]\s*(.+)/u)?.[1]).find(Boolean)||''
    const group=groups.get(u.id)?.[0]
    const reel=part=>part.split(/成片(?:取用|入出点?|时码)?\s*[:：]?\s*\d+:/u)[0].match(range)
    const window=reel(title) || reel(meta) || (!u.pickup && group?.header.match(range))
    const declared=title.split(/成片取用/u)[0].match(duration) || meta.match(duration)
    const spec=title+'\n'+clean(u.metadata)
    const errors=u.headerErrors=[]
    const pick=(pattern,label)=>{
      const values=[...new Set([...spec.matchAll(pattern)].map(m=>m[1]))]
      if(values.length>1)errors.push(label+'声明冲突')
      return values[0]
    }
    const profile=pick(/(?:^|[\s[｜|])(?:vendor|厂商(?:档案)?|渠道)\s*[:：=]\s*([\w.-]+@[\w.-]+)/gimu,'渠道')
    const mode=pick(/(?:^|[\s[｜|])(?:modality|模态)\s*[:：=]\s*([\w.-]+)/gimu,'模态')
    const global=defaults.length===1?defaults[0]:null
    u.postOnly=/\[vendor=post-edit\]/u.test(title) && mode==='title_card' && !profile
    u.vendor=u.postOnly?'post-edit':profile||global?.[1]
    u.declaredMode=mode||(!profile || profile===global?.[1]?global?.[2]:undefined)
    u.vendorSource=profile?'unit':global?'document':null
    const program=spec.match(/(?:^|[\s[（(｜|])成片(?:取用|入出点?|时码)?\s*[:：]?\s*(\d+:\d{2}(?:\.\d+)?)\s*[-–—~至]\s*(\d+:\d{2}(?:\.\d+)?)(?:\s*[｜|]\s*(\d+(?:\.\d+)?)\s*秒)?/mu)
    if(!program && /成片(?:取用|入出点?|时码)\s*[:：\d]/u.test(spec))errors.push('成片取用时码不可读')
    if((spec.match(/成片(?:取用|入出点?|时码)?\s*[:：]?\s*\d+:/gu)||[]).length>1)errors.push('重复声明成片时码')
    u.reelStartSec=u.pickup?0:window?clockSeconds(window[1]):cursor
    u.durationSec=declared?Number(declared[1]):window?clockSeconds(window[2])-u.reelStartSec:program?clockSeconds(program[2])-clockSeconds(program[1]):0
    u.reelEndSec=window?clockSeconds(window[2]):u.reelStartSec+u.durationSec
    u.startSec=program?clockSeconds(program[1]):window?u.reelStartSec:editCursor
    u.endSec=program?clockSeconds(program[2]):window?u.reelEndSec:u.startSec+u.durationSec
    if(program){
      if(window && !/成片(?:取用|入出|时码)/u.test(program[0]) &&
        (clockSeconds(program[1])!==u.reelStartSec || clockSeconds(program[2])!==u.reelEndSec))
        errors.push('标题与元数据成片时间不一致，素材卷另用成片取用标注')
      u.explicitEdit=true
      u.editSec=Number((u.endSec-u.startSec).toFixed(3))
      if(program[3] && Math.abs(Number(program[3])-u.editSec)>.0005)errors.push('成片取用秒数和时码不符')
    }
    if(window && !(u.reelEndSec>u.reelStartSec))errors.push('标题时间窗无效')
    if(!u.pickup){cursor=u.reelEndSec;editCursor=u.endSec}
    if(group && !u.pickup)u.board=group.metadata
  }
  return {units,pickups,visible,missingGroups}
}

// Both clock pairs and seconds are local to the prompt. Parse time-like
// brackets before validating numbers so malformed ranges cannot disappear.
export function timeValue(value){
  const t=value.replace(/\s*(?:秒|s)$/iu,'')
  return /^\d+(?:\.\d{1,3})?$/u.test(t)?Number(t):clockSeconds(t)
}
export function phaseWindows(prompt){
  const audio=/^[ \t]*(?:声音设计|音效设计|音轨|Sound|Audio)[：:]/imu.exec(prompt)
  const visual=prompt.slice(0,audio?.index)
  const markers=[...visual.matchAll(/\[\s*(\d[\d.:]*(?:[ \t]*(?:s|秒))?)\s*[-–—~至]\s*([\d.:]*(?:[ \t]*(?:s|秒))?)\s*\]/giu)]
  const phases=[]
  for(const [i,m] of markers.entries()){
    const offset=m.index+m[0].length
    const fragment=visual.slice(offset,markers[i+1]?.index)
    phases.push({from:m[1],to:m[2],start:timeValue(m[1]),end:timeValue(m[2]),body:fragment.trim(),
      offset,limit:offset+fragment.length})
  }
  return phases
}
