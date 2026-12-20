import {assetSheet} from './storyboard/asset-sheet.mjs'
import {limitedRoles} from './story-profiles.mjs'
// Portable lines survive copying just the screenplay body, without project metadata.
const fields = {
  人物: ['年龄','身高','体态','面部','发型','服装'],
  场景: ['尺寸','布局','固定陈设'],
  道具: ['尺寸','颜色','材质','造型'],
}
const kinds = {人物:'characters',场景:'scenes',道具:'props'}
export const visualRule = `逐一覆盖所有出镜人物、场景、关键道具。每项一行，严格照此格式（替换字段名为具体值，末列为含名称和所有数据的完整英文译文）：
${Object.entries(fields).map(([type,keys])=>`【${type}锁】名称｜${keys.join('｜')}｜英文译文`).join('\n')}
年龄用数字岁，身高用数字cm；体态写体型与站姿，面部写脸型与五官，发型含发色。场景给长×宽×高（外景为可拍范围长×宽）和门窗方位，道具给实际尺寸，统一用数字×数字及mm/cm/m单位，英文保留数字。已有事实不得改动；虚构作品缺少的美术细节在此作具体设计供审稿，不推断族裔，不能确认的事实标待确认并暂停交付。无关键道具时单列【道具锁】无。不要在台词中念参数。`
export const lockLines = text => String(text || '').split(/\r?\n/).map(s=>s.trim()).filter(s=>/^【(人物|场景|道具)锁】/.test(s))
const numbers = s => s.match(/\d+(?:\.\d+)?/g) || []
const dimension = /^(?:[1-9]\d*|0)(?:\.\d+)?(?:\s*[×xX*]\s*\d+(?:\.\d+)?){1,2}\s*(?:mm|cm|m|毫米|厘米|米)$/i
export function inspectLocks(lines, prior=[]) {
  const rows=[], errors=[], seen=new Map()
  for(const raw of Array.isArray(lines)?lines:[]) {
    const match=typeof raw==='string' && raw.trim().match(/^【(人物|场景|道具)锁】(.+)$/)
    if(!match || raw.length>800) { errors.push('视觉设定行格式错误或超过800字'); continue }
    const [,type,body]=match
    const [name,...parts]=body.split(/[｜|]/).map(x=>x.trim())
    const key=type+':'+name
    if(seen.has(key)) errors.push(`${key}重复设定`)
    seen.set(key,raw.trim())
    if(type==='道具' && body.trim()==='无') continue
    const limited=type==='人物' && Object.values(limitedRoles).find(role=>role.label===parts[0])
    const keys=limited?['出场方式',...(limited===limitedRoles.photo?['面部','发型']:['声音','说话风格'])]:fields[type], en=parts[keys.length] || ''
    if(!name || /^(?:无|名称|待确认|未知)$/.test(name) || parts.length!==keys.length+1) errors.push(`${key}名称或字段数不合格，需${keys.join('、')}和英文译文`)
    keys.forEach((k,i)=>{
      const v=parts[i] || ''
      if(!v || v===k || /待定|待确认|未知|不详|未提供|^(?:无|一般|正常|普通|适中|默认|略|TBD|N\/A|[-…]+)$/i.test(v)
        || (k==='年龄' && !/^\d+岁$/.test(v))
        || (k==='身高' && !/^[1-9]\d*(?:\.\d+)?\s*(?:cm|厘米)$/i.test(v))
        || (k==='尺寸' && (!dimension.test(v) || numbers(v).some(n=>Number(n)<=0)))) errors.push(`${key}需明确${k}`)
    })
    const numeric=parts.slice(0,limited?keys.length:type==='人物'?2:1).flatMap(numbers)
    if(!/[a-z]/i.test(en) || /\p{Script=Han}/u.test(en) || !numeric.every(n=>numbers(en).includes(n))) errors.push(`${key}英文译文缺失或数字不一致`)
    rows.push({kind:kinds[type],name,zh:`${name}：${keys.map((k,i)=>k+parts[i]).join('，')}`,en,line:raw.trim()})
  }
  for(const type of Object.keys(fields)) if(!rows.some(r=>r.kind===kinds[type]) && !(type==='道具' && seen.has('道具:无'))) errors.push(`缺少【${type}锁】`)
  if(seen.has('道具:无') && rows.some(r=>r.kind==='props')) errors.push('道具清单与无道具声明冲突')
  const current=new Set(seen.values())
  for(const line of prior) if(!current.has(line)) errors.push(`遗漏或改动上游视觉设定：${String(line).split(/[｜|]/)[0]}`)
  return {rows,errors:[...new Set(errors)]}
}
export function bibleLines(assets) {
  return ['characters','core_scenes','core_props'].flatMap(k=>{
    const list=Array.isArray(assets?.[k])?assets[k]:[]
    return k==='core_props' && !list.length ? ['【道具锁】无'] : list.map(x=>x?.visual_lock).filter(Boolean)
  })
}
export function lockAssets(assets,rows) {
  for(const row of rows) {
    if(!row || !Object.values(kinds).includes(row.kind)) continue
    const list=assets[row.kind] || (row.kind==='props' && assets.items) || []
    for(const item of list) {
      if(item.name!==row.name) continue
      item.visual_specs=[row]
      item.description=row.zh
      if(row.profile && row.kind==='characters') {
        item.ethnicity=row.ethnicity
        item.cultural_style=row.cultural_style
        item.voice_profile={timbre:row.voice,speaking_rate:row.rate}
      }
      if(row.profile && (item.prompt || item.prompt_zh || item.prompt_en)) {
        // A generated description may contradict the bible. Rebuild the sheet
        // from confirmed facts rather than concatenating two incompatible looks.
        const sheet=assetSheet(row.kind,item)
        const zh=sheet.apply(row.zh),en=sheet.apply(row.en,true)
        if(item.prompt) item.prompt=zh
        if(item.prompt_zh) item.prompt_zh=zh
        if(item.prompt_en) item.prompt_en=en
        if(item.english_prompt) item.english_prompt=en
        // Discard untrusted generated anchors, then rebuild from the locked profile.
        const anchors=row.kind==='characters' ? [row.zh].filter(Boolean) : []
        item.anchors=anchors
        item.visual_anchors=[...anchors]
        continue
      }
      for(const k of ['prompt','prompt_zh','prompt_en','english_prompt']) {
        const spec=k.includes('en')?row.en:row.zh
        if(typeof item[k]==='string' && item[k] && !item[k].includes(spec)) item[k]=`${spec}${k.includes('en')?'. ':'。'}${item[k]}`
      }
    }
  }
}
export function shotSpecs(shot,assets) {
  const out=[]
  for(const [kind,ids] of [['characters',shot.character_ids],['props',shot.prop_ids],['scenes',[shot.scene_id,shot.scene_name,shot.scene]]]) {
    const refs=new Set([...(Array.isArray(ids)?ids:[]),...(Array.isArray(shot.refs)?shot.refs:[])].filter(Boolean))
    for(const a of assets?.[kind] || (kind==='props' && assets?.items) || []) {
      if(!a.visual_specs?.length) continue
      if(refs.has(a.id) || refs.has(a.name) || (!ids?.length && [shot.action,shot.image_description].some(t=>typeof t==='string' && t.includes(a.name)))) out.push(...a.visual_specs)
    }
  }
  return out
}
export function shotTerms(item,english=false) {
  return (Array.isArray(item?.visual_specs)?item.visual_specs:[]).map(r=>english?r?.en:r?.zh).filter(v=>typeof v==='string' && v)
}

export function bindBreakdown(document,rows) {
  const issues=[]
  lockAssets(document,rows)
  for(const [kind,list] of [['characters',document.characters],['scenes',document.scenes],['props',document.items]]) {
    for(const a of list) if(!a.visual_specs?.length) issues.push(`剧本缺少对应视觉设定：${a.name}`)
    for(const r of rows.filter(r=>r.kind===kind)) if(!list.some(a=>a.name===r.name)) issues.push(`拆解漏掉已锁定资产：${r.name}`)
  }
  for(const shot of document.shots) {
    shot.visual_specs=shotSpecs(shot,document)
    for(const [kind,ids,list] of [['人物',shot.character_ids,document.characters],['道具',shot.prop_ids,document.items],['场景',[shot.scene_id],document.scenes]]) {
      for(const id of ids || []) if(!id || !list.some(a=>(a.id===id || a.name===id) && a.visual_specs?.length)) issues.push(`${shot.shot_id || shot.id}：${kind}无法关联视觉设定 ${id || '缺少场景'}`)
    }
  }
  return [...new Set(issues)]
}
