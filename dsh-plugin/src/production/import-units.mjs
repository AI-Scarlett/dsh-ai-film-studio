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
  let cursor=0
  for(const u of [...units,...pickups]){
    const title=clean(u.header)
    const meta=clean(u.metadata).split('\n').map(s=>s.match(/^\s*[-*]?\s*时长\s*[：:]\s*(.+)/u)?.[1]).find(Boolean)||''
    const group=groups.get(u.id)?.[0]
    const window=title.match(range) || meta.match(range) || (!u.pickup && group?.header.match(range))
    const declared=title.match(duration) || meta.match(duration)
    u.startSec=u.pickup?0:window?clockSeconds(window[1]):cursor
    u.durationSec=declared?Number(declared[1]):window?clockSeconds(window[2])-u.startSec:0
    u.endSec=window?clockSeconds(window[2]):u.startSec+u.durationSec
    if(!u.pickup)cursor=u.endSec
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
