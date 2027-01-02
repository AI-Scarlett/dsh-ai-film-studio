import {validateEvents} from './event-contract.mjs'

// This parser is selected only for the independent task file, never by
// scanning a screenplay, a quoted prompt or the model's review appendix.
export function readEventSheet(text){
  const lines=text.trim().split(/\r?\n/u).map(s=>s.trim()).filter(Boolean)
  if(lines.shift()!=='# 剧情事件清单')throw Error('事件清单首行应为「# 剧情事件清单」')
  const events=[]
  const list=s=>s.split('、').map(v=>v.trim())
  const names={主体:'actor',对象:'object',反证:'exclude',前置:'after',单元:'units',场景:'scene',反应:'reaction'}
  for(const [i,line] of lines.entries()){
    const [id,type,anchors,...fields]=line.replace(/^-\s*/u,'').split('｜').map(s=>s.trim())
    const e={id,kind:type==='动作'?'action':type==='声音'?'sound':null,anchors:anchors?.split('＋').map(list)}
    const seen=new Set()
    for(const field of fields){
      const pair=field.split('＝').map(s=>s.trim())
      const [key,value]=pair
      const bad=()=>{throw Error('事件清单第 '+(i+1)+' 项字段无效或重复 '+key)}
      if(pair.length!==2||!value||seen.has(key))bad()
      seen.add(key)
      if(Object.hasOwn(names,key))e[names[key]]=list(value)
      else if(key==='成片窗'&&/^\d+(?:\.\d+)?[-–]\d+(?:\.\d+)?$/u.test(value))e.window=value.split(/[-–]/u).map(Number)
      else if(key==='声路'&&['后配','现场'].includes(value))e.route=value==='后配'?'post':'native'
      else bad()
    }
    events.push(e)
  }
  return {events:validateEvents(events)}
}
