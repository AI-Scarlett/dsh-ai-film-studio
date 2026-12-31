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
      /^[\w.-]+@[\w.-]+$/u.test(u.vendor) && /^[a-z0-9_]+$/u.test(u.modality||'') &&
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
