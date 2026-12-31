// Integer edit intervals with a fixed start/end and ordered event IDs.
// An event may use several takes. No take can lend its vendor padding,
// and a donor must retain every physical and spoken minimum.
const ms=n=>Math.round(n*1000)
const seconds=n=>n/1000
const sum=(rows,field)=>rows.reduce((n,r)=>n+r[field],0)
const sameScene=(a,b)=>a.locationId && a.locationId===b.locationId &&
  a.act===b.act && a.sceneLine===b.sceneLine && a.scriptScene===b.scriptScene &&
  !a.post && !b.post

// Suffix bounds give the complete feasible range for the next cut. Stay
// at the source cut whenever the remaining events can still be scheduled.
function solve(rows){
  const end=rows.at(-1).end
  let low=end-sum(rows,'max'),high=end-sum(rows,'min')
  let cursor=rows[0].start
  if(cursor<low || cursor>high)return
  return rows.map(r=>{
    low+=r.max
    high+=r.min
    const earliest=Math.max(cursor+r.min,low)
    const latest=Math.min(cursor+r.max,high)
    const start=cursor
    cursor=Math.min(latest,Math.max(earliest,r.end))
    return {eventId:r.event.id,line:r.event.line,startSec:seconds(start),endSec:seconds(cursor),
      originalStartSec:seconds(r.start),originalEndSec:seconds(r.end),minimumSec:seconds(r.min)}
  })
}

export function eventWindows(events,clips,maxSec){
  const rows=[],seen=new Set()
  const max=ms(maxSec)
  if(!events?.length || !Number.isSafeInteger(max) || max<=0)return
  let index=0,cursor=0
  for(const event of events){
    if(!event?.id || seen.has(event.id))return
    seen.add(event.id)
    const start=ms(event.startSec),end=ms(event.endSec)
    if(!Number.isFinite(event.startSec) || !Number.isFinite(event.endSec) ||
       start!==cursor || !Number.isSafeInteger(end) || end<=start)return
    let min=0,count=0
    while(index<clips.length && clips[index].eventIds?.length===1 && clips[index].eventIds[0]===event.id){
      const floor=Math.ceil(clips[index++].minSec*1000-1e-6)
      if(!Number.isSafeInteger(floor) || floor<=0 || floor>max)return
      min+=floor;count++
    }
    if(!count)return
    rows.push({event,start,end,min,max:count*max})
    cursor=end
  }
  if(index!==clips.length || !rows.some(r=>r.min>r.end-r.start || r.max<r.end-r.start))return
  const minimum=sum(rows,'min'),capacity=sum(rows,'max')
  const summary={durationSec:seconds(cursor),minimumSec:seconds(minimum),
    shortfallSec:seconds(Math.max(0,minimum-cursor)),capacitySec:seconds(capacity)}
  if(minimum>cursor || capacity<cursor)return {...summary,reason:minimum>cursor?'total_shortfall':'take_capacity'}
  const cuts=[]
  for(let start=0;start<rows.length;){
    let end=start+1
    while(end<rows.length && sameScene(rows[end-1].event,rows[end].event))end++
    const local=solve(rows.slice(start,end))
    if(!local)return {...summary,reason:'scene_boundary'}
    cuts.push(...local)
    start=end
  }
  return {...summary,reason:'local_shortfall',cuts}
}
