// Twelve required photography decisions. Do not infer any from a unit's
// video prompt or a neighbouring shot. Lighting continuity has its own checks.
import {lightSource,temperature} from './lighting.mjs'

export const cameraLabels={
  shot_size:'景别',
  focal_length:'焦距|焦段',
  aperture:'光圈',
  camera_height:'机高|机位高度|摄影机高度',
  camera_angle:'角度|拍摄角度|机位角度|angle',
  composition:'构图',
  framing_must_include:'必入画|入画必含|必须入画|入画范围|必含',
  focus_target:'焦点|对焦(?:主体|目标)?|focus_point',
  depth_of_field:'景深',
  lighting:'主光(?:方向)?|光向|光源(?:方向)?|光源及方向|灯光|light_source|lighting\\.key_light',
  color_temperature:'色温(?:冷暖)?|冷暖|white_balance',
  camera_motion:'运镜|镜头运动|主运镜|camera_motion\\.primary',
}
const value=v=>typeof v==='string' && v.trim() && !/^(?:具体对焦主体|景深和清晰范围|必须入画的接触点|色温或冷暖|拍摄角度|光源与方向|构图|相对高度|自动|待补(?:充)?|待确认|待定|待核|未填|未提供|未知|默认|同上|略|无|不详|[-—–/…]+|TBD|N\/?A|null|undefined)[。.]?$/iu.test(v.trim())
const kelvin=/(?<![\d.])[1-9]\d{2,4}\s*(?:K(?:elvin)?|开尔文)(?![a-z])/iu
const tone=/暖|冷|中性|日光平衡|warm|cool|cold|neutral|daylight/iu
const hasTemperature=v=>value(v) && (kelvin.test(v)||tone.test(v))

export function missingCameraFields(raw){
  const c=raw??{}
  const normalized={...c,camera_angle:c.camera_angle??c.angle,focus_target:c.focus_target??c.focus_point,
    lighting:lightSource(c),color_temperature:temperature(c),
    camera_motion:typeof c.camera_motion==='string'?c.camera_motion:c.camera_motion?.primary}
  return Object.keys(cameraLabels).filter(key=>{
    const v=normalized[key]
    if(key==='framing_must_include' && Array.isArray(v))return !v.length || !v.every(value)
    if(!value(v))return true
    if(key==='focal_length')return !/(?<![-−.\d])(?:[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*)\s*(?:mm|毫米)/iu.test(v)
    if(key==='aperture')return !/f\s*\/\s*(?:[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*)/iu.test(v)
    if(key==='color_temperature')return !hasTemperature(v)
    if(key==='lighting'){
      const source=v.replace(new RegExp(kelvin,'giu'),'').replace(/[+，、\s/]/gu,'')
      return !value(source) || /^(?:偏?[冷暖]|中性|warm|cool|cold|neutral)$/iu.test(source)
    }
    return false
  })
}

// Some external Markdown tables combine subfields in a single cell.
// Split only according to the header. In particular the slash in f/2.8
// is an aperture, and a missing subfield must not shift later columns.
const byLabel=Object.entries(cameraLabels).map(([key,alias])=>[key,new RegExp('^(?:'+key+'|'+alias+')$','iu')])
const keyOf=label=>byLabel.find(([,re])=>re.test(label.trim()))?.[0]
function framingCell(out,text){
  const parts=text.split(/[；;]/u).map(s=>s.trim())
  for(const [i,part] of parts.entries()){
    const frame=part.match(/^(?:必入画|入画必含|必须入画|必含)[：:\s]*(.*)$/u)
    const focus=part.match(/^(?:对焦(?:于|主体|目标)?|焦点(?:在|落在)?|聚焦(?:于)?)[：:\s]*(.*)$/u)
    if(frame)out.framing_must_include=frame[1]
    if(focus)out.focus_target=focus[1]
    if(/景深/u.test(part))out.depth_of_field=part.replace(/^景深[：:\s]*/u,'')
    if(!i && !frame && !focus && !/景深/u.test(part))out.composition=part
  }
}
// In a combined framing cell, the focus may come first. Accept explicit
// subject placement from that row's projection cell only. A gaze or a
// world-space camera position alone cannot establish a composition.
function projection(text){
  return text?.split(/[，,。；;：:]/u).find(part=>
    !/目光|视线|看向|望向|朝向|机位|镜头/u.test(part) &&
    /[\p{L}\p{N}）)](?:居|位于|落在|在|占)?画面?[左中右]|画面?[左中右][（(][^）)]+[）)]/u.test(part))
}
export function readCameraTable(headers,row){
  const out={}
  for(const [i,header] of headers.entries()){
    const cell=row[i]??''
    const keys=header.split(/[／/]/u).map(keyOf)
    if(keys.length===1){
      if(keys[0])out[keys[0]]=cell
      continue
    }
    const parts=cell.split(/(?<![fF])[／/]/u).map(p=>p.trim())
    if(keys.includes('composition') && (parts.length===1 || /[；;]/u.test(cell))){
      framingCell(out,cell)
      if(!out.composition){
        const column=headers.findIndex(h=>/屏幕投影|画面位置|画面落位/u.test(h))
        out.composition=projection(row[column])
      }
    }else if(keys[0]==='lighting' && keys[1]==='color_temperature'){
      out.lighting=parts[0]
      const joined=parts.length<keys.length && (parts.length===1 || /反差|对比/u.test(parts[1]))
      out.color_temperature=joined?parts[0]:parts[1]
    }else{
      for(const [j,k] of keys.entries())if(k)out[k]=parts[j]
    }
  }
  return combinedTemperature(out)
}
export function combinedTemperature(fields){
  // Some unit sheets give the temperature beside the lamp in "lighting".
  // Preserve an explicitly empty color_temperature so it still gets flagged.
  if(fields.color_temperature==null && hasTemperature(fields.lighting))fields.color_temperature=fields.lighting
  return fields
}
