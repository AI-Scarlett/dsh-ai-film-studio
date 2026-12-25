// The manually pasted text and a vendor request have different reference
// syntaxes. Never send the binding header to the native request endpoint.
import {createHash} from 'node:crypto'
const list=v=>Array.isArray(v)?v:[]
const esc=v=>String(v).replace(/[.*+?^$()|[\]{}\\]/gu,'\\$&')
const safe=v=>String(v??'').normalize('NFKC').replace(/[^\p{L}\p{N}_]+/gu,'_').replace(/^_+|_+$/gu,'')
const hash=v=>createHash('sha256').update(v).digest('hex')
const prefix={characters:'CHAR',character:'CHAR',scenes:'SCENE',scene:'SCENE',props:'PROP',prop:'PROP',keyframe:'FRAME',layout:'LAYOUT',detail:'DETAIL',variant:'VAR'}
const quotes=/“[^”\n]*”|「[^」\n]*」|"[^"\n]*"|<d>[\s\S]*?<\/d>/giu
const token=/@(?:CHAR|SCENE|SC|PROP|FRAME|LAYOUT|DETAIL|VAR|ASSET)_[\p{L}\p{N}_]+/gu
const plain=s=>s.replace(quotes,'')
export function assetAlias(ref){
  const kind=prefix[ref.kind]||'ASSET'
  const key=safe(ref.id)
  const short=key.match(/^(?:CHAR|SCENE|PROP|C|S|P)?_?(\d+)$/iu)
  const code=short?short[1].padStart(2,'0'):key.replace(new RegExp('^'+kind+'_','iu'),'')
  const name=safe(ref.name)
  return code && name ? '@'+kind+'_'+code+'_'+Array.from(name).slice(0,18).join('') : ''
}

function bindingRows(seg){
  const route=seg.frame_continuity?.input
  const frames=route==='pair'||seg.mode==='start_end'?['start','end']:route==='previous_end'?['previous']:route==='first'||seg.mode==='i2v'?['start']:[]
  if(!frames.length)return ['t2v','v2v'].includes(seg.mode)?[]:list(seg.reference_list)
  return frames.map((type,i)=>{
    const id=type==='previous' ? (seg.previous_id || seg.frame_continuity?.start_frame_ref?.replace(/^@|_尾帧$/gu,'')) : seg.shot_id
    const name=type==='start'?'首帧':'尾帧'
    const [zh,en]=({start:['首帧静帧','start frame still'],end:['尾帧静帧','end frame still'],previous:['上一镜尾帧','previous shot end frame']})[type]
    return {id:id && id+'_'+(type==='start'?'A':'B'),name,kind:'keyframe',source_id:seg.frame_sources?.[i]?.id,
      slot:'@（'+zh+'）',alternate:'@（'+en+'）'}
  })
}
export function aliasErrors(text,bindings){
  const errors=[]
  const [head,...lines]=String(text??'').split('\n')
  const body=plain(lines.join('\n'))
  const ids=bindings.map(b=>b.alias)
  if(new Set(ids).size!==ids.length)errors.push('首行重复挂图')
  if(ids.length && !body.replace(token,'').replace(/[\s\p{P}\p{S}]/gu,''))errors.push('内联位置只有清单，缺少画面正文')
  if(ids.length && !['绑定图 ','References '].some(k=>head===k+ids.join(' ｜ ')))errors.push('正文首行固定资产绑定缺失或顺序错误')
  for(const a of ids)if(!(body.match(token)||[]).includes(a))errors.push('正文缺少内联 '+a)
  for(const a of plain(String(text??'')).match(token)||[])if(!ids.includes(a))errors.push('正文出现未绑定资产 '+a)
  if(/@（(?:人物参考图|资产参考图|(?:character|asset) reference image|首帧静帧|上一镜尾帧|尾帧静帧|(?:start frame|end frame) still|previous shot end frame)）/iu.test(body))errors.push('正文残留匿名挂图槽位')
  return [...new Set(errors)]
}

// Replace the first visible mention, and each actual slot. Long names win
// over their substrings. Homonyms must be resolved by their numbered slot.
export function copyPayload(seg,source=seg.compiled_prompt,lang=seg.prompt_dialect?.lang){
  const native=String(source??'')
  const rows=bindingRows(seg).map(r=>({...r,alias:assetAlias(r)}))
  const errors=[]
  if(!rows.length)return {text:native,rows,errors:aliasErrors(native,[])}
  if(['i2v','start_end'].includes(seg.mode) && list(seg.reference_list).length)errors.push('帧输入与普通挂图不能混用')
  const byPhrase=new Map()
  const bind=(s,r,slot)=>{
    if(!s)return
    if(!byPhrase.has(s))byPhrase.set(s,new Map())
    byPhrase.get(s).set(r.alias,{r,slot})
  }
  for(const r of rows){
    if(!r.alias || /[/\\]|:\/\/|[\r\n]/u.test(r.id) || /^参考图\s*\d+$/u.test(r.name))errors.push('缺少真实资产编号或短名 '+(r.id||''))
    const names=r.kind==='keyframe'?[]:[...new Set([r.prompt_name,r.name].filter(Boolean))]
    for(const slot of [r.slot,r.alternate].filter(Boolean)){
      bind(slot,r,true)
      for(const name of names)for(const sep of ['',' '])bind(slot+sep+name,r,true)
    }
    for(const name of names)bind(name,r,false)
  }
  if(new Set(rows.map(r=>r.alias)).size!==rows.length)errors.push('同镜资产别名冲突，须使用不同编号')
  const phrases=[...byPhrase.keys()].sort((a,b)=>b.length-a.length)
  if(!phrases.length)return {text:native,rows,errors:[...errors,'缺少可内联的命名或槽位']}
  const matcher=new RegExp(quotes.source+'|'+phrases.map(x=>(/^[a-z0-9]/iu.test(x)?'(?<![a-zA-Z0-9_])':'')+esc(x)+(/[a-z0-9]$/iu.test(x)?'(?![a-zA-Z0-9_])':'')).join('|'),'gu')
  const seen=new Set(),patches=[]
  const body=native.replace(matcher,(part,pos)=>{
    const candidates=byPhrase.get(part)
    if(!candidates)return part
    const choices=[...candidates.values()]
    if(choices.length>1 && choices.every(v=>v.slot) && !part.startsWith('@（'))errors.push('厂商槽位重复 '+part)
    if(choices.length>1 && !choices.some(v=>v.slot) && choices.some(v=>!seen.has(v.r.alias)))errors.push('同名资产首次出现无法区分，请明确槽位 '+part)
    const item=choices.length===1?choices[0]:choices.find(v=>v.slot && !seen.has(v.r.alias))
    if(!item || !item.slot && seen.has(item.r.alias))return part
    const alias=item.r.alias
    seen.add(alias)
    const replacement=alias+(/^[\p{L}\p{N}_]/u.test(native.slice(pos+part.length))?' ':'')
    patches.push([alias,part,replacement.length-alias.length])
    return replacement
  })
  const text=(lang==='en'?'References ':'绑定图 ')+rows.map(r=>r.alias).join(' ｜ ')+'\n'+body
  errors.push(...aliasErrors(text,rows))
  const data={hash:hash(text),native:hash(native),names:rows.map(r=>r.alias),manifest:seg.production_note?.reference_list?.join('；'),patches}
  return {text,rows,errors,receipt:'<!-- film-bind '+Buffer.from(JSON.stringify(data)).toString('base64')+' -->'}
}

// A receipt holds only slot substitutions and digests. No second copy of
// dialogue. A damaged edit stays visible and cannot pass the delivery audit.
export function readCopy(header,text){
  const match=header.match(/<!-- film-bind ([A-Za-z0-9+/=]+) -->/u)
  if(!match && !/^(?:绑定图 |References @)/u.test(text) && !header.includes('固定别名校验'))return {prompt:text}
  try{
    const data=JSON.parse(Buffer.from(match[1],'base64').toString())
    if(data.manifest && data.manifest!==header.match(/挂图清单[：:](.*)/u)?.[1])throw Error()
    if(data.hash!==hash(text)||aliasErrors(text,data.names.map(alias=>({alias}))).length)throw Error()
    let i=0
    const prompt=text.slice(text.indexOf('\n')+1).replace(new RegExp(quotes.source+'|'+token.source+' ?','gu'),word=>{
      if(!word.startsWith('@'))return word
      const [alias,original,space]=data.patches[i++]
      if(word.trimEnd()!==alias)throw Error()
      return original+word.slice(alias.length+space)
    })
    if(hash(prompt)!==data.native || i!==data.patches.length)throw Error()
    return {prompt,copy_prompt:text}
  }catch{
    return {prompt:text,unitIssues:[{code:'copy_binding',severity:'blocker',message:'投喂正文固定别名或内容已改变，须从核准稿重新编译并复核'}]}
  }
}

export function prepareCopies(pack){
  const byId=new Map(),byAlias=new Map(),issues=[]
  for(const group of pack.video_prompt_groups)for(const seg of group.segments){
    const payload=copyPayload(seg)
    const problems=[...payload.errors]
    const actual=new Set(payload.rows.map(r=>r.id))
    for(const id of list(seg.required_reference_ids))if(!actual.has(id))problems.push('缺少实际参考图绑定 '+id)
    if(seg.copy_bindings?.length && !seg.copy_prompt)problems.push('缺少可复制绑定正文')
    for(const row of payload.rows){
      if(byId.has(row.id)&&byId.get(row.id)!==row.alias || byAlias.has(row.alias)&&byAlias.get(row.alias)!==row.id)problems.push('全片资产编号或别名不一致 '+row.alias)
      byId.set(row.id,row.alias)
      byAlias.set(row.alias,row.id)
    }
    if(seg.copy_prompt!=null && seg.copy_prompt!==payload.text)problems.push('固定别名正文与核准槽位不一致，请重新编译')
    if(seg.copy_bindings!=null && JSON.stringify(seg.copy_bindings)!==JSON.stringify(payload.rows))problems.push('绑定表与实际上传清单不一致')
    seg.copy_prompt=payload.text
    seg.copy_bindings=payload.rows
    seg.copy_receipt=payload.receipt
    if(seg.translation){
      const translated=copyPayload(seg,seg.translation.text,seg.translation.lang)
      problems.push(...translated.errors)
      if(seg.translation.copy_prompt!=null && seg.translation.copy_prompt!==translated.text)problems.push('译文绑定已修改，须重新编译')
      seg.translation.copy_prompt=translated.text
      seg.translation.copy_receipt=translated.receipt
    }
    if(problems.length){
      seg.format_check={...seg.format_check,ok:false,errors:[...new Set([...list(seg.format_check?.errors),...problems])]}
      seg.status='failed'
      issues.push(...problems.map(x=>seg.shot_id+' '+x))
    }
  }
  if(issues.length){
    pack.format_check={ok:false,errors:[...new Set([...list(pack.format_check?.errors),...issues])]}
    pack.draft=true
    if(pack.compile_summary)pack.compile_summary.passed=pack.video_prompt_groups.flatMap(g=>g.segments).filter(s=>s.format_check?.ok).length
  }
  return pack
}
