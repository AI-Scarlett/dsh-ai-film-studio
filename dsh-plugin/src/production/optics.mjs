// Camera geometry belongs to photography, not to the downstream prose writer.
const value=x=>Array.isArray(x)?x.filter(Boolean).join('、'):typeof x==='string'||typeof x==='number'?String(x).trim():''
export function opticsErrors(row={}) {
  const errors=[], lens=value(row.focal_length), iris=value(row.aperture), move=value(row.camera_motion?.primary)
  const mm=Number(lens.match(/(\d+(?:\.\d+)?)\s*(?:mm|毫米)/iu)?.[1])
  if(!(mm>0) && !/微距|macro/iu.test(lens)) errors.push('焦段需给出正数毫米值或明确微距意图')
  if(/广角|wide.angle/iu.test(lens) && /长焦|telephoto/iu.test(lens)) errors.push('同一焦段不能同时标广角和长焦')
  const equivalent=Number(row.full_frame_equivalent_mm) || (row.sensor_format && !/全画幅|full.frame/i.test(row.sensor_format)?0:mm)
  if(equivalent && ((equivalent<=35 && /长焦|telephoto/iu.test(lens)) || (equivalent>=70 && /广角|wide.angle/iu.test(lens)))) errors.push('全画幅等效焦段与镜头类别矛盾，请核对画幅和标注')
  if(!/^f\s*\/\s*\d+(?:\.\d+)?$/iu.test(iris) || !(Number(iris.split('/')[1])>0)) errors.push('需提供有效光圈，例如 f/2.8')
  for(const [key,name] of [['camera_height','机位高度'],['camera_angle','拍摄角度'],['framing_must_include','入画范围']]) if(!value(row[key]) || /^(?:未知|待定|待确认|同上)$/u.test(value(row[key])))errors.push(`缺少${name}`)
  if(!move) errors.push('缺少主运镜')
  const anchor=value(row.spatial_lock?.camera_anchor || row.camera_anchor)
  if(!anchor || /^(?:(?:摄影机|相机|机位)?(?:位于|在)?(?:画面)?(?:左|右|侧|正|斜|前|后|上|下)+[方侧边]?)(?:[，,。 ]|$)/u.test(anchor)) errors.push('机位缺具体参照物：不能只写左侧、右侧或正前方')
  else if(/侧方|侧前方|侧后方|侧上方|侧面|侧拍/u.test(anchor) && !/左|右|东|南|西|北|钟点|点钟/u.test(anchor)) errors.push('侧拍需锁定左侧或右侧，注明以谁或哪一地标为准')
  const motion=[move,row.camera_motion?.secondary,row.camera_motion?.description,row.camera_motion?.path,row.camera].map(value).join(' ')
    .replace(/(?:不|禁止|无|勿|避免|不得)(?:做|用|进行)?(?:推进|前推|推近|环绕|拉远|横移|跟拍)/gu,'')
  if(/固定|static|locked.off/iu.test(motion) && /推进|前推|推近|环绕|拉远|横移|dolly|orbit|tracking/iu.test(motion)) errors.push('固定机位与移动摄影冲突，明确运动方式或拆镜')
  if(/(?:环绕|orbit).{0,12}(?:[4-9]\d\d|\d{4,})\s*(?:度|°)/iu.test(motion) && !row.camera_motion?.path) errors.push('多圈环绕须交代路径、速度、越轴过渡和终点')
  return errors
}
export function opticsSlate(row,lock) {
  return [['焦段',row?.focal_length],['光圈',row?.aperture],['机位',[lock?.camera_anchor,lock?.camera_facing,row?.camera_height,row?.camera_angle,row?.shot_size].map(value).filter(Boolean).join('，')],['入画',row?.framing_must_include],['运镜',[row?.camera_motion?.primary,row?.camera_motion?.secondary,row?.camera_motion?.path].map(value).filter(Boolean).join('，')]].map(([k,v])=>`${k}：${value(v)||'待摄影确认'}`).join('\n')
}

// The clipboard payload must stand on its own. Never use film stock or an
// arbitrary lens default to fill an absent DP measurement.
export function cameraInstructions(o={},lock={},lang='zh') {
  const en=lang==='en', parts=[], add=(key,v)=>{
    const s=value(v);if(!s || /待确认|待核|同上|见备注|未知|待定/u.test(s))return
    const text=key+(en?': ':'：')+s
    if(!parts.includes(text))parts.push(text)
  }
  add(en?'Lens':'镜头焦距',o.focal_length);add(en?'Aperture':'光圈',o.aperture)
  add(en?'Shot size':'景别',o.shot_size);add(en?'Height':'机高',o.camera_height);add(en?'Angle':'角度',o.camera_angle)
  add(en?'Camera position':'机位',lock.camera_anchor || o.camera_anchor);add(en?'Facing':'朝向',lock.camera_facing || o.camera_facing)
  add(en?'Focus':'对焦',o.focus_target || o.focus_point);add(en?'Depth of field':'景深',o.depth_of_field)
  add(en?'Light source':'光源',o.light_source)
  add(en?'Color temperature':'色温',o.color_temperature || o.white_balance)
  add(en?'Keep in frame':'入画',o.framing_must_include);add(en?'Camera movement':'运镜',[o.camera_motion?.primary,o.camera_motion?.path].filter(Boolean).join(en?', ':'，'))
  return parts.join(en?'; ':'；')
}

// Keep the handoff slate for internal use. In the copied text express the
// same evidence in shooting order, not a second table of labeled fields.
export function cameraProse(o={},lang='zh'){
  if(lang==='en')return cameraInstructions(o,{},lang)
  const fragments=[]
  function add(prefix,raw){
    const s=value(raw).trim().replace(/[。；，]+$/u,'')
    if(!s || /待确认|待核|见备注|待定|同上|未知/u.test(s) || fragments.some(x=>x.includes(s)))return
    const selfDescribing=prefix==='机位在'?/^(?:摄影机|机位|相机|位于|在|从)/u.test(s):
      prefix==='朝向'?/朝向|面向|对准|拍向|朝|正对/u.test(s):prefix==='对焦'?/对焦|焦点|聚焦|跟焦/u.test(s):
      prefix==='机高'?/^(?:机高|机位|离|距离|距|贴|垂直|起幅|与|从|低于|略高|高于)/u.test(s):false
    fragments.push(selfDescribing?s:prefix+s)
  }
  add('镜头焦距：',o.focal_length);add('光圈：',o.aperture);add('',o.shot_size)
  add('机位在',o.camera_anchor);add('朝向',o.camera_facing);add('机高',o.camera_height);add('',o.camera_angle)
  add('对焦',o.focus_target || o.focus_point);add('',o.depth_of_field)
  add('光源为',o.light_source);add('色温',o.color_temperature || o.white_balance)
  const frame=Array.isArray(o.framing_must_include)?o.framing_must_include.filter(s=>!value(o.composition).includes(s)):o.framing_must_include
  add('画内保留',frame);add('',o.camera_motion?.primary);add('',o.camera_motion?.path)
  return fragments.join('，')
}
