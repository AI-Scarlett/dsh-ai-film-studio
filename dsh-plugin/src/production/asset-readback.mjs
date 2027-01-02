// Variants are separate deliveries of a scene, not additional base assets.
import {scriptRows} from './dialogue-lines.mjs'

export const canon=s=>String(s??'').replace(/^@/u,'').replace(/^SC_/iu,'SCENE_')
export const base=id=>id.match(/^(?:SCENE|CHAR|PROP|ASSET)_\d+[A-Z]?/u)?.[0]??id
export const scene=id=>id.startsWith('SCENE_')
const period=/^SCENE_\d+_(DAY\d*|DAWN|DUSK|NIGHT|EVENING|MORNING|NOON|AFTERNOON|MIDNIGHT)(?:_|$)/u
export const variant=id=>id.match(period)?.[1]
export const variantId=id=>variant(id)?base(id)+'_'+variant(id):id
export function compatible(a,b){
  if(a===b)return true
  if(base(a)!==base(b))return false
  if(scene(a) && (a.startsWith(b+'_') || b.startsWith(a+'_')))return true
  if(variant(a) && variant(b))return variant(a)===variant(b)
  return a===base(a)||b===base(b)||scene(a) && !!(variant(a)||variant(b))
}

export function byTime(id,text){
  if(!scene(id)||variant(id))return variantId(id)
  const time=/凌晨|深夜|夜晚|夜景|雨夜|夜\s*\d|\bnight\b|\b0?[0-4]:[0-5]\d\s*am\b/iu.test(text)?'NIGHT':
    /清晨|黎明|破晓|晨光|晨曦|dawn/iu.test(text)?'DAWN':
    /黄昏|傍晚|dusk/iu.test(text)?'DUSK':/白天|日间|午后|daytime/iu.test(text)?'DAY':''
  return time?base(id)+'_'+time:id
}

export function readCoverage(reg,line){
  // Only the actual coverage record can attest success. Negative evidence
  // is sticky, even when a title or a later summary claims 100%.
  if(/^[- ]*资产回查：(?:通过|[^。\n]*(?<!未)全部建卡完成)，缺失实体：无(?:[。.]|$)/u.test(line))reg.evidence=true
  if(/^[- ]*资产回查：.*(?:缺失实体：(?!无(?:[。.]|$))|仍缺|尚缺|未登记实体：[^\s无]|未通过)/u.test(line))reg.negative=true
  if(/^[- ]*资产回查：(?:未通过|失败)/u.test(line))reg.negative=true
  if(/覆盖率\s*[:：]?\s*(?!100(?:\.0+)?%)\d+(?:\.\d+)?%/iu.test(line))reg.negative=true
  if(/\bcoverage_qc\b/iu.test(line))reg.qcBlock=true
  if(!reg.qcBlock)return
  for(const m of line.matchAll(/\bpassed\s*[:=：]\s*(true|false)\b/giu)){
    if(m[1].toLowerCase()==='true')reg.qcPass=true
    else reg.negative=true
  }
  if(/\bmissing_entities\s*[:=：]/iu.test(line)){
    if(/\bmissing_entities\s*[:=：]\s*\[\s*\]/iu.test(line))reg.qcEmpty=true
    else reg.negative=true
  }
  reg.evidence=reg.qcPass && reg.qcEmpty
}

// Use the formal register, not free prose in a self-review, as evidence.
// These are review leads for interaction nouns, never proof of completeness.
const objects=/筷子|竹筷|木筷|鼠标|汤碗|饭碗|瓷碗|茶杯|水杯|玻璃杯|纸巾盒|热敷袋|桌垫|毛巾|钥匙|雨伞|手电筒|遥控器|剪刀|钢笔|信封|钱包|公文包|行李箱|药瓶|眼镜盒|纸杯|水瓶|保温杯|扳手|螺丝刀|打火机|相机|录音笔|布包|警务终端|手持终端|对讲机|指示牌/gu
const noun=s=>s.replace(/竹筷|木筷/gu,'筷子').replace(/茶杯|玻璃杯|水杯/gu,'杯子').replace(/瓷碗|汤碗|饭碗/gu,'碗')
export function checkProps(reg,parsed){
  if(!reg.registry.length)return
  const table=noun(reg.registry.join('\n'))
  const seen=new Set()
  const declared=item=>{
    const key=noun(item).replace(/^.*的/u,'').trim()
    if(!key || /^(?:无|无新增|无道具|同上|同前|同场|—|无新增道具)$/u.test(key))return true
    // Allow a colour, owner or material qualifier around a matching name.
    if(table.includes(key))return true
    if(key.length<3)return false
    return table.includes(key.slice(-2)) || table.includes(key.slice(0,3)) ||
      /盘$/u.test(key) && table.includes('盘') && table.includes(key.slice(0,2))
  }
  function mark(item,where){
    const key=noun(item.match(objects)?.at(-1)??item)
    if(seen.has(key)||table.includes(key))return
    seen.add(key)
    reg.warn(where+' 交互物件「'+item+'」未在资产表找到，请核对辅助道具或登记别名')
  }
  const scan=(line,where)=>{
    for(const m of line.matchAll(objects)){
      const item=m[0],prefix=line.slice(Math.max(0,m.index-20),m.index)
      if(/(?:无|没有|禁止|不出现|不含|去掉)\s*$/u.test(prefix))continue
      if(/(?:举|撑|挥|持|端|握|夹|拿|拎|扶|递|碰|攥|取|放|推|接|压|按|提|伸|倒|掏|抬|【道具】)/u.test(prefix) ||
          /^(?:滚轮|放平|握在|拿起)/u.test(line.slice(m.index+item.length)))mark(item,where)
    }
  }
  for(const {raw,index} of scriptRows(parsed.visibleSource)){
    const list=raw.match(/^\s*【道具】\s*(.*)$/u)
    if(list){
      for(const word of list[1].replace(/[（(][^）)]*[）)]/gu,'').split(/[、；，,;]/u)){
        const item=word.trim()
        if(!declared(item))mark(item,'L'+(index+1))
      }
    }else if(/^\s*(?:△|动作[：:])/u.test(raw))scan(raw,'L'+(index+1))
  }
  for(const u of parsed.units)for(const phase of u.phases??[])
    scan(phase.body.replace(/「[^」]*」|“[^”]*”|"[^"]*"/gu,''),u.id)
}

// Compare only explicit, intrinsic body sides. Screen left/right depends
// on the camera and must not replace an actor's anatomical side.
export function checkBodySides(reg,units){
  const locks=new Map()
  const side=/(?:仅|只有|唯一位于)(?:自身)?([左右])(胸|耳|肩|臂|腿|手腕|眼|手背)/gu
  for(const row of reg.registry){
    const actor=row.match(/\bCHAR_\d+/u)?.[0]
    if(!actor)continue
    for(const [,direction,part] of row.matchAll(side))locks.set(actor+part,direction)
  }
  for(const u of units)for(const phase of u.phases??[]){
    let actor
    for(const m of phase.body.matchAll(/@CHAR_\d+|(?:仅|只有|唯一位于)(?:自身)?([左右])(胸|耳|肩|臂|腿|手腕|眼|手背)/gu)){
      if(m[0].startsWith('@')){actor=m[0].slice(1);continue}
      const locked=locks.get(actor+m[2])
      if(locked && locked!==m[1])reg.warn(u.id+' '+phase.start+'s '+actor+' 的'+m[1]+m[2]+'与资产单侧锁 '+locked+m[2]+' 不一致')
    }
  }
}

// A/B are local labels. Resolve only a unique explicit time in a scene card.
export function sceneAliases(visible){
  const candidates=new Map(),counts=new Map()
  for(const line of visible){
    const m=line.match(/^#{3,5}\s+@?(SC(?:ENE)?_\d+_[A-Z])(?:[｜|\s]+)(.+)$/u)
    if(!m)continue
    const id=canon(m[1]),times=[...new Set((m[2].match(/清晨|黎明|破晓|晨光|晨曦|黄昏|傍晚|白天|日间|午后|夜晚|深夜|夜景/gu)||[]).map(v=>byTime(id,v)))]
    if(candidates.has(id)||times.length!==1){candidates.set(id,null);continue}
    candidates.set(id,times[0])
    counts.set(times[0],1+(counts.get(times[0])||0))
  }
  return new Map([...candidates].filter(([,v])=>v && counts.get(v)===1))
}
