import {projectSource} from './edit-map.mjs'
import {checkSourceShots} from './board-readback.mjs'
// Editorial inserts occupy program time. Tracking layers only occupy local
// intervals on their source unit. Never add the duration of an overlay.
const near=(a,b)=>Math.abs(a-b)<0.0005
export function clockSeconds(value){
  const m=value.match(/^(\d+):([0-5]\d(?:\.\d{1,3})?)$/u)
  return m?Number(m[1])*60+Number(m[2]):NaN
}
const pair=(value,local)=>String(value||'').split(/\s*[-–—~至]\s*/u)
  .map(v=>local?v.replace(/(?:秒|s)$/iu,""):v)
  .map(v=>local && /^\d+(?:\.\d{1,3})?$/u.test(v)?Number(v):clockSeconds(v))
const cells=line=>line.replace(/[\x60*\\]/gu,'').trim().replace(/^\||\|$/gu,'').split('|').map(x=>x.trim())

// Match named columns instead of guessing based on the number of pipes.
// "kind" distinguishes independent footage from a tracking layer. Tables
// without that column are overlay-only and must identify an owning unit.
function columns(row){
  const find=re=>row.findIndex(v=>re.test(v))
  const id=find(/^(?:UI|遮罩|任务|叠字|PM)(?:\s*\/\s*遮罩)?\s*(?:ID|编号)$/iu)
  if(id<0)return
  return {id,kind:find(/^(?:性质|类型|任务类型)$/u),source:find(/单元|目标画面|关联源镜/u),
    onSource:find(/素材内/u),local:find(/素材内|镜内|单元内|start_sec/u),program:find(/成片/u),region:find(/区域|region/iu),
    detail:find(/合成|文案|文本|叠加内容|处理与文字/u),asset:find(/绑定资产/u),action:find(/动作/u)}
}

export function normalizedBox(region){
  return String(region).replace(/对角坐标（([^）]*)）/gu,(_,values)=>'['+values.replaceAll('，',',')+']')
}
export function invalidRegion(region){
  region=normalizedBox(region)
  // Normalized opposite corners and percentage x/y/width/height are
  // different coordinate systems. Descriptive regions are also supported.
  const tuple=region.match(/\[\s*([+\-.\d,\s]+)\s*\]/u)
  if(tuple){
    const parts=tuple[1].split(',').map(v=>v.trim()?Number(v):NaN)
    const [x,y,right,bottom]=parts
    return parts.length!==4 || !parts.every(Number.isFinite) ||
      !(x>=0 && x<right && right<=1 && y>=0 && y<bottom && bottom<=1)
  }
  const fields=[...region.matchAll(/\b([xywh])\s*[:：=]\s*([+\-.\d]+)\s*%/giu)]
  if(fields.length){
    const {x,y,w,h}=Object.fromEntries(fields.map(([,k,v])=>[k.toLowerCase(),Number(v)]))
    return !(x>=0 && y>=0 && w>0 && h>0 && x+w<=100 && y+h<=100)
  }
  return false
}

function checkLayer(unit,job,line){
  const {start_sec:start,end_sec:end,text,target,region,asset_id,action}=job
  const review=(code,message)=>unit.unitIssues.push({code,severity:'review',message:target+' '+message,evidence:line})
  const parts=unit.phases.filter(p=>p.start<end && p.end>start)
  const fixed=/\bHUD\b|画面[左右]|独立信息层|固定信息层|全屏字卡/iu.test([asset_id,region,action].join(' '))
  const clock=text.match(/倒计时[^\d]*(\d+:\d{2})\s*(?:→|至|->|–)\s*(\d+:\d{2})/u)
  if(clock && !/跳时|省略|快进|加速|倍速|蒙太奇/u.test(line+parts.map(p=>p.body).join(''))){
    const delta=clockSeconds(clock[1])-clockSeconds(clock[2])
    if(Math.abs(delta-(end-start))>.05)
      review('story_clock','倒计时变化 '+delta+' 秒，画面仅 '+Number((end-start).toFixed(3))+' 秒，请核对实时走秒或标明跳时')
  }
  if(fixed)return
  const prop=[asset_id,region].join(' ').match(/PROP_\d+/u)?.[0]
  const surface=[asset_id,region,action].join(' ').match(/平板|手机|笔记本|电脑|屏幕|贴屏|日志行区/u)?.[0]
  if(!prop && !surface)return
  if(parts.length>1)review('mask_cut','贴屏跨镜内切点，请分段跟踪或注明独立信息层')
  if(parts.some(p=>!(prop && p.body.includes(prop) || surface && p.body.includes(surface)) ||
      /眉眼|眉头|瞳孔|面部近景|侧脸|眼镜片|仰拍面部/u.test(p.body) && !/屏幕居中|屏幕特写|屏幕正面/u.test(p.body)))
    review('mask_visibility','未能确认贴屏载体正面可见，请核实构图、焦点与可读时长')
  if(parts.some(p=>/反扣|翻扣|息屏|熄屏|按在膝/u.test(p.body)))
    review('mask_occlusion','贴屏与反扣或遮挡动作同段，请核实叠字入出点与屏幕可见时间')
}

export function attachSchedule(lines,units){
  if(!units.length)return
  const byId=new Map(units.map(u=>[u.id,u])), seen=new Set(), inserts=[]
  const issue=(message,line,unit=units[0])=>unit.unitIssues.push({code:'mask_window',severity:'blocker',message,evidence:line})
  let header='',schema,overview,count=0,level=0
  const close=()=>{if(header && !count)issue('遮罩表没有可读任务',header)}
  for(const line of lines){
    const heading=line.match(/^(#{1,6})\s/u)
    if(heading){
      const hasTable=/^#+\s+.*(?:post_masks|后期遮罩.*插入|独立插入.*遮罩)/iu.test(line)
      if(!(hasTable && !schema && !count && (overview || heading[1].length>level)))close()
      header=hasTable?line:''
      level=heading[1].length
      overview=null
      schema=null
      count=0
      continue
    }
    if(!line.trim().startsWith('|'))continue
    const row=cells(line)
    if(row[0]==='单元' && row.some(c=>/成片入出/u.test(c)) && row.some(c=>/时长/u.test(c))){
      overview={shots:row.findIndex(c=>/包含镜号|镜号范围|源镜号/u.test(c)),span:row.findIndex(c=>/成片入出/u.test(c)),length:row.findIndex(c=>/时长/u.test(c)),refs:row.findIndex(c=>/绑定顺序|挂图顺序/u.test(c))}
      continue
    }
    if(overview && /^U\d+$/iu.test(row[0])){
      const unit=byId.get(row[0].toUpperCase())
      const [start,end,...rest]=pair(row[overview.span],false)
      const length=Number(row[overview.length]?.replace(/\s*(?:秒|s)$/iu,''))
      if(!unit || rest.length || !near(start,unit.startSec) || !near(end,unit.endSec) || !near(length,unit.editSec??unit.durationSec))
        issue(row[0]+' 单元总览与实际投喂单元或时间窗不符',line,unit)
      if(unit)checkSourceShots(unit,row[overview.shots],message=>issue(message,line,unit))
      const tags=t=>t?.match(/@[\p{L}\p{N}_]+/gu)?.join(' ')||''
      if(unit && overview.refs>=0 && tags(row[overview.refs])!==tags(unit.prompt.split('\n')[0]))
        issue(row[0]+' 总览与绑定图顺序不一致',line,unit)
      continue
    }
    const fields=columns(row)
    if(fields && (header || fields.program>=0 && fields.local>=0)){
      if(schema)close()
      overview=null;schema=fields;header=line;count=0
      continue
    }
    if(!header || /^:?-+/u.test(row[0]))continue
    if(!schema){if(!overview)issue('无法识别遮罩表列名',line);continue}
    count++
    const {id,source,program,region,detail,asset,action}=Object.fromEntries(Object.entries(schema).map(([k,i])=>[k,row[i]]))
    const kind=schema.kind<0?'叠加':row[schema.kind]
    const localRaw=row[schema.local]||''
    const local=localRaw.replace(/^U\d+\s+/iu,'')
    const key=source?.match(/\bU\d+\b/iu)?.[0]?.toUpperCase()
    const unit=byId.get(key)
    const [start,end,...extra]=pair(local,true), [a,b,...more]=pair(program,false)
    const bad=message=>issue((id||'未命名')+' '+message,line,unit)
    if(!id || !kind || local!==localRaw && localRaw.split(/\s/u)[0].toUpperCase()!==key || seen.has(id) || !source || !region || !detail || extra.length || more.length ||
        ![start,end,a,b].every(Number.isFinite) || !(end>start && b>a) || !near(end-start,b-a)){
      bad('遮罩或插入段重复、缺项或时间窗无效')
      continue
    }
    seen.add(id)
    if(/独立(?!信息层)|插入|片尾|片头/u.test(kind)){
      if(!near(start,0)){bad('独立段须从本段 0 秒开始');continue}
      if(invalidRegion(region))bad('独立段区域无效')
      inserts.push({id,startSec:a,endSec:b,line,region,text:detail})
    }else if(/叠|遮罩|跟踪/u.test(kind)){
      const onSource=schema.onSource>=0
      if(!unit || start<0 || (onSource?!projectSource(unit.segments,[start,end]).some(p=>near(p[0],a) && near(p[1],b)):
        end>(unit.editSec??unit.durationSec)+0.0005 || !near(unit.startSec+start,a) || !near(unit.startSec+end,b))){
        bad('遮罩缺少所属单元或镜内与成片时间不符')
        continue
      }
      const segment=unit.segments.find(s=>s.program[0]<=a+.0005 && s.program[1]>=b-.0005)
      const offset=segment?segment.source[0]-segment.program[0]:0
      const span=segment?{start:a+offset,end:b+offset}:{start,end}
      if(!segment && unit.editSec!=null)unit.unitIssues.push({code:'mask_cut',severity:'review',message:id+' 缺素材定位或跨取用段，请分段跟踪'})
      if(segment)checkSourceShots(unit,source,bad,span)
      if(schema.action>=0 && !action)bad('缺少叠加动作')
      if(invalidRegion(region))bad('遮罩矩形越界、倒置或尺寸无效')
      const prop=[asset,region].join(' ').match(/\bPROP_\d+/iu)?.[0]
      if(prop && !unit.bindings.some(b=>b.id===prop))bad('贴屏载体 '+prop+' 未绑定到本单元')
      const job={target:id,action:action||kind,asset_id:asset||region.match(/PROP_\d+/u)?.[0]||'',region,text:detail,start_sec:start,end_sec:end}
      unit.post_masks.push({...job,start_sec:Number((a-unit.startSec).toFixed(3)),end_sec:Number((b-unit.startSec).toFixed(3))})
      if(segment)checkLayer(unit,{...job,start_sec:span.start,end_sec:span.end},line)
    }else bad('未识别的后期任务类型')
  }
  close()
  checkStoryTime(units)
  inserts.sort((a,b)=>a.startSec-b.startSec)
  let cursor=0,n=0
  function consume(unit){
    const {line,...item}=inserts[n++]
    if(/片名|字卡/u.test(item.text) && item.endSec-item.startSec<3)
      unit.unitIssues.push({code:'card_read',severity:'review',message:item.id+' 字卡不足 3 秒，请试读核对可读性',evidence:line})
    if(!near(cursor,item.startSec))issue(item.id+' 独立段与时间轴重叠或断开',line,unit)
    cursor=item.endSec
    return item
  }
  const transitionNotes=lines.filter(line=>/白闪|闪白|转场|独立插入/u.test(line)).join('\n')
  for(const [index,u] of units.entries()){
    u.insertsBefore=[]
    while(n<inserts.length && inserts[n].startSec<u.startSec)u.insertsBefore.push(consume(u))
    if(!near(cursor,u.startSec)){
      const skipped=units[index-1]?.sourceShots.at(-1)+1
      const missing=u.explicitEdit && u.startSec>cursor && !inserts.length &&
        u.sourceShots[0]===skipped+1 && new RegExp('\\bS0*'+skipped+'\\b','iu').test(transitionNotes)
      u.unitIssues.push({code:'unit_gap',severity:missing?'review':'blocker',
        message:'前后单元时间窗不连续 '+cursor+'–'+u.startSec+' 秒，需核实独立插入段'})
    }
    cursor=u.endSec
  }
  const last=units.at(-1)
  last.insertsAfter=[]
  while(n<inserts.length)last.insertsAfter.push(consume(last))
}

// Compare explicitly named wall clocks only. Day changes, montage and
// unmapped service states remain editorial questions, never hard failures.
function checkStoryTime(units){
  const time=u=>{
    const m=u.header.match(/(?:凌晨|清晨|早晨|上午|中午|午后|下午|黄昏|傍晚|夜晚|夜|晚上|剧中时间)[ （(]*(\d{1,2}):([0-5]\d)\b/u)
    if(m && +m[1]<24)return +m[1]*60 + +m[2]
  }
  for(const [i,u] of units.entries()){
    const at=time(u)
    if(at===undefined)continue
    for(const job of u.post_masks){
      const m=job.text?.match(/(?:服务|有效期|可用时间)?剩余\s*(\d+):([0-5]\d):([0-5]\d)/u)
      if(!m)continue
      const stop=units.slice(i+1).find(v=>time(v)!==undefined && /(?:已|完全|彻底)(?:完全)?(?:关机|停服|停机|断电|停止服务)/u.test(v.prompt))
      if(!stop)continue
      const elapsed=(time(stop)-at+1440)%1440
      if(elapsed && Math.abs(+m[1]*60 + +m[2] + +m[3]/60-elapsed)>1)
        u.unitIssues.push({code:'story_expiry',severity:'review',message:job.target+' '+m[0]+'，至 '+stop.id+' 按最近一次剧中时钟推算为 '+Math.floor(elapsed/60)+' 小时 '+elapsed%60+' 分，请确认跨日或提前结束的原因',evidence:job.text})
    }
  }
}
