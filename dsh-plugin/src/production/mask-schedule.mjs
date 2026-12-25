// Mask ranges are local to the edit. Overlay layers can overlap, but they
// do not insert new footage into the program clock.
const list=v=>Array.isArray(v)?v:[]
const ms=v=>Math.round(v*1000)/1000
const clean=v=>String(v??'').trim().replace(/[|\r\n\x60]/gu,' ')
export const maskBrief='遮罩、跟踪替字、无字占位和后期叠字逐项登记在本镜 post_masks:[{target:对象,asset_id:资产号,region:跟踪区域,action:遮盖或替换,text:后期内容,start_sec:镜内入秒,end_sec:镜内出秒}]。按物件实际可见区间分段，换机位重新定位。遮罩不占额外时长，独立插入镜另排时间。无时间依据留空并复核，禁止把遮罩说明或替换文字送进视频正文。'
function clock(n){
  const ticks=Math.round(n*1000)
  return String(Math.floor(ticks/60000)).padStart(2,'0')+':'+String(Math.floor(ticks/1000)%60).padStart(2,'0')+(ticks%1000?'.'+String(ticks%1000).padStart(3,'0'):'')
}
function editStart(c,cursor){
  const time=String(c.time_range||'').match(/^\s*(\d+:\d{2}(?:\.\d+)?)\s*[-–—]/u)?.[1]
  return c.edit_start_sec??c.startSec??(time?time.split(':').reduce((v,n)=>v*60+Number(n),0):cursor)
}
export function maskSchedule(shots,source={}){
  const rows=[],issues=[]
  let cursor=0
  for(const [index,c] of shots.entries()){
    const id=c.shot_id||c.id
    const ir=c.shotIR||c
    const duration=c.editSec??c.edit_sec??c.duration_sec??c.durationSec??c.duration_seconds
    const start=editStart(c,cursor)
    cursor=ms(start+duration)
    const supplied=c.post_masks??ir.post_masks??ir.director?.post_masks??ir.video?.post_masks
    const bad=message=>issues.push({shot_id:id,severity:'blocker',code:'mask_window',message})
    if(supplied!=null && !Array.isArray(supplied))bad('post_masks 须逐个对象登记')
    const jobs=[...list(supplied)]
    const title=ir.director??ir
    if(title.text_in_frame && title.text_delivery==='post' && !jobs.some(j=>j?.text===title.text_in_frame))jobs.push({target:'画面文字',action:'后期叠字',text:title.text_in_frame})
    for(const task of list(source.postTasks)){
      if(!task.region && !task.asset_id && !/遮罩|跟踪|叠字|替字|叠加/u.test(task.action||task.label))continue
      if(shots.findLastIndex(s=>list(s.eventIds).includes(task.eventIds?.[0]))===index && !jobs.some(j=>j?.text===task.text))jobs.push({...task,target:task.target||task.label,action:task.action||'后期字卡'})
    }
    for(const job of jobs){
      const target=clean(job?.target||job?.asset_id)
      const estimate=job?.start_sec==null && job?.end_sec==null
      const from=estimate?0:job?.start_sec,to=estimate?duration:job?.end_sec
      if(!target || ![start,from,to,duration].every(Number.isFinite) || start<0 || from<0 || ms(to)<=ms(from) || to>duration){
        bad('遮罩对象或时间窗无效 '+target+'，应在本镜取用时长内完整登记起止秒')
        continue
      }
      const row={shot_id:id,target,asset_id:clean(job?.asset_id),region:clean(job?.region),action:clean(job?.action)||'遮罩',text:clean(job?.text),
        start_sec:ms(from),end_sec:ms(to),program_in:ms(start+from),program_out:ms(start+to),estimated:estimate}
      if(estimate)issues.push({shot_id:id,severity:list(supplied).includes(job)?'blocker':'warning',code:'mask_estimate',message:target+' 只有整镜范围，需按实际可见区间定位'})
      rows.push(row)
    }
  }
  return {rows:rows.sort((a,b)=>a.program_in-b.program_in),issues}
}
export function maskTable(rows){
  if(!rows?.length)return []
  return ['### 后期遮罩秒数表','','叠加层按镜内时间跟踪，出点不含结束帧。成片时间按剪辑取用范围换算。','',
    '| 单元 / 镜号 | 对象 | 镜内入出 | 成片入出 | 区域 | 处理与文字 | 时间依据 |','|---|---|---|---|---|---|---|',
    ...rows.map(r=>'| '+[r.shot_id,[r.asset_id,r.target].filter(Boolean).join(' '),clock(r.start_sec)+'–'+clock(r.end_sec),
      clock(r.program_in)+'–'+clock(r.program_out),r.region||'待定位',[r.action,r.text].filter(Boolean).join(' '),r.estimated?'整镜预估，待定位':'镜内时窗'].map(clean).join(' | ')+' |'),'']
}

// Independent read-back in the standalone delivery checker. The same shot
// can have several vendor variants, so advance the edit cursor once per ID.
export function maskReadback(input,clips){
  const errors=[],timeline=new Map()
  let cursor=0
  for(const c of clips){
    const id=c.id||c.shot_id
    if(timeline.has(id))continue
    const start=editStart(c,cursor)
    const duration=c.editSec??c.edit_sec??c.durationSec??c.duration_sec
    timeline.set(id,{start,duration})
    cursor=ms(start+duration)
  }
  const pair=value=>{
    const match=value?.match(/^(\d+):([0-5]\d(?:\.\d{1,3})?)–(\d+):([0-5]\d(?:\.\d{1,3})?)$/u)
    return match?[Number(match[1])*60+Number(match[2]),Number(match[3])*60+Number(match[4])]:[]
  }
  const markdown=typeof input==='string'
  let rows=input
  if(markdown){
    const table=input.split(/^### 后期遮罩秒数表\s*$/mu)[1]?.split(/^#/mu)[0]
    if(!table)return []
    rows=table.split('\n').filter(s=>s.startsWith('|')).slice(2).map(line=>{
      const [,shot_id,target,local,program]=line.split('|').map(s=>s.trim())
      const [start_sec,end_sec]=pair(local),[program_in,program_out]=pair(program)
      return {shot_id,target,start_sec,end_sec,program_in,program_out}
    })
    if(!rows.length)errors.push('遮罩表没有可读任务')
  }
  for(const row of list(rows)){
    const clip=timeline.get(row.shot_id)
    if(!clip || !row.target || ![row.start_sec,row.end_sec,row.program_in,row.program_out,clip.duration,clip.start].every(Number.isFinite)
      || row.start_sec<0 || row.end_sec<=row.start_sec || ms(row.end_sec)>ms(clip.duration)
      || ms(clip.start+row.start_sec)!==ms(row.program_in) || ms(clip.start+row.end_sec)!==ms(row.program_out))errors.push(row.shot_id+' 遮罩时窗超界或成片时间未按剪辑换算')
  }
  return errors
}
