import {sceneAliases} from './asset-readback.mjs'
import {nativeCoverage} from './coverage-appendix.mjs'
import {compareProjection} from './board-readback.mjs'
// Production evidence is separate from the format of the executable prompt.
// A partial prompt is valid input. Select full mode for a complete handoff,
// or infer it from a storyboard, asset register or production fields.
import {cameraLabels,missingCameraFields,readCameraTable,combinedTemperature} from './delivery-camera.mjs'
import {base,canon,scene,variant,variantId,byTime,compatible,readCoverage,checkProps,checkBodySides} from './asset-readback.mjs'
import {splitUnits} from './import-units.mjs'

const light={
  lighting_contrast:'(?:光影)?反差',
  light_quality:'(?:软硬)?光质',
  shadow_detail:'阴影(?:落点)?(?:与?补光)?|阴影与辅光',
}
const state={
  position_and_orientation:'位置(?:与?朝向)?|起',
  action_endpoint:'动作(?:接点|起点|终点|落点)|接',
  prop_state:'道具(?:状态)?',
  camera_inertia:'(?:运镜|镜头)?惯性',
}
const present=v=>typeof v==='string' && !!v.trim() && !/^(?:[-—–/]+|待补(?:充)?|待定|待确认|待核|未填写|未提供|未知|同上|略|未填|TBD|N\/A|null|undefined)$/iu.test(v.trim())
const clean=s=>s.replace(/[\x60*\\]/gu,'').trim()
const cells=s=>clean(s).replace(/^\||\|$/gu,'').split('|').map(c=>c.trim())
const rows=v=>Array.isArray(v)?v:[]
const asset=/\b(?:(?:SCENE|SC|CHAR|PROP|ASSET)_\d+[A-Z]?(?:_[\p{L}\p{N}_]+)?|BG_[\p{L}\p{N}_]+)/iu
const idOf=s=>canon(String(s??'').match(asset)?.[0])
function readFields(text,schema){
  const fields={}
  for(const [key,pattern] of Object.entries(schema)){
    const re=new RegExp('(?:^|[\\s；;｜|，、（：:])(?:'+key+'|'+pattern+')(?:[ \\t]*[：:=][ \\t]*|[ \\t]+)([^\\n｜|；;]*)','imu')
    fields[key]=text.match(re)?.[1]?.trim()
  }
  return fields
}
function readCamera(text){
  return combinedTemperature(readFields(text,{...cameraLabels,...light}))
}
function hasCameraData(camera){
  return [...Object.keys(cameraLabels),...Object.keys(light)].some(k=>camera?.[k]!=null && camera[k]!=='')
}
function inspectShot(reg,id,camera,states,scope='shotRows'){
  if(scope)reg[scope]++
  const inline=reg.inlineOptics?.has(id)
  let partial=false
  const fields=missingCameraFields(camera)
  if(fields.length){
    if(inline)partial=true
    else reg.warn(id+' 基础摄影 缺少或无效 '+fields.join('、'))
  }
  const check=(label,schema,data)=>{
    const missing=Object.keys(schema).filter(k=>!present(data?.[k]))
    if(inline && missing.length && label==='摄影光影'){partial=true;return}
    if(missing.length)reg.warn(id+' '+label+' 缺少 '+missing.join('、'))
  }
  check('摄影光影',light,camera)
  if(partial)reg.warn(id+' 正文有摄影与光影描述，结构化摄影表缺项或无效，请补齐并核对对焦主体')
  for(const [label,values] of Object.entries(states))check('状态继承 '+label,state,values)
}
function statesOf(text){
  const parts=[...text.matchAll(/(?:start_state|end_state|起始状态|结束状态|起幅状态|落幅状态)\s*[:：=]/giu)]
  if(!parts.length)return {'':readFields(text,state)}
  const out={start_state:{},end_state:{}}
  for(const [i,m] of parts.entries()){
    const key=/start|起始|起幅/iu.test(m[0])?'start_state':'end_state'
    out[key]=readFields(text.slice(m.index+m[0].length,parts[i+1]?.index),state)
  }
  return out
}
function addImage(reg,id,zh,en){
  if(!id)return
  const pair=reg.images.get(id)||{}
  en=en?.replace?.(/\b(?:SCENE|SC|PROP|CHAR|BG|ASSET)_\d+[\w_]*/giu,'')
  if(scene(id) && !variant(id)){
    const zhId=byTime(id,zh),enId=byTime(id,en)
    if(variant(zhId))reg.imageTimes.set(zhId,{...reg.imageTimes.get(zhId),zh:true})
    if(variant(enId))reg.imageTimes.set(enId,{...reg.imageTimes.get(enId),en:true})
  }
  if(present(zh) && /\p{Script=Han}/u.test(zh))pair.zh=true
  if(present(en) && /[a-z]{2}/iu.test(en))pair.en=true
  reg.images.set(id,pair)
}
function references(reg,prompt){
  // A binding header declares files. It cannot prove that the body used them.
  const body=String(prompt??'').replace(/^(?:绑定图\s|References\s*[@：:])[^\n]*/imu,'')
  for(const m of body.matchAll(/(?<![a-zA-Z0-9_.])@([\p{L}\p{N}_]+)/gu)){
    const id=canon(m[1])
    if(!/^(?:U\d+_|FRAME_|LAYOUT_|DETAIL_|VAR_|Image\d|Element\d)/iu.test(id))reg.used.add(id)
  }
}
function readTable(reg,headers,row){
  const find=re=>headers.findIndex(h=>re.test(h))
  const get=re=>row[find(re)]
  const idCol=find(/^(?:资产\s*(?:ID|编号|别名|名)|ID|别名|asset_id)$/iu)
  if((idCol>=0 && find(/类型|类别|层级|名称|材质|视觉|锚点/u)>=0) ||
      find(/^(?:名称|物件|道具名)$/u)>=0 && find(/场次|材质|状态/u)>=0)
    reg.registry.push(row.join(' '))
  const idValue=row[idCol]||''
  const id=idOf(idValue)||(idValue.startsWith('@')?canon(idValue):'')
  if(id){
    const zh=get(/中文|prompt_zh/iu),en=get(/英文|English|prompt_en/iu)
    if(zh!=null||en!=null)addImage(reg,id,zh,en)
    if(zh==null && en==null || find(/类型|类别|层级|名称|材质|视觉/u)>=0)reg.assets.add(id)
  }
  const locationField=get(/^(?:场景|scene_id|scene$)/iu)
  const location=reg.nativeIds?.get(locationField)||idOf(locationField)
  if(location && find(/主光|光源|色温|反差|光质|^(?:source|temperature|contrast|quality|shadow|key_light)$/iu)>=0){
    const missing=[['主光|光源',/主光|光源|^(?:source|key_light)$/iu],['色温',/色温|^(?:color_)?temperature$/iu],
      ['反差',/反差|^(?:lighting_)?contrast$/iu],['光质',/光质|^(?:light_)?quality$/iu],
      ['阴影',/阴影|^shadow(?:_detail)?$/iu]].filter(([,pattern])=>!present(get(pattern))).map(([label])=>label)
    if(missing.length)reg.warn(location+' 场景灯光登记表缺少 '+missing.join('、'))
    if(find(/叙事作用/u)>=0 && !present(get(/叙事作用/u)))reg.warn(location+' 灯光表缺少叙事作用')
    const key=idOf(get(/^(?:灯态|key|lighting_id)$/iu))
    if(key && base(key)!==base(location))reg.warn(location+' 灯态编号与场景不符 '+key)
    const lightId=key && base(key)===base(location)?key:/变体/u.test(locationField)?byTime(location,locationField):location
    reg.lights.push(lightId)
  }
  const shot=get(/^(?:镜号|镜头(?:编号|号|ID)?|shot_id)$/iu)?.match(/^(?:[SU]\d+|CLIP_\d+)\b/iu)?.[0]
  if(!shot)return
  // Costume, prop and voice ledgers can repeat a shot ID once per entry. They never
  // supply camera evidence. A missing camera row must still be reported.
  if(headers.length===7 && headers.join('|')==='镜号|档案 ID|登记方式|人物或持有人|09 状态|11 全镜起势|11 全镜落点')return
  if(headers.length===4 && headers.join('|')==='镜号|角色 ID|发言人|原句')return
  if(headers.length===4 && headers.join('|')==='镜号|合成图 ID|固定挂图名|来源主资产 ID')return
  if(/^U\d+/iu.test(shot) && !headers.some(h=>/景别|焦距|机位|摄影|状态继承/u.test(h)))return
  if(reg.nativeShots){
    if(reg.nativeShots.has(shot))reg.warn(shot+' 摄影表重复登记')
    reg.nativeShots.add(shot)
  }
  compareProjection(shot,headers,row,reg.names,reg.warn)
  const pairs=headers.map((h,i)=>h+'：'+(row[i]||'')).join('\n')
  const camera={...readFields(pairs,light),...readCameraTable(headers,row)}
  const column=find(/反差.*光质.*阴影/u)
  if(column>=0){
    const parts=(row[column]||'').split(/\s*\/\s*/u)
    const start=parts.findIndex(v=>/反差/u.test(v))
    for(const [i,k] of Object.keys(light).entries())camera[k]=start<0?undefined:parts[start+i]
  }
  const inheritance=get(/状态继承/u)
  inspectShot(reg,shot,camera,statesOf(inheritance??pairs))
  return shot
}
function markdown(reg,parsed){
  const checkedRows=new Set(),imageCards=new Set()
  let headers=null,current='',imageSection=false
  for(const raw of parsed.visible){
    const line=clean(raw)
    if(!line || /^#/u.test(line))reg.qcBlock=false
    if(!line.startsWith('|'))headers=null
    if(!line || line.startsWith('>'))continue
    if(line.startsWith('|')){
      const row=cells(line)
      if(!headers || /^(?:资产\s*ID|镜号|编号|场景\s*ID|场景变体|ID|层级|名称)$/iu.test(row[0]))headers=row
      else if(!/^:?-+/u.test(row[0]) && readTable(reg,headers,row))checkedRows.add(line)
      continue
    }
    if(/^#+\s/u.test(line)){
      if(/^#{1,2}\s/u.test(line))imageSection=/生图|资产提示词|双语|空景提示词/u.test(line)
      const entry=imageSection && reg.nativeIds && raw.match(/^#### .+?(?:（主资产[^）]*）)?\s+\x60([^\x60]+)\x60\s*$/u)
      current=entry?entry[1]:idOf(line)
      if(imageSection && current && !entry && /^#{3,4}\s+@?(?:CHAR|PROP|SCENE|SC)_/iu.test(line)){
        if(reg.nativeIds){
          reg.nativeIds.set(current,current)
          reg.assets.add(current)
        }else imageCards.add(current)
      }
      if(entry){
        reg.nativeIds.set(current,current)
        reg.assets.add(current)
      }
      continue
    }
    const alias=imageSection && reg.nativeIds?.has(current) && line.match(/^-\s*固定挂图名\s+@([\p{L}\p{N}_]+)$/u)?.[1]
    if(alias){
      reg.assets.delete(current)
      reg.nativeIds.set(current,canon(alias))
      current=canon(alias)
      reg.assets.add(current)
    }
    const card=imageSection && line.match(/^-\s*@?((?:SCENE|SC|PROP|CHAR)_\d+[A-Z]?(?:_[\p{L}\p{N}_]+)?)[｜|][^\n]*?中文[：:]\s*(.*?)\s*[｜|]\s*英文[：:]\s*(.+)$/u)
    if(card){
      const id=canon(card[1])
      imageCards.add(id)
      addImage(reg,id,card[2],card[3])
      continue
    }
    const lang=line.match(/^(?:-\s*)?(?:(\S+)\s+)?(中文|英文|English|CN|EN|ZH)(?:\s*(?:生图)?(?:提示词|(?:Image\s+)?Prompt))?\s*[：:]\s*(.*)$/iu)
    if(lang && (current || imageSection)){
      const id=idOf(lang[1])||current
      if(/中文|CN|ZH/iu.test(lang[2]))addImage(reg,id,lang[3])
      else addImage(reg,id,null,lang[3])
    }
    readCoverage(reg,line)
  }
  // A separate asset register is authoritative. Cards must not silently
  // repair a missing or mismatched entry in that register.
  if(!reg.assets.size)for(const id of imageCards)if(reg.images.has(id))reg.assets.add(id)
  reg.units=parsed.units.filter(u=>!u.postOnly).length
  for(const u of parsed.units){
    if(u.postOnly)continue
    const label=clean(u.header)
    const location=idOf(label)
    if(scene(location) && /清晨|深夜|夜\s*\d|黎明|黄昏|白天/u.test(label))
      reg.times.add(byTime(location,label))
    const board=clean(u.board||u.metadata||'')
    const markers=[...board.matchAll(/^\s*-\s*(S\d+)\s*[｜|]/gimu)]
    for(const [i,m] of markers.entries()){
      const text=board.slice(m.index,markers[i+1]?.index)
      inspectShot(reg,m[1],readCamera(text),statesOf(text))
    }
    // An inline table was already checked in the visible-row pass.
    if(!markers.length && !board.split('\n').some(line=>checkedRows.has(line.trim()))){
      const inline=u.prompt.split(/^(?:声音设计|音轨)[：:]/mu)[0].split('\n')
        .map(line=>line.replace(/^【(?:12\s*\+\s*3\s*)?摄影参数】/u,'摄影参数：'))
        .filter(line=>/^(?:摄影参数|【整体设定】|起幅状态|落幅状态)/u.test(line)).join('\n')
      const fields=board+'\n'+inline
      const camera=readCamera(fields)
      inspectShot(reg,u.id,camera,statesOf(fields),hasCameraData(camera)?'unitSpecs':null)
    }
    for(const id of u.slotIds||[])reg.used.add(canon(id))
    references(reg,u.prompt)
  }
}
function structured(reg,input){
  const doc={...input,...input.prompt_pack,...input.storyboard}
  const cameras=new Map(rows(doc.shot_camera_specs).map(x=>[x?.shot_id,x]))
  const segments=rows(doc.video_prompt_groups).flatMap(g=>rows(g?.segments))
  reg.units=rows(doc.units).length || rows(doc.video_prompt_groups).length
  const shots=rows(doc.shots).length?doc.shots:segments.length?segments:rows(doc.units)
  for(const s of shots){
    const id=s?.shot_id||s?.id||s?.unit_id
    const camera=cameras.get(id)??s?.camera??s?.camera_spec??s
    const states=s?.state_inheritance??s
    const isShot=shots===doc.shots || (shots===segments && s?.shot_id && !/^U\d+$/iu.test(id))
    const kind=isShot?'shotRows':hasCameraData(camera)?'unitSpecs':null
    inspectShot(reg,id||'未编号镜头',camera,{start_state:states?.start_state,end_state:states?.end_state},kind)
    cameras.delete(id)
  }
  for(const [id,camera] of cameras)inspectShot(reg,id||'未编号镜头',camera,{'':null})
  const assets=doc.asset_bible??doc.assets??doc
  for(const item of [...rows(assets),...rows(assets.a_tier_assets),...rows(assets.b_tier_extras),...rows(doc.asset_table)]){
    const id=canon(typeof item==='string'?item:item?.id||item?.asset_id||item?.alias)
    if(id)reg.assets.add(id)
    if(item?.prompt_zh||item?.prompt_en)addImage(reg,id,item.prompt_zh,item.prompt_en)
  }
  for(const row of rows(doc.image_prompts??doc.asset_prompts))
    addImage(reg,canon(row?.asset_id||row?.id),row?.prompt_zh??row?.zh,row?.prompt_en??row?.en)
  for(const l of rows(doc.scene_lighting??doc.scene_lighting_registry??assets.scene_lighting)){
    if(!l?.scene_id)continue
    const id=canon(l.scene_id)
    reg.lights.push(id)
    if(!present(l.key_light)||!present(l.color_temperature)||Object.keys(light).some(k=>!present(l[k])))
      reg.warn(id+' 场景灯光登记表缺少主光、色温或光影字段')
  }
  const qc=doc.coverage_qc??assets.coverage_qc
  reg.evidence=qc?.passed===true && Array.isArray(qc.missing_entities)
  reg.negative=qc?.passed===false || !!qc?.missing_entities?.length
  for(const s of new Set([...shots,...segments]))
    references(reg,s?.copy_prompt??s?.compiled_prompt??s?.prompt)
}
export function checkProductionSpec(input,parsed,warnings,full=false,native){
  const text=typeof input==='string'
  if(!input)return
  if(text){
    parsed??=splitUnits(input.split(/\r?\n/u))
    if(!full && !/(?:^#{1,6} .*?(?:资产(?:清单|登记|表)|场景灯光登记|状态继承|全案交付|光影连续性|分镜表|摄影设计)|^\|.*(?:资产\s*(?:ID|编号)|镜号.*(?:景别|焦距|光质|状态继承))|shot_size|focal_length|framing_must_include|camera_motion|lighting_contrast|light_quality|shadow_detail|position_and_orientation|action_endpoint|camera_inertia|prop_state|start_state|end_state|四字段状态继承|摄影\s*12\+3)/imu.test(parsed.visible.join('\n')))return
  }else if(!full){
    const fields=['shots','shot_camera_specs','a_tier_assets','asset_bible','assets','asset_table','coverage_qc','scene_lighting','image_prompts']
    if(![input,input.prompt_pack,input.storyboard].some(d=>d && fields.some(k=>k in Object(d))))return
  }
  const reg={assets:new Set(),used:new Set(),lights:[],images:new Map(),times:new Set(),imageTimes:new Map(),registry:[],units:0,shotRows:0,unitSpecs:0,warn:s=>warnings.push(s)}
  if(text){
    reg.names=new Set((parsed.script??[]).map(t=>t.speaker).filter(Boolean))
    for(const u of parsed.units)for(const [,name] of u.prompt.split('\n')[0].matchAll(/@CHAR_\d+_([\p{L}\p{N}]+)/gu))reg.names.add(name)
    if(native){
      reg.nativeIds=new Map()
      reg.nativeShots=new Set()
      reg.inlineOptics=new Set()
      for(const c of native){
        const text=(c.copy_prompt||c.prompt||'').replace(/镜头焦距：/gu,'；焦距：').replace(/；入画：/gu,'；必入画：')
        const camera=readCamera(text)
        if(!missingCameraFields(camera).length && Object.keys(light).every(k=>present(camera[k])))reg.inlineOptics.add(c.id)
      }
    }
    markdown(reg,parsed)
    const aliases=sceneAliases(parsed.visible)
    reg.lights=reg.lights.map(id=>aliases.get(id)||id)
    for(const [from,to] of aliases)if(reg.images.has(from)&&!reg.images.has(to))reg.images.set(to,reg.images.get(from))
    if(native){
      reg.units=native.length
      for(const c of native){
        if(!reg.nativeShots.has(c.id))reg.warn(c.id+(reg.inlineOptics.has(c.id)?' 正文有摄影与光影描述，待补逐镜摄影表与状态继承记录':' 缺少对应的逐镜摄影与状态继承记录'))
        references(reg,c.copy_prompt||c.prompt)
      }
      const ids=new Set(native.map(c=>c.id))
      for(const id of reg.nativeShots)if(!ids.has(id))reg.warn(id+' 摄影表无对应投喂正文')
    }
    checkBodySides(reg,parsed.units)
    checkProps(reg,{units:parsed.units,visibleSource:input.split(/\r?\n/u)})
  }
  else structured(reg,input)
  if(!reg.shotRows && !reg.unitSpecs && !reg.inlineOptics?.size)reg.warn('未读到基础摄影 12 项、逐镜光影 lighting_contrast、light_quality、shadow_detail 与四字段状态继承')
  const assets=[...reg.assets],used=[...reg.used],lights=[...reg.lights],images=[...reg.images.keys()]
  const missing=(ids,targets)=>ids.filter(id=>!targets.some(t=>compatible(id,t)))
  const textOnly=native?nativeCoverage(reg,input,native):[]
  // A T2V name in the actual prompt is textual use, never an uploaded image.
  const plain=parsed?.units?.filter(c=>!c.postOnly&&c.modality==='t2v')||[]
  const variantProof=[]
  if(plain.length){
    const lines=parsed.visible.join('\n')
    for(const card of lines.matchAll(/^### ((?:CHAR|PROP|SC(?:ENE)?)_\d+(?:_[A-Z]+)?)(?:｜([^\n]+))\n([^#]*)(?=^#|$)/gmu)){
      const original=canon(card[1]),id=base(original),label=card[2]?.trim()
      if(label?.length>=2&&plain.some(c=>c.prompt.includes(label)))textOnly.push(id)
      if(!scene(id))continue
      const periods=[['MORNING',/清晨|晨光|早晨/u,/morning|dawn/iu],['EVENING',/傍晚|暮色/u,/dusk|evening/iu],
        ['DAWN',/清晨|晨光|早晨|破晓|黎明/u,/morning|dawn/iu],['DUSK',/傍晚|暮色|黄昏/u,/dusk|evening/iu]]
      for(const [suffix,zh,en] of periods){
        const tagged=id+'_'+suffix
        if((!variant(original)||original===tagged)&&plain.some(c=>canon(c.editRecord?.light)===tagged&&zh.test(c.prompt))){
          textOnly.push(id)
          if(reg.images.get(original)?.zh&&reg.images.get(original)?.en&&zh.test(card[3])&&en.test(card[3]))variantProof.push(tagged)
        }
      }
    }
  }
  const coveredComponents=reg.coveredComponents||[]
  const represented=new Set([...textOnly,...coveredComponents.map(id=>reg.nativeIds.get(id))])
  const absent=missing(used,assets),unused=missing(assets,used).filter(id=>!represented.has(id))
  if(!assets.length)reg.warn('缺少可核对的资产登记表')
  if(absent.length)reg.warn('投喂正文引用未登记资产 '+absent.map(id=>'@'+id).join('、'))
  if(unused.length)reg.warn('资产表中未在投喂正文引用，请确认用途 '+unused.join('、'))
  if(!reg.evidence||reg.negative)reg.warn('资产覆盖率回溯缺失或未通过，请核对 coverage_qc 与 missing_entities')
  if(!lights.length)reg.warn('缺少场景灯光登记表')
  const baseAssets=new Set(assets.map(base))
  const sceneVariants=new Set([...assets,...used,...reg.times,...lights].filter(variant).map(variantId))
  const required=[...new Set([...assets,...sceneVariants])]
  const missingEvidence=(ids,targets)=>ids.filter(id=>!targets.some(t=>
    variant(id)?variantId(t)===variantId(id):compatible(id,t)))
  const missingLight=missingEvidence(required.filter(scene),lights)
  if(missingLight.length)reg.warn('场景灯光未登记 '+missingLight.join('、'))
  const bilingual=images.filter(id=>reg.images.get(id).zh && reg.images.get(id).en)
  const timedImages=[...reg.imageTimes].filter(([,v])=>v.zh&&v.en).map(([id])=>id)
  const missingPrompt=missingEvidence(required.filter(id=>!id.startsWith('BG_')),[...bilingual,...timedImages,...variantProof])
  if(missingPrompt.length||!images.length)reg.warn('缺少中英双语生图提示词 '+missingPrompt.join('、'))
  return {...(reg.inlineOptics?.size?{inlineOptics:reg.inlineOptics.size}:{}),units:reg.units,shotRows:reg.shotRows,unitSpecs:reg.unitSpecs,assets:assets.length,baseAssets:baseAssets.size,sceneVariants:sceneVariants.size,referenced:used.length,unregistered:absent,unused,...(textOnly.length?{textOnly}:{}),
    ...(coveredComponents.length?{coveredComponents,layoutSlots:reg.layoutSlots}:{}),lightingRows:lights.length,bilingual:bilingual.length,...(missingPrompt.length?{missingBilingual:missingPrompt}:{})}
}
