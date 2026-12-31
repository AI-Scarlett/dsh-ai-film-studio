// Only compare facts that both image instructions actually assert. The
// absence of a translation is checked separately by the owning role.
const scalars=[
  ['色温',/(\d{4,5})\s*(?:k\b|开尔文)/giu],
  ['画幅',/(\d{1,3}\s*[:：]\s*\d{1,3})(?=\s*(?:画幅|宽高比|aspect|ratio))/giu],
  ['年龄',/(\d{1,3})\s*(?:岁|[- ]?years?[- ]old\b)/giu],
  ['镜头光圈',/f\s*\/\s*(\d+(?:\.\d+)?)/giu]
]
const directions=[
  ['主体画面侧',/(?:人物|主体|角色)(?:在|位于|站在|处于)?(?:画面|画)(左|右)/gu,/\b(?:subject|character|person)\s+(?:(?:is|stands|on|at|the)\s+)*(?:screen|frame)[ -](left|right)\b/giu],
  ['主光方向',/主光(?:源)?(?:从|来自|位于|在|：|:)?(?:画面|画)?(左|右)/gu,/\bkey light\s*(?:(?:comes|from|is|on|the|screen|frame)[ -]+|:\s*)*(left|right)\b/giu],
]
const inscriptions=/(?:招牌|标牌|牌匾|标语牌|门牌|路牌|牌面|标牌文字|sign(?:board)?|inscription|lettering|printed text)\s*(?:上)?(?:写着|写有|印着|标有|显示|为|reads?|says?|shows?)?\s*[:：]?\s*[“「『"]([^”」』"\n]+)[”」』"]/giu
function matches(text,pattern,normalize=x=>x) {
  return [...new Set(Array.from(text.matchAll(pattern),m=>normalize(m[1])))].sort()
}
export function bilingualImageErrors(row){
  const zh=row?.prompt_zh || row?.prompt,en=row?.prompt_en || row?.english_prompt
  if(typeof zh!=='string'||typeof en!=='string'||!zh.trim()||!en.trim())return []
  const errors=[]
  function compare(key,left,right){
    if(left.length&&right.length && JSON.stringify(left)!==JSON.stringify(right))
      errors.push('双语生图提示词的'+key+'不一致，中文稿 '+left.join('、')+'，英文稿 '+right.join('、')+'。按上游原始依据核实，两份稿同步。')
  }
  compare('画面原字',matches(zh,inscriptions),matches(en,inscriptions))
  const body=[zh,en].map(text=>text.replace(/[“「『"][^”」』"\n]+[”」』"]/gu,''))
  const focal=body.map(t=>[...new Set([
    ...matches(t,/(\d+(?:\.\d+)?)\s*(?:mm\b|毫米)(?=\s*(?:镜头|焦距|焦段|lens|focal))/giu,Number),
    ...matches(t,/(?:镜头|焦距|焦段|\blens|\bfocal length)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm\b|毫米)/giu,Number)
  ])])
  if(focal.every(v=>v.length===1))compare('焦距',...focal)
  for(const [key,pattern] of scalars){
    const values=body.map(t=>matches(t,pattern,s=>s.match(/[:：]/u)?s.replace(/\s/g,'').replace('：',':'):Number(s)))
    if(values.every(v=>v.length===1))compare(key,...values)
  }
  for(const [key,ch,eng] of directions){
    const left=matches(body[0],ch),right=matches(body[1],eng,s=>s.toLowerCase()==='left'?'左':'右')
    if(left.length===1&&right.length===1)compare(key,left,right)
  }
  return errors
}

const cues=new Map([
  ['identity',['人物身份','identity']],['style',['仅取画风','style only']],
  ['composition',['仅取构图','composition only']],['action',['仅取动作','motion only']],
  ['voice',['仅取声线','voice only']],['camera',['仅取机位与运镜','camera only']],
  ['continuity',['前后镜衔接','continuity']],['start_frame',['首帧起姿','opening frame']],
  ['end_frame',['尾帧落点','closing frame']],['outfit',['服装','wardrobe']],
  ['scene',['场景布局','setting']],['prop',['道具形态','prop design']]
])
export function purposeFor(item){
  if(cues.has(item?.purpose))return item.purpose
  const role=item?.reference_role || item?.role
  if(role==='first_frame')return 'start_frame'
  if(role==='last_frame')return 'end_frame'
  if(/^identity_(face|side|back)$/u.test(role))return 'identity'
  if(cues.has(role))return role
  return ''
}
export function purposeCue(item,en){
  const label=cues.get(purposeFor(item))
  return label?(en?' ('+label[1]+')':'（'+label[0]+'）'):''
}

// Keep the source fields for review. Only a capability declared by the
// host can add an API field. Model names are not evidence of support.
export function imageRequestFields(prompt,negative,field){
  return {prompt,...(prompt && field==='negative_prompt' && typeof negative==='string' && negative.trim()?{negative_prompt:negative.trim()}:{})}
}
