// Portable external delivery data. Render the same visible headers and
// tables consumed by the Markdown reader. Never trust a stored verdict.
export const deliverySchema='film-delivery/v1'
const requireValue=(ok,key)=>{if(!ok)throw Error(deliverySchema+' 字段无效 '+key)}
const string=v=>typeof v==='string' && !!v.trim()
const clock=value=>{
  const n=Math.round(value*1000)
  requireValue(Number.isFinite(value) && value>=0 && Number.isSafeInteger(n),'时码')
  return String(Math.floor(n/60000)).padStart(2,'0')+':'+String(Math.floor(n/1000)%60).padStart(2,'0')+'.'+String(n%1000).padStart(3,'0')
}
const range=pair=>{
  requireValue(Array.isArray(pair) && pair.length===2,'入出点')
  return pair.map(clock).join('–')
}
function table(lines,title,headers,rows){
  if(!rows.length)return
  lines.push('## '+title,'| '+headers.join(' | ')+' |','|'+headers.map(()=>'---').join('|')+'|')
  for(const row of rows){
    requireValue(row.every(v=>string(v) && !/[|\r\n]/u.test(v)),title)
    lines.push('| '+row.join(' | ')+' |')
  }
  lines.push('')
}

export function renderDelivery(doc){
  requireValue(doc?.schema===deliverySchema && Array.isArray(doc.units) && doc.units.length,'units')
  const lines=[doc.preamble||'','']
  table(lines,'场景灯光登记表',['场景 ID','灯态','主光','色温','反差','光质','阴影'],
    (doc.lights||[]).map(l=>[l.scene,l.key,l.source,l.temperature,l.contrast,l.quality,l.shadow]))
  lines.push('## 分镜与视频生成提示词','')
  for(const u of doc.units){
    requireValue(/^U\d+$/u.test(u.id) && Number.isFinite(u.durationSec) && u.durationSec>0 &&
      (/^[\w.-]+@[\w.-]+$/u.test(u.vendor) || u.vendor==='post-edit' && u.modality==='title_card') && /^[a-z0-9_]+$/u.test(u.modality||'') &&
      string(u.prompt) && !/^ {0,3}\x60{3}/mu.test(u.prompt),u.id||'单元')
    if(u.origin!=null)requireValue(/^S\d+(?:–S\d+)?$/u.test(u.origin),'origin')
    lines.push('### '+u.id+' ['+u.durationSec+'s] [vendor='+u.vendor+'] [modality='+u.modality+']'+(u.origin?' 原镜 '+u.origin:''),
      '- 成片取用 '+range(u.program),'- 剪辑依据：'+JSON.stringify({takes:u.takes,speech:u.speech,states:u.states,requiredMasks:u.requiredMasks,light:u.light,sourceVersion:u.sourceVersion}),
      u.metadata||'','\x60\x60\x60text',u.prompt,'\x60\x60\x60','')
  }
  table(lines,'后期遮罩与独立插入 post_masks',['任务ID','类型','单元','镜内','成片入出','区域','叠加内容','动作'],
    (doc.post_masks||[]).map(j=>[j.id,j.kind,j.unit,range(j.local),range(j.program),
      Array.isArray(j.region)?JSON.stringify(j.region):j.region,j.text,j.action]))
  return lines.join('\n')
}

// Portable JSON may carry a second, vendor-facing copy. Only a reversible
// substitution of the ordered upload aliases is accepted as that copy.
export function checkNativeRef(doc,failures){
  let checked=0,mediaPending=0
  for(const u of doc.units){
    if(!Object.hasOwn(u,'nativeRef'))continue
    const ref=u.nativeRef
    const error=reason=>failures.push(u.id+' nativeRef '+reason)
    if(!string(ref?.prompt)||!Array.isArray(ref.references)){error('缺少正文或有序引用表');continue}
    checked++
    const [head,...lines]=u.prompt.split('\n')
    const bound=/^(?:绑定图 |References @)/u.test(head)
    const ids=bound?[...head.matchAll(/@([\p{L}\p{N}_]+)/gu)].map(m=>m[1]):[]
    const refs=ref.references
    if(ids.length!==refs.length||new Set(ids).size!==ids.length ||
      refs.some((r,i)=>r?.alias!==ids[i] || !['Image '+(i+1),'[Image '+(i+1)+']'].includes(r?.slot))){
      error('绑定顺序、别名或 Image 槽位不一致');continue
    }
    mediaPending+=refs.filter(r=>!r.media).length
    const slots=new Map(refs.map(r=>[r.alias,r.slot]))
    const expected=(bound?lines.join('\n'):u.prompt).replace(/@([\p{L}\p{N}_]+)/gu,(raw,id)=>slots.get(id)??raw)
    if(expected.trim()!==ref.prompt.trim())error('原生投喂与绑定稿不一致，请核对发言人、原句、时窗和画面')
  }
  return checked?{checked,mediaPending}:undefined
}

// A legacy unit export has no authoritative screenplay or editorial handles.
// Never fabricate either or import its claimed vendor limits or QC verdict.
export function importCase(input){
  requireValue(Array.isArray(input.units)&&input.units.length,'units')
  const units=input.units.map(r=>{
    requireValue(r && string(r.uid) && Array.isArray(r.aliases) && Array.isArray(r.dialogue) && Array.isArray(r.segments),'单元结构')
    const shots=r.origin_shots
    requireValue(Array.isArray(shots)&&shots.length>0&&shots.every(s=>/^S\d+$/u.test(s)),'origin_shots')
    const origin=shots.length===1?shots[0]:shots.length===2?shots.join('–'):undefined
    return {id:r.uid,durationSec:r.dur,program:[r.start,r.end],origin,prompt:r.prompt,
      vendor:input.vendor?.profile,modality:input.project?.mode}
  })
  return {schema:deliverySchema,units}
}
export function checkCase(input,clips,failures){
  const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<.0005
  if(!near(input.total_sec,clips.at(-1)?.endSec))failures.push('单元 JSON 总时长与时码不符')
  for(const [i,r] of input.units.entries()){
    const c=clips[i],id=r.uid
    if(!c || c.id!==id){failures.push(id+' 单元缺失或顺序不符');continue}
    const refs=c.prompt.split('\n')[0].match(/@[\p{L}\p{N}_]+/gu)||[]
    if(refs.length!==r.aliases.length||refs.some((a,j)=>a!==r.aliases[j]?.alias))failures.push(id+' JSON 绑定顺序与投喂不符')
    if(c.phases.length!==r.segments.length||r.segments.some((s,j)=>!near(s?.t0,c.phases[j].start)||!near(s?.t1,c.phases[j].end)||!r.origin_shots.includes(s.shot)))
      failures.push(id+' JSON 分段与动作窗或来源不符')
    if(r.dialogue.length!==c.speechWindows.length||r.dialogue.length!==c.turns.length)
      failures.push(id+' JSON 发言数、投喂或逐句发声窗不一致')
    for(const [j,d] of r.dialogue.entries()){
      const w=c.speechWindows[j],t=c.turns[j]
      if(!w||!t||!['on','vo','sync'].includes(d?.mode)||d.speaker!==t.speaker||d.text!==w.text||
         (d.mode==='vo')!==!!w.voiceOver||!near(d.t0,w.start)||!near(d.t1,w.end)||!r.origin_shots.includes(d.shot))
        failures.push(id+' JSON 第'+(j+1)+'句与投喂的台词、声源、来源或时窗不符')
    }
  }
}
