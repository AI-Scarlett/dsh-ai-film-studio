import {readNotes} from './reading-edit.mjs'
import {speechBudget,speechLength} from './dialogue-lines.mjs'

const ms=n=>Math.round(n*1000)/1000
const near=(a,b)=>Math.abs(a-b)<.0005
const valid=r=>Array.isArray(r) && r.length===2 && r.every(Number.isFinite) && r[0]>=0 && r[1]>r[0]
const length=r=>r[1]-r[0]
const includes=(a,b)=>a[0]<=b[0]+.0005 && a[1]>=b[1]-.0005
const same=(a,b)=>near(a[0],b[0]) && near(a[1],b[1])
const object=v=>v && typeof v==='object' && !Array.isArray(v)

// Times within a take are measured from the generated clip's zero.
// The order of the array is edit order, including intentional recuts.
export function readEditRecord(header,fail){
  const rows=[...header.matchAll(/^[ \t]*-?[ \t]*剪辑依据[：:][ \t]*(.*)$/gmu)]
  let record={}
  if(rows.length){
    try{record=JSON.parse(rows[0][1])}catch{record=null}
    if(rows.length!==1 || !object(record)){
      fail('剪辑依据重复或 JSON 无效')
      return {}
    }
    for(const key of ['light','sourceVersion']){
      if(Object.hasOwn(record,key) && (typeof record[key]!=='string' || !record[key].trim())){
        fail('剪辑依据 '+key+' 须为非空字符串')
        delete record[key]
      }
    }
    for(const key of ['takes','speech','states']){
      if(Object.hasOwn(record,key) && !Array.isArray(record[key])){
        fail('剪辑依据 '+key+' 须为数组')
        delete record[key]
      }
    }
  }
  readNotes(header,record,fail)
  const local=[...header.matchAll(/^[ \t]*-?[ \t]*(?:素材内取用|素材入出点?|源入出点?)[：:][ \t]*(.*)$/gmu)]
  if(local.length){
    const spans=local[0][1].split(/[，,、]/u).map(part=>{
      const r=part.match(/^\s*(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*[-–—~至]\s*(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*$/iu)
      return r?[+r[1],+r[2]]:null
    })
    if(local.length!==1 || record.takes || !spans.every(valid))fail('素材内取用重复或入出点无效')
    else record.takes=spans
  }
  return record
}

export function editSegments(u,fail){
  const edit=u.editSec??u.durationSec
  const takes=u.editRecord?.takes??(near(edit,u.durationSec)?[[0,u.durationSec]]:null)
  if(!takes)return []
  if(!Array.isArray(takes) || !takes.length || takes.some(r=>!valid(r) || r[1]>u.durationSec+.0005)){
    fail('素材内取用越界、空缺或逆序')
    return []
  }
  let cursor=u.startSec
  const result=takes.map(source=>{
    const start=cursor
    cursor=ms(cursor+length(source))
    return {source,program:[start,cursor]}
  })
  if(!near(cursor,u.endSec))fail('素材内取用合计与成片时码不符')
  return result
}

export function projectSource(segments,source){
  return segments.filter(s=>includes(s.source,source)).map(s=>
    source.map(n=>ms(s.program[0]+n-s.source[0])))
}

function soundMap(u,end,issue){
  const assigned=new Map()
  for(const r of u.editRecord?.speech||[]){
    const w=u.speechWindows?.[r?.line-1]
    const post=r?.route==='post'
    if(!w || !Number.isInteger(r.line) || assigned.has(w) || !['sync','bridge','post'].includes(r.route) ||
      !valid(r.program) || r.program[1]>end+.0005 || r.text!=null && r.text!==w.text ||
      r.speaker!=null && r.speaker!==w.speaker || (post?r.source!=null:
        !valid(r.source) || !includes([w.start,w.end],r.source) || !near(length(r.source),length(r.program)))){
      issue('speech_map','逐句声音映射的行号、原词、声源或入出点无效')
      continue
    }
    if(r.route==='sync'){
      if(!u.segments.length || !projectSource(u.segments,r.source).some(p=>same(p,r.program))){
        const room=Math.max(0,...u.segments.map(({source:[a,b]})=>Math.min(b,r.source[1])-Math.max(a,r.source[0])))
        const missing=ms(length(r.source)-room)
        issue('speech_trim','第 '+r.line+' 句同步原声未完整落在对应取用段'+(missing>0?'，连续取用缺 '+missing+' 秒':'，请核对成片映射'))
        continue
      }
    }else{
      if(!w.voiceOver && (typeof r.reason!=='string' || !r.reason.trim())){
        issue('speech_route','第 '+r.line+' 句画内改跨切或后配缺少口型处理依据')
        continue
      }
      issue('speech_route','第 '+r.line+' 句已排'+(post?'后配':'跨切')+'，须核对原词、口型与实际音轨','review')
    }
    const budget=speechBudget(w.text,length(r.program),w.direction)
    if(budget.message && (r.route!=='sync' || length(r.program)<w.end-w.start-.0005))
      issue('speech_rate','第 '+r.line+' 句声音映射 '+budget.message,budget.extreme?'blocker':'review')
    assigned.set(w,r)
  }
  return assigned
}

// A booked range is not a recording. Even with arbitrarily fast speech a
// single take must intersect every window. Aggregate estimates trigger
// review. Extreme speeds on explicit windows are checked separately.
export function checkEditTimeline(units,visible=[]){
  const inserts=units.flatMap(u=>[...(u.insertsBefore||[]),...(u.insertsAfter||[])])
  const stop=[...units,...inserts].reduce((end,u)=>Math.max(end,u.endSec),0)
  const tracks=new Map()
  const timeline={rate:4.2,generatedSec:0,usedSec:0,insertSec:ms(inserts.reduce((n,i)=>n+i.endSec-i.startSec,0)),
    programEndSec:ms(stop),speechUnits:0,characters:0,overBudget:[],impossible:[],missingTakes:[],units:[]}
  for(const u of units){
    const issue=(code,message,severity='blocker')=>u.unitIssues.push({code,message,severity})
    const edit=u.editSec??u.durationSec
    if(!(edit>0) || edit>u.durationSec+.0005 || !near(u.endSec-u.startSec,edit))
      issue('edit_duration','取用时长与生成长度或成片时码冲突')
    if(!u.segments.length && edit<u.durationSec){
      issue('edit_pending','缺素材内入出点，无法定位剪辑段','review')
      timeline.missingTakes.push(u.id)
    }
    const mapped=soundMap(u,stop,issue)
    const windows=u.speechWindows||[]
    for(const w of windows){
      const actual=mapped.get(w)
      if(!actual || !w.speaker)continue
      const prev=tracks.get(w.speaker)
      if(prev && actual.program[0]<prev.end-.0005)
        issue('speech_map_overlap',w.speaker+' 逐句音轨与 '+prev.id+' 重叠或换序，请核实','review')
      tracks.set(w.speaker,{id:u.id,end:actual.program[1]})
    }
    const entry={id:u.id,line:u.headerLine,origin:u.origin,durationSec:u.durationSec,program:[u.startSec,u.endSec],
      takes:u.segments,sourceVersion:u.editRecord.sourceVersion,voices:windows.map((w,i)=>({line:i+1,speaker:w.speaker,voiceOver:w.voiceOver,window:[w.start,w.end],
        basis:w.source,characters:speechLength(w.text),mapped:mapped.get(w)}))}
    timeline.units.push(entry)
    if(u.postOnly){
      if(windows.length||u.turns.length||u.bindings.length||!u.post_masks.length||!/片名|标题卡/u.test(u.prompt))
        issue('post_title','后期标题卡须有对应排版任务，不得带发声或视频挂图')
      if(edit<3)issue('title_read','片名卡仅 '+edit+' 秒，建议预留至少 3 秒','review')
      entry.postOnly=true
      timeline.insertSec=ms(timeline.insertSec+edit)
    }else{
      timeline.generatedSec=ms(timeline.generatedSec+u.durationSec)
      timeline.usedSec=ms(timeline.usedSec+edit)
    }
    if(!windows.length)continue
    timeline.speechUnits++
    timeline.characters+=entry.voices.reduce((n,w)=>n+w.characters,0)
    const sync=windows.filter(w=>!mapped.has(w) || mapped.get(w).route==='sync')
    const demand=w=>w.minimum??speechBudget(w.text,edit).minimum
    const estimate=sync.reduce((n,w)=>n+demand(w),0)
    if(estimate>edit+1e-8){
      timeline.overBudget.push(u.id)
      issue('edit_estimate','按逐句语速估算需 '+estimate.toFixed(2)+' 秒，取用 '+edit+' 秒，请试读','review')
    }
    const pending=sync.filter(w=>!mapped.has(w))
    if(!pending.length)continue
    if(u.segments.length){
      for(const w of pending){
        const room=Math.max(0,...u.segments.map(({source:[a,b]})=>Math.min(b,w.end)-Math.max(a,w.start)))
        const label='第 '+(windows.indexOf(w)+1)+' 句'
        if(room<.0005)issue('speech_trim',label+' 发声窗与素材内取用无交集')
        else if(room+.0005<w.end-w.start)issue('speech_edge',label+' 预排窗仅部分落入取用段，需标出实录入出点','review')
      }
      continue
    }
    const left=Math.min(...pending.map(w=>w.end)),right=Math.max(...pending.map(w=>w.start))
    // Each line may float inside its window. The shortest span meeting
    // every line's own duration and both outer constraints is a lower bound.
    const minimum=Math.max(...pending.map(demand),
      Math.max(...pending.map(w=>w.start+demand(w)))-Math.min(...pending.map(w=>w.end-demand(w))))
    entry.estimatedSpanSec=Number(minimum.toFixed(4))
    if(right-left>=edit-1e-8){
      timeline.impossible.push(u.id)
      issue('speech_span','连续取用 '+edit+' 秒无法同时取到预排发声，间隔 '+ms(right-left)+' 秒。请核实多段取用、跨切或后配')
    }else if(minimum>edit+1e-8 && minimum>estimate+1e-8)
      issue('speech_span_estimate','按预排位置和逐句语速估计连续取用至少 '+minimum.toFixed(2)+' 秒，须试读','review')
  }
  const notes=visible.join('\n')
  const total=notes.match(/成片(?:沿用|总时长[：:]?)\s*(\d+(?:\.\d+)?)\s*秒/u)
  if(total){
    timeline.declaredSec=+total[1]
    if(!near(+total[1],stop)){
      const tail=ms(+total[1]-stop)
      const note=tail>0 && /片名卡|片尾字卡/u.test(notes)?'，片尾只余 '+tail+' 秒，请补片名卡并试读':'，请核对片尾独立段'
      units.at(-1).unitIssues.push({code:'edit_end',severity:tail<0?'blocker':'review',
        message:'成片声明 '+total[1]+' 秒，已登记至 '+ms(stop)+' 秒'+note})
    }
  }
  return timeline
}

// Native speech windows are relative to the edited shot. Unlike external
// U windows they already exclude handles. A second vendor may render the
// same shot, but must not advance the program clock a second time.
export function checkNativeEdits(clips,failures,warnings){
  const units=[],seen=new Map()
  let cursor=0,generatedSec=0,characters=0,speechUnits=0
  for(const c of clips){
    const id=c.id??c.shot_id
    const fail=message=>failures.push(id+' '+message)
    for(const m of c.editErrors||[])fail(m)
    const durationSec=c.durationSec??c.duration_sec,editSec=c.editSec??c.edit_sec??durationSec
    const times=c.time_range?.split(/\s*[-–—~至]\s*/u).map(s=>s.split(':').reduce((v,n)=>v*60+Number(n),0))
    const startSec=c.startSec??c.edit_start_sec??times?.[0]??seen.get(id)?.[0]??cursor
    const endSec=c.endSec??c.edit_end_sec??times?.[1]??ms(startSec+editSec)
    const editRecord=c.editRecord??{takes:c.source_takes}
    if(![startSec,endSec,durationSec,editSec].every(Number.isFinite) || !(editSec>0) ||
      editSec>durationSec+.0005 || !near(endSec-startSec,editSec) ||
      (seen.has(id)?!same(seen.get(id),[startSec,endSec]):!near(cursor,startSec)))
      fail('生成时长、成片时码或取用秒数不一致')
    if(!Array.isArray(editRecord.takes) && editRecord.takes!=null){fail('素材内取用不是数组');continue}
    const takes=editSegments({durationSec,editSec,startSec,endSec,editRecord},fail)
    if(!takes.length && editSec<durationSec)warnings.push(id+' 缺素材内入出点，无法定位剪辑段')
    const w=c.speechWindow!==undefined?c.speechWindow:c.speech_window
    if(w!==undefined && (!valid([w?.startSec,w?.endSec]) || w.endSec>editSec+.0005))
      fail('镜内发声窗口超出成片取用范围或无效')
    const line=c.dialogue?.line||c.dialogue?.text||(typeof c.dialogue==='string' && c.dialogue)||c.audio?.dialogue||c.production_note?.post_dialogue?.[1]
    if(line && w===undefined && !c.speechWindows && editSec<durationSec)warnings.push(id+' 取用段缺发声时窗')
    const voices=[]
    if(c.speechWindows?.length){
      for(const [i,cue] of c.speechWindows.entries()){
        const window=[cue.start,cue.end]
        const program=projectSource(takes,window)
        if(takes.length && !program.length){
          if(!takes.some(({source:[a,b]})=>Math.min(b,cue.end)-Math.max(a,cue.start)>.0005))
            fail('第 '+(i+1)+' 句发声窗与素材内取用无交集')
          else warnings.push(id+' 第 '+(i+1)+' 句预排窗仅部分落入取用段，需标出实录入出点')
        }
        voices.push({line:i+1,speaker:cue.speaker,voiceOver:cue.voiceOver,characters:speechLength(cue.text),basis:cue.source,window,program})
      }
      if(!seen.has(id)){characters+=voices.reduce((n,r)=>n+r.characters,0);speechUnits++}
    }else if(typeof line==='string' && line && (w===undefined || valid([w?.startSec,w?.endSec]))){
      const span=w?w.endSec-w.startSec:editSec
      const budget=speechBudget(line,span,[c.speaking_rate,c.copy_prompt||c.prompt||c.compiled_prompt].join(' '))
      if(budget.message)(budget.extreme?failures:warnings).push(id+' 对白 '+budget.message)
      voices.push({characters:speechLength(line),basis:w?'edit':'whole',window:w?[w.startSec,w.endSec]:[0,editSec]})
      if(!seen.has(id)){characters+=speechLength(line);speechUnits++}
    }
    if(!seen.has(id)){
      seen.set(id,[startSec,endSec])
      cursor=endSec
    }
    generatedSec=ms(generatedSec+durationSec)
    units.push({id,durationSec,program:[startSec,endSec],takes,speechWindow:w,voices})
  }
  return {generatedSec,programEndSec:cursor,units,characters,speechUnits}
}
