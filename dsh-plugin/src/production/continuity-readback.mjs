import {canon,base,variant,variantId,sceneAliases} from './asset-readback.mjs'

const named=v=>typeof v==='string' && !!v.trim()
const fields=['identity','holder','count','position','light','condition']
function validState(v){
  return v && typeof v==='object' && !Array.isArray(v) && Object.keys(v).length &&
    Object.entries(v).every(([k,x])=>fields.includes(k) && (k==='count'?Number.isSafeInteger(x) && x>=0:named(x)))
}

// Only a ledger explicitly referring to the same asset and story track can
// prove a contradiction across cuts. Unseen motion is not evidence of one.
function trackStates(u,history,fail,review){
  const seen=new Set()
  for(const row of u.editRecord?.states||[]){
    if(!named(row?.id) || !validState(row.before) || !validState(row.after) ||
       fields.some(k=>Object.hasOwn(row.before,k)!==Object.hasOwn(row.after,k)) ||
       row.track!=null && !named(row.track) || row.delta!=null && (!Number.isSafeInteger(row.delta) || row.before.count==null)){
      fail('state_schema','状态台账须有编号、相同的起止字段和有效数量')
      continue
    }
    const {id,track='main',before,after,delta=0,reason}=row
    if([before,after].some(s=>/^(?:向[内外])?(?:敞开|关闭|开启|打开|紧闭|半开|虚掩|闭合)(?:状态)?$/u.test(s.holder)))
      fail('state_holder',id+' 请将开合状态写入 condition，holder 只登记持有人')
    const key=JSON.stringify([track,id])
    if(seen.has(key)){fail('state_duplicate',id+' 同一时间线重复登记');continue}
    seen.add(key)
    const prev=history.get(key)
    for(const k of fields){
      if(before[k]===undefined)continue
      if(prev?.[k] && prev[k].value!==before[k])
        fail('state_conflict',id+' '+k+' 与 '+prev[k].unit+' 落点冲突，'+prev[k].value+' → '+before[k])
      if(before[k]===after[k])continue
      if(k==='identity')fail('identity_conflict',id+' 同一实体的身份发生变化')
      else if(!named(reason))review('state_reason',id+' '+k+' 变化缺交接、动作或灯态依据')
    }
    if(after.count===0 && named(after.holder) && !/^(?:无|空|无人|none)$/iu.test(after.holder))
      review('empty_holder',id+' 数量归零仍有持有人，请区分库存与实体转手')
    if(before.count!==undefined && before.count+delta!==after.count)
      fail('state_balance',id+' 数量不守恒，期初 '+before.count+'，增减 '+delta+'，期末 '+after.count)
    const next={...prev}
    for(const [k,value] of Object.entries(after))next[k]={unit:u.id,value}
    history.set(key,next)
  }
}

const numeral=s=>/^\d+$/u.test(s)?Number(s):'零一二三四五六七八九十'.indexOf(s.replace('两','二'))
const cells=line=>line.replace(/[\x60*\\]/gu,'').trim().slice(1,-1).split('|').map(x=>x.trim())
const alias=s=>canon(s?.match(/(?:SCENE|SC|CHAR|PROP)_\d+(?:_[\p{L}\p{N}_]+)?/u)?.[0])
export function checkContinuity({units,visible}){
  const variants=sceneAliases(visible)
  const states=new Map(),lights=new Map(),sizes=new Set(),totals=new Map()
  const observations=[]
  const note=(code,message,line,evidence,severity='review',unit)=>observations.push({code,message,line,evidence:evidence.slice(0,500),severity,unit})
  let head
  for(const [index,line] of visible.entries()){
    if(!line.trim().startsWith('|')){head=null;continue}
    const row=cells(line)
    if(!head){head=row;continue}
    if(/^:?-+/u.test(row[0]))continue
    const get=re=>row[head.findIndex(col=>re.test(col))]
    const location=alias(get(/^(?:场景|scene_id|scene$)/iu))
    const light=get(/主光|光源|^(?:source|key_light)$/iu)
    if(location && light){
      const key=get(/^(?:灯态(?:键)?(?:\s*[（(]light[)）])?|光照变体|lighting_id|key)$/iu)||''
      const target=variants.get(location)||variantId(location)
      if(!lights.has(target))lights.set(target,[])
      const entries=lights.get(target)
      if(entries.some(e=>e.key===key && e.light!==light))
        note('light_variant',location+' 同一场景键有多组主光，请分配灯态编号及适用镜号',index+1,light)
      entries.push({key,light,line:index+1,temp:get(/色温|temperature/iu)})
    }
    const id=alias(row[0])
    if(id.startsWith('CHAR_') && /手部/u.test(line) &&
      /(?:用|戴|穿)[^，。；]{1,20}[，；][^，；]{2,18}(?:用|戴|穿)/u.test(line))
      note('identity_mix',id+' 局部资产可能同时描述多个角色，请逐人核对指甲、饰物和袖口',index+1,row.slice(0,4).join(' ').slice(0,150))
    if(id.startsWith('PROP_') && /(?:高|长|宽|直径|尺寸)[约为 ]*[\d零一二三四五六七八九十]+(?:公分|厘米|毫米|cm|mm)/iu.test(line))
      sizes.add(id.split('_').slice(0,2).join('_'))
  }
  let stateRows=0
  for(const u of units){
    const add=(code,message,severity='review',evidence=u.header)=>note(code,message,u.headerLine,evidence,severity,u.id)
    if(u.postOnly){
      if(/(?:^绑定图\s+@|\[Image\s+\d+\]|视频生成请求|^References @)/mu.test(u.prompt)||u.slotIds?.length)
        add('post_conflict','后期卡含生成绑定或请求，须按生成单元核验','blocker')
      continue
    }
    const ledger=u.metadata.split('\n').find(line=>/(?:剪辑依据|跨镜状态)[：:]/u.test(line))
    trackStates(u,states,(c,m)=>add(c,m,'blocker',ledger),add)
    stateRows+=u.editRecord?.states?.length||0
    const binding=u.prompt.split('\n')[0]
    const tag=u.editRecord?.light
    const byKey=tag?[...lights].filter(([,rows])=>rows.some(r=>canon(r.key)===canon(tag))):[]
    const scene=alias(binding.match(/@SC(?:ENE)?_\d+[\p{L}\p{N}_]*/u)?.[0]||
      u.slotIds?.find(id=>/^SC(?:ENE)?_\d+/u.test(id)))||
      (u.modality==='t2v' && byKey.length===1?byKey[0][0]:'')
    const records=lights.get(variantId(scene))||lights.get(base(scene))||[]
    const selected=tag?records.filter(r=>canon(r.key)===canon(tag)):records
    const declared=canon(tag)
    if(variant(declared)&&variant(scene)&&variantId(declared)!==variantId(scene))
      add('light_mismatch',scene+' 挂图时段与灯态 '+tag+' 不符','blocker')
    if(visible.some(line=>line.startsWith('> 全量包阅读版')) && tag && !selected.length && records.length && records.every(r=>r.key)){
      add('light_missing',scene+' 灯态编号没有登记 '+tag+'，可用 '+records.map(r=>r.key).join('、'),'blocker')
    }else if(tag && !selected.length)add('light_unknown',scene+' 灯态编号没有登记 '+tag)
    if(!tag && records.length>1 && records.every(e=>e.key))add('light_pending',scene+' 缺适用灯态编号')
    if(selected.length===1){
      const ref=selected[0],current=u.metadata.match(/主光[：:=]\s*([^\n｜]+)/u)?.[1]||''
      const temp=u.metadata.match(/色温[：:=]\s*(\d{3,5})K/iu)?.[1]
      const flip=(a,b)=>a&&b&&a!==b
      const direction=re=>flip(ref.light.match(re)?.[0],current.match(re)?.[0])
      const changed=direction(/[左右]/u)||direction(/[逆顺]光/u)
      if(changed && !/反打|反向机位|换机位|调光依据|光向变化依据/u.test(u.metadata))
        add('light_direction','主光方向待核，灯表 L'+ref.line+' '+ref.light+' '+(ref.temp||'')+'，本镜 '+current+(temp?' '+temp+'K':'')+'。请核对机位与光源')
    }
    const source=u.prompt.match(/主光[：:]\s*([^，；。｜\n]+)/u)?.[1]||''
    if(selected.length===1 && /无[^；。]{0,6}灯泡/u.test(selected[0].light) &&
       /灯泡/u.test(source) && !/无|未亮|熄灭/u.test(source))
      add('light_continuity',scene+' 主光与灯光表 L'+selected[0].line+' 疑似冲突','review',selected[0].light+' / '+source)
    const actions=u.phases.map(p=>p.body).join('\n')
    if(/白炽灯/u.test(source) && /卤素灯/u.test(actions) || /卤素灯/u.test(source) && /白炽灯/u.test(actions))
      add('light_type','主光与动作分别提及白炽灯和卤素灯，请核实是否同一光源','review',source)
    for(const [,id] of actions.matchAll(/[大小]一号[^，。\n]{0,10}@(PROP_\d+)/gu)){
      if(sizes.has(id))add('prop_size',id+' 已登记尺寸，动作出现不同规格，请核对变体')
    }
    // Natural-language quantities only prompt review. Keep the object,
    // classifier and sequence together, without treating a family subtotal
    // or a flashback as a fresh opening balance.
    const prop=[...binding.matchAll(/@(PROP_\d+)/gu)].map(m=>m[1])
    for(const [,text] of u.metadata.matchAll(/道具状态[：:]\s*([^｜|\n]+)/gu)){
      const total=text.match(/^共\s*(\d+|[一二两三四五六七八九十])([只件个张条枚本])/u)
      if(total && prop.length===1)totals.set(prop[0]+total[2],{n:numeral(total[1]),id:u.id})
      const sale=text.match(/(?:带走|卖出|取走|拿走)(\d+|[一二两三四五六七八九十])([只件个张条枚本])，(?:摊余|剩余|还剩|余)(\d+|[零一二两三四五六七八九十])\2/u)
      if(sale)for(const id of prop){
        const opening=totals.get(id+sale[2])
        if(opening && numeral(sale[1])+numeral(sale[3])>opening.n)
          add('stock_review',id+' 带走与余量之和超过 '+opening.id+' 登记的 '+opening.n+sale[2]+'，请核实补货或数量','review',text)
      }
    }
  }
  return {stateRows,unitsWithStates:units.filter(u=>u.editRecord?.states?.length).length,lightKeys:lights.size,observations}
}
