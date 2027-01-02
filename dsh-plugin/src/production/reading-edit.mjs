// Human-facing edit notes. Reserved separators in quoted text are escaped
// reversibly. Reject malformed values instead of silently losing evidence.
const stateNames={identity:'身份',holder:'持有人',count:'数量',position:'位置',light:'灯光',condition:'状态'}
const routes={sync:'同步',bridge:'跨切',post:'后配'}
const encode=x=>typeof x==='string' && x.trim() && !/[\r\n]/u.test(x)?
  x.trim().replaceAll('&','&amp;').replaceAll('｜','&#65372;').replaceAll('→','&#8594;').replaceAll('<','&lt;').replaceAll('`','&#96;'):'〔无效〕'
const decode=x=>x.replaceAll('&#65372;','｜').replaceAll('&#8594;','→').replaceAll('&lt;','<').replaceAll('&#96;','`').replaceAll('&amp;','&')
const number=x=>Number.isFinite(x)?String(x):'〔无效〕'
const span=x=>Array.isArray(x)&&x.length===2?x.map(number).join('–')+'秒':'〔无效〕'
const keyed=(names,v)=>Object.keys(names).find(k=>names[k]===v)
const list=x=>x===undefined?[]:Array.isArray(x)?x:[null]
export const renderDub=pair=>'- 后期对白任务：'+pair.map(encode).join(' ｜ ')
export const readDub=text=>text.split(' ｜ ').map(decode)

export function editNotes(r){
  const lines=[]
  const add=(label,...parts)=>lines.push('- '+label+'：'+parts.join(' ｜ '))
  if(r.sourceVersion!==undefined)add('剪辑版本',encode(r.sourceVersion))
  if(r.takes!==undefined)add('素材内取用',list(r.takes).map(span).join('、'))
  if(r.light!==undefined)add('灯态编号',encode(r.light))
  for(const item of list(r.requiredMasks))add('遮罩任务',encode(item))
  for(const row of list(r.speech)){
    const {line,route,source,program,speaker,text,reason}=row||{}
    const parts=[number(line),routes[route]||'〔无效〕']
    if(source!=null || route!=='post')parts.push('素材 '+span(source))
    parts.push('成片 '+span(program))
    for(const [k,v] of Object.entries({发声人:speaker,原词:text,依据:reason}))if(v!=null)parts.push(k+' '+encode(v))
    add('逐句声音',...parts)
  }
  for(const row of list(r.states)){
    const {id,track,before,after,delta,reason}=row||{}
    const parts=[encode(id)]
    if(track!=null)parts.push('时间线 '+encode(track))
    for(const key of new Set([...Object.keys(before||{}),...Object.keys(after||{})])){
      const format=key==='count'?number:encode
      parts.push((stateNames[key]||'〔无效〕')+' '+format(before?.[key])+' → '+format(after?.[key]))
    }
    if(delta!=null)parts.push('增减 '+number(delta))
    if(reason!=null)parts.push('依据 '+encode(reason))
    add('跨镜状态',...parts)
  }
  return lines
}

export function readNotes(header,record,fail){
  const keys={剪辑版本:'sourceVersion',灯态编号:'light',遮罩任务:'requiredMasks',逐句声音:'speech',跨镜状态:'states'}
  const original=new Set(Object.keys(record))
  for(const raw of header.split(/\r?\n/u)){
    const m=raw.match(/^\s*-\s*(剪辑版本|灯态编号|遮罩任务|逐句声音|跨镜状态)\s*[：:]\s*(.*)$/u)
    if(!m)continue
    const [,label,value]=m,key=keys[label],parts=value.split(/\s*｜\s*/u)
    const invalid=()=>fail(label+' 重复或格式无效')
    if(original.has(key)||value.includes('〔无效〕')||parts.some(x=>!x.trim())){invalid();continue}
    if(['light','sourceVersion'].includes(key)){
      if(parts.length!==1||Object.hasOwn(record,key))invalid()
      else record[key]=decode(value)
      continue
    }
    const rows=record[key]??=[]
    if(key==='requiredMasks'){rows.push(decode(value));continue}
    const state=key==='states'
    const row=state?{id:decode(parts.shift()),before:{},after:{}}:{line:Number(parts.shift()),route:keyed(routes,parts.shift())}
    const labels=state?{时间线:'track',增减:'delta',依据:'reason'}:{素材:'source',成片:'program',发声人:'speaker',原词:'text',依据:'reason'}
    const seen=new Set()
    for(const part of parts){
      const [,name,v]=part.match(/^(\S+)\s+(.+)$/u)||[]
      if(!v||seen.has(name)){invalid();continue}
      seen.add(name)
      const field=state&&keyed(stateNames,name)
      if(field){
        const pair=v.split(/\s*→\s*/u)
        if(pair.length!==2||pair.some(s=>!s)){invalid();continue}
        const parse=field==='count'?Number:decode
        row.before[field]=parse(pair[0])
        row.after[field]=parse(pair[1])
      }else if(!Object.hasOwn(labels,name))invalid()
      else if(name==='素材'||name==='成片'){
        const range=v.match(/^(\d+(?:\.\d+)?)\s*[-–至]\s*(\d+(?:\.\d+)?)秒$/u)
        if(!range)invalid()
        else row[labels[name]]=range.slice(1).map(Number)
      }else row[labels[name]]=name==='增减'?Number(v):decode(v)
    }
    rows.push(row)
  }
}
