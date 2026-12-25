// Editorial inserts occupy program time. Tracking layers only occupy local
// intervals on their source unit. Never add the duration of an overlay.
const near=(a,b)=>Math.abs(a-b)<0.0005
export function clockSeconds(value){
  const m=value.match(/^(\d+):([0-5]\d(?:\.\d{1,3})?)$/u)
  return m?Number(m[1])*60+Number(m[2]):NaN
}
const pair=(value,local)=>String(value||'').replace(/(?:秒|s)$/iu,'').split(/\s*[-–—~至]\s*/u)
  .map(v=>local && /^\d+(?:\.\d{1,3})?$/u.test(v)?Number(v):clockSeconds(v))
const cells=line=>line.replace(/[\x60*\\]/gu,'').trim().replace(/^\||\|$/gu,'').split('|').map(x=>x.trim())

export function attachSchedule(lines,units){
  if(!units.length)return
  const byId=new Map(units.map(u=>[u.id,u])), seen=new Set(), inserts=[]
  const issue=(message,line,unit=units[0])=>unit.unitIssues.push({code:'mask_window',severity:'blocker',message,evidence:line})
  let header='',count=0
  for(const line of lines){
    if(/^#{1,6}\s/u.test(line)){
      if(header && !count)issue('遮罩表没有可读任务',header)
      header=/^#+\s+.*(?:post_masks|后期遮罩.*插入|独立插入.*遮罩)/iu.test(line)?line:''
      count=0
      continue
    }
    if(!line.trim().startsWith('|'))continue
    const [id,kind,source,local,program,region,detail]=cells(line)
    if(/遮罩\s*ID|UI\s*ID/iu.test(id) && /性质|类型/u.test(kind)){header=line;continue}
    if(!header || /^:?-+|遮罩\s*ID/iu.test(id))continue
    count++
    const key=source?.match(/\bU\d+\b/iu)?.[0]?.toUpperCase()
    const unit=byId.get(key)
    const [start,end,...extra]=pair(local,true), [a,b,...more]=pair(program,false)
    const bad=message=>issue((id||'未命名')+' '+message,line,unit)
    if(!id || seen.has(id) || !source || !region || !detail || extra.length || more.length ||
        ![start,end,a,b].every(Number.isFinite) || !(end>start && b>a) || !near(end-start,b-a)){
      bad('遮罩或插入段重复、缺项或时间窗无效')
      continue
    }
    seen.add(id)
    if(/独立|插入|片尾|片头/u.test(kind)){
      if(!near(start,0)){bad('独立段须从本段 0 秒开始');continue}
      inserts.push({id,startSec:a,endSec:b,line})
    }else if(/叠|遮罩|跟踪/u.test(kind)){
      if(!unit || end>unit.durationSec+0.0005 || !near(unit.startSec+start,a) || !near(unit.startSec+end,b)){
        bad('遮罩缺少所属单元或镜内与成片时间不符')
        continue
      }
      unit.post_masks.push({target:id,action:kind,region,text:detail,start_sec:start,end_sec:end})
    }else bad('未识别的后期任务类型')
  }
  if(header && !count)issue('遮罩表没有可读任务',header)
  inserts.sort((a,b)=>a.startSec-b.startSec)
  let cursor=0,n=0
  function consume(unit){
    const {line,...item}=inserts[n++]
    if(!near(cursor,item.startSec))issue(item.id+' 独立段与时间轴重叠或断开',line,unit)
    cursor=item.endSec
    return item
  }
  for(const u of units){
    u.insertsBefore=[]
    while(n<inserts.length && inserts[n].startSec<u.startSec)u.insertsBefore.push(consume(u))
    if(!near(cursor,u.startSec))u.unitIssues.push({code:'unit_gap',severity:'blocker',message:'前后单元时间窗不连续，需列出独立插入段'})
    cursor=u.endSec
  }
  const last=units.at(-1)
  last.insertsAfter=[]
  while(n<inserts.length)last.insertsAfter.push(consume(last))
}
