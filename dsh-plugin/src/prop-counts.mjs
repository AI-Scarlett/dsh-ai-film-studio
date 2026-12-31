export const COUNT_RULE = '物品数量硬约束：有明确数量的实体首次出现写【物品数量：物名=整数】（每种单列，物名唯一），数量实际变化时写【物品变化：物名=原数→新数；原因】。转手、遮挡、局部特写不改变总数，禁止凭空增减；未知数量不得猜测。'
const list = x => Array.isArray(x) ? x : []
const integer = n => Number.isSafeInteger(n) && n >= 0
const digits = '零一二三四五六七八九'
function number(s) {
  if (/^\d+$/.test(s)) return Number(s)
  const [a,b] = s.replace('两','二').split('十')
  return b === undefined ? digits.indexOf(a) : 10*(a ? digits.indexOf(a) : 1)+(b ? digits.indexOf(b) : 0)
}
// Only resolve a number immediately attached to a known item. Never count views, IDs or mentions.
// Use only registered spellings, never a fuzzy suffix match (e.g. 包 vs 钱包).
const knownAliases=new Map([['中国结',['红结']],['红结',['中国结']]])
function totals(text,name,aliases=[]) {
  const terms=new Set([name,...list(aliases),...list(knownAliases.get(name))])
  return [...terms].filter(x=>typeof x==='string' && x).flatMap(x=>literalTotals(text,x))
}
function literalTotals(text,name) {
  if (!name) return []
  const result=[]
  for (const part of String(text).split(name).slice(0,-1)) {
    const m=part.match(/(\d+|[零一二两三四五六七八九十]{1,3})[个只件张枚杯把瓶支盒台辆本顶袋颗块条根盏幅盘碗封双套份部朵扇箱包座架枝片串]\s*$/u)
    if (!m || /其中|仅见|可见|特写|拿起|拿走|递给|递出|打碎|吃掉|喝掉|取出|放下|遮住|拍到|一共中的|又添|新增|第/u.test(part.slice(0,m.index).slice(-5))) continue
    const n=number(m[1]); if(integer(n)) result.push(n)
  }
  return result
}
export function scriptCounts(body, props=[]) {
  const initial=new Map(), current=new Map(), errors=[], changes=[]
  for (const m of String(body).matchAll(/【物品(数量|变化)[：:]([^】\n]*)】/gu)) {
    const row=m[2].match(/^\s*([^=；;]+?)\s*=\s*(\d+)\s*(?:→\s*(\d+)\s*[；;](.+))?$/u)
    if(!row || (m[1]==='变化') !== !!row[3] || !integer(+row[2]) || row[3] && (!integer(+row[3]) || !row[4].trim())) {errors.push(`物品数量格式错误：${m[0]}`);continue}
    const [,name,a,b,reason]=row
    if ((current.has(name) && current.get(name)!==+a) || (b && !current.has(name))) errors.push(`${name}：上一总数${current.get(name) ?? '未登记'}，本次${a}`)
    if (!initial.has(name)) initial.set(name,+a)
    current.set(name,+(b ?? a))
    if(b) changes.push({name,from:+a,to:+b,reason:reason.trim()})
  }
  for(const [name,n] of initial) {
    if(changes.some(c=>c.name===name)) continue
    for(const actual of totals(body,name)) if(actual!==n) errors.push(`${name}：锁定${n}，正文出现${actual}`)
  }
  for(const p of list(props)) {
    if(!p?.name) continue
    const count=initial.get(p.name) ?? totals(body,p.name,p.aliases)[0]
    if(count!=null && p.quantity!=null && p.quantity!==count) errors.push(`${p.name}：剧本${count}，物品表${p.quantity}`)
    if(count!=null) initial.set(p.name,count)
  }
  return {initial,errors,changes}
}
export function lockShots(shots,props=[],script=null) {
  const catalog=new Map(), pending=script?.changes.slice() || []
  function register(p) {
    if (!p?.name) return
    const key=String(p.prop_id || p.id || p.asset_id || p.name)
    if(!catalog.has(key)) catalog.set(key,{...p,key,count:script?.initial.get(p.name) ?? p.quantity})
  }
  list(props).forEach(register)
  for(const [name,quantity] of script?.initial || []) if(![...catalog.values()].some(p=>p.name===name)) register({name,quantity})
  return list(shots).map((shot,i)=>{
    const errors=[], locks=[], states=[...list(shot.prop_counts),...list(shot.prop_states)]
    for(const s of states) if(![...catalog.values()].some(p=>p.name===s?.name)) register(s)
    for(const s of states) if(s && !s.name && (s.quantity!=null || s.start_quantity!=null || s.end_quantity!=null) && !catalog.has(s.prop_id || s.id)) errors.push(`${shot.shot_id || i+1}：物品数量缺少可识别的物品名或编号`)
    const ids=[...list(shot.prop_ids),...list(shot.refs)].map(x=>String(x).replace(/^@/,''))
    const visual=[shot.action,shot.image_description,shot.composition,shot.start_state,shot.end_state].filter(x=>typeof x==='string').join('。')
    const objects=list(shot.subjects).filter(s=>['object','prop','vehicle'].includes(s?.kind))
    for(const s of objects) if(![...catalog.values()].some(p=>p.name===s.name)) register(s)
    for(const p of catalog.values()) {
      const state=states.find(s=>s && (s.prop_id===p.key || s.id===p.key || s.name===p.name)) || {}
      const object=objects.find(s=>s.asset_id===p.key || s.name===p.name)
      const values=totals(visual,p.name,p.aliases)
      if(!object && !values.length && !ids.includes(p.key) && !visual.includes(p.name) && !Object.keys(state).length) continue
      const start=p.count ?? state.start_quantity ?? state.quantity ?? values[0] ?? object?.count
      const end=state.end_quantity ?? start
      if(start==null && end==null && state.visible_quantity==null) continue
      const fail=msg=>errors.push(`${shot.shot_id || i+1} ${p.name}：${msg}`)
      if(!integer(start)||!integer(end)) {fail('总数须为非负整数');continue}
      if([state.start_quantity,state.quantity].some(n=>n!=null && n!==start)) fail(`起始数量必须承接${start}`)
      const visible=state.visible_quantity
      if(object && ![visible ?? start,visible ?? end].includes(object.count)) fail('主体实例数不符，局部构图请明确可见数')
      if(visible!=null && (!integer(visible) || visible>Math.max(start,end))) fail('可见数超出物品总数')
      const reason=String(state.quantity_reason || '').trim()
      if(start!==end) {
        const change=pending.findIndex(c=>c.name===p.name)
        if(!reason || !state.event_id || script && (change<0 || pending[change].from!==start || pending[change].to!==end)) fail(`总数${start}→${end}缺少匹配的剧情事件与原因`)
        else if(script) pending.splice(change,1)
      }
      if(values.some(n=>![start,end,visible].includes(n))) fail(`画面数量与总数${start}不符`)
      locks.push({prop_id:p.key,name:p.name,...(Array.isArray(p.aliases)?{aliases:p.aliases}:{}),name_en:p.name_en || state.name_en,start_quantity:start,end_quantity:end,visible_quantity:visible,event_id:state.event_id,quantity_reason:reason})
      p.count=end
    }
    if(i===shots.length-1 && pending.length) errors.push(...pending.map(c=>`${c.name}：分镜遗漏剧本数量变化${c.from}→${c.to}`))
    return {...shot,prop_counts:locks,quantity_errors:[...new Set([...list(shot.quantity_errors),...errors])]}
  })
}
export function countText(shot,lang='zh',boundary='') {
  return list(shot.prop_counts).map(s=>{
    const a=s.start_quantity,b=s.end_quantity,v=s.visible_quantity
    const n=boundary==='start'?a:boundary==='end'?b:a===b?a:`${a}→${b}`
    const show=v!=null && (!boundary || a===b)
    return lang==='en' ? `${s.name_en || s.name}: exactly ${n} total${show?`, ${v} visible`:''}, no duplicates` : `${s.name}总数严格为${n}${show?`，画面仅见${v}`:''}，不得凭空增减`
  }).join(lang==='en'?'; ':'；')
}
// Printed locks must also be verifiable after the source project is gone.
// Subsets smaller than the lock are normal in close-ups.
export function quantityConflicts(text){
  const errors=[]
  for(const m of text.matchAll(/([\p{L}\d_]{1,30})总数严格为(\d+)(?:→(\d+))?/gu)){
    const limit=Math.max(+m[2],+(m[3]??m[2]))
    for(const n of totals(text,m[1]))if(n>limit)errors.push(m[1]+' 数量锁冲突：上限 '+limit+'，画面出现 '+n)
  }
  return [...new Set(errors)]
}
export function countErrors(text,locks,lang) {
  const errors=[]
  for(const s of list(locks)) {
    const rule=countText({prop_counts:[s]},lang)
    const allowed=[s.start_quantity,s.end_quantity,s.visible_quantity]
    if(!text.includes(rule) || totals(text,s.name,s.aliases).some(n=>!allowed.includes(n))) errors.push(`${s.name}数量锁缺失或冲突：${rule}`)
  }
  return errors
}
