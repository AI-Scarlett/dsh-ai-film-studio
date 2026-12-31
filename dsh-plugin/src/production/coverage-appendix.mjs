import {ensembleProof} from './ensemble-layout.mjs'
import {createHash} from 'node:crypto'
import {aliasErrors,assetAlias} from '../exporters/copy-prompt.mjs'

// Optional second-reader evidence. Never infer a pass from the asset inventory.
// The checksum binds a review to one exact export, it is not a signature.
const marker='\n\n## 独立场记回溯（文字草稿）\n\n'
const fence='\x60\x60\x60'
const hash=text=>createHash('sha256').update(text).digest('hex')
const valid=s=>typeof s==='string' && !!s.trim()
const rows=v=>Array.isArray(v)?v:[]

const denyEnglish=/\b(?:no|without|never|not|avoid|omit|disable|exclude|forbid)(?:\s+(?:a|any|the|an|to|use|add|include|using|adding|additional))*\s+(?:voice[- ]?over|off[- ]?screen\s+(?:voice|dialogue))\b/iu
const denyChinese=/(?:无|不|未|勿|禁止|避免|取消|没有|不得|严禁)(?:要|能|可|允许|添加|使用|出现|安排|设置|需要|提供|设|加|含|带|任何){0,4}\s*(?:画外音|旁白)/u
const cuePattern=/(?:^|[。！？!?;；.:：])\s*((?:off[- ]?screen\s+(?:voice|dialogue)|voice[- ]?over)\b|[\p{Script=Han}·]{0,24}(?:画外音|旁白))([^。！？!?"“”「」『』\n]*[:：])\s*$/iu
const contradicted=/[.]\s+\p{L}|画内发声|画内对白|\bon[- ]?screen\s+(?:voice|dialogue)|\b(?:absent|disabled|forbidden|muted|omitted|none|no speech|no dialogue)\b|(?:取消|静音|不发声|无对白)|[:：]\s*无(?:\s|[，,；;:：])/iu

// Only compare translations with an explicit correspondence. An arbitrary
// English name is not sufficient evidence to contradict a Chinese name.
const kinship=[
  /^(?:母亲|妈妈|妈|mother|mom|mum|mommy|mummy)$/iu,
  /^(?:父亲|爸爸|爸|father|dad|daddy)$/iu,
  /^(?:(?:成年)?女儿|(?:adult )?daughter)$/iu,
  /^(?:(?:成年)?儿子|(?:adult )?son)$/iu
]
function speakerConflict(cue,speaker){
  if(!valid(speaker))return false
  // Parentheses can contain delivery directions instead of a name.
  const aside=cue[2].match(/^\s*[（(]([\p{L}· ]+)[)）]/u)?.[1]?.trim()
  const name=cue[1].match(/^(.+?)(?:的)?(?:画外音|旁白)$/u)?.[1] ||
    cue[2].match(/^\s*(?:of|by|from)\s+(?:the\s+)?([^,，;；:：]+)/iu)?.[1] ||
    cue[2].match(/^\s*[:：]\s*([\p{L}· ]+?)(?:说|道)?\s*[:：]/u)?.[1] ||
    (aside && kinship.some(r=>r.test(aside))?aside:'')
  if(!valid(name))return false
  const who=name.trim(),expected=speaker.trim()
  if(who.toLowerCase()===expected.toLowerCase())return false
  const role=kinship.find(r=>r.test(expected))
  if(role && kinship.some(r=>r.test(who)))return !role.test(who)
  return /\p{Script=Han}/u.test(who)===/\p{Script=Han}/u.test(expected)
}

// Check the cue in its original context. A reader could otherwise select
// "voice-over" from "no voice-over", or cite an off-screen visual position.
export function voiceEvidence(prompt,quote,dialogue,speaker,legacy=false){
  if(!valid(prompt) || !valid(quote) || !valid(dialogue) || /[\n\r]/u.test(quote))return false
  const lines=prompt.split('\n').filter(s=>!/^\s*(?:绑定图|References\b|subject_definitions:)/iu.test(s))
  const quoted=/“([^”\n]*)”|「([^」\n]*)」|『([^』\n]*)』|"([^"\n]*)"/gu
  const directions=lines.join('\n').replace(quoted,'')
  if(denyEnglish.test(directions) || denyChinese.test(directions))return false
  for(const line of lines){
    const at=line.indexOf(quote)
    if(at<0)continue
    for(const match of line.matchAll(quoted)){
      if(match.slice(1).find(v=>v!==undefined)!==dialogue)continue
      const prefix=line.slice(0,match.index)
      // The speaker and performance directions may contain decimal rates,
      // commas and semicolons. Never bridge another utterance or sentence.
      const cue=prefix.match(cuePattern)
      if(!cue || speakerConflict(cue,speaker))continue
      // This complete casting disclaimer concerns the input recording.
      // Keep all other words, including any actual mute or missing voice.
      const direction=cue[2].replace(/, source audio absent, stable voice undetermined; reversible proposal:/iu,', reversible proposal:')
      if(contradicted.test(direction))continue
      const start=cue.index+cue[0].indexOf(cue[1])
      if(at>start || at+quote.length<=start)continue
      if(at+quote.length>=match.index+match[0].length)return true
      // Historic appendices cited just the full speaker label. It is usable
      // only when immediately followed by this exact quoted line.
      if(legacy && at===start && /^[:：]\s*$/u.test(prefix.slice(at+quote.length)))return true
    }
  }
  return false
}

export function appendCoverageReview(markdown,review){
  if(markdown.includes(marker) || review?.markdownHash!==hash(markdown))throw new Error('须以本次原始导出稿独立核对资产')
  return markdown+marker+fence+'json\n'+JSON.stringify(review,null,2)+'\n'+fence+'\n'
}

const layoutClip=c=>rows(c.bindings).some(b=>b?.kind==='layout' || /^layout:/iu.test(b?.id)) ||
  /@LAYOUT_/u.test(c.copy_prompt||c.prompt)
const layoutTitle='### 合成参考图来源'
const layoutHeader='镜号|合成图 ID|固定挂图名|来源主资产 ID'
// A composite must resolve through the actual slot, the production table
// and the independent reference ledger. Master IDs never become extra slots.
function layoutEvidence(body,clips,ids,assets,states,propIds,section,shots){
  const ensembles=rows(shots).filter(r=>r?.ensemble!=null)
  if(ensembles.some(r=>!clips.some(c=>c.id===r.shot && layoutClip(c) && rows(c.bindings).length>1)))return
  const slots=clips.filter(layoutClip),layoutRows=assets.filter(a=>a?.use==='component')
  if(!slots.length && !layoutRows.length && !body.includes(layoutTitle))return []
  if(!slots.length || body.split(layoutTitle+'\n').length!==2 ||
     body.split('### 参考素材与变体\n').length!==2)return
  const table=section('合成参考图来源').trim().split('\n')
  if(table.length!==slots.length+2 || table.some(s=>!s.startsWith('|') || !s.endsWith('|')))return
  const [keys,rule,...entries]=table.map(line=>line.slice(1,-1).split('|').map(s=>s.trim()))
  if(keys.join('|')!==layoutHeader || rule.length!==4 || rule.some(s=>s!=='---'))return
  const masters=new Map()
  for(const [title,kind] of [['角色','character'],['场景','scene'],['道具','prop']]){
    for(const [,name,id] of section(title).matchAll(/^#### (.+?)（主资产[^）]*）\s+\x60([^\x60\n]+)\x60\s*$/gmu)){
      if(masters.has(id) || !ids.has(id))return
      masters.set(id,{id,name,kind})
    }
  }
  if(masters.size!==ids.size || new Set(ids.values()).size!==ids.size)return
  const ledger=section('参考素材与变体').split('\n').filter(s=>s.startsWith('- '))
  const records=id=>ledger.filter(s=>s.startsWith('- '+id+' · '))
  const layouts=new Map(),aliases=new Map(),components=new Set()
  for(const c of slots){
    const matches=entries.filter(r=>r[0]===c.id)
    if(matches.length!==1 || matches[0].length!==4 || !rows(c.bindings).length ||
       !valid(c.copy_prompt) || c.unitIssues?.length || ['i2v','t2v','start_end','v2v'].includes(c.modality))return
    const [,id,alias,sources]=matches[0],b=c.bindings.at(-1),parts=sources.split('、')
    const ensemble=c.bindings.length>1,direct=c.bindings.slice(0,-1),directIds=direct.map(r=>r.id)
    if(!valid(id) || b?.id!==id || b.parentId || !valid(b.name) || ids.has(id) ||
       b.kind && !['layout','asset'].includes(b.kind) ||
       !/^@LAYOUT_[\p{L}\p{N}_]+$/u.test(alias) || assetAlias({...b,kind:'layout'})!==alias ||
       !ensemble && aliasErrors(c.copy_prompt,[{alias}]).length || aliases.has(alias) && aliases.get(alias)!==id ||
       parts.length<2 || new Set(parts).size!==parts.length || b.componentIds && rows(b.componentIds).join('、')!==sources)return
    if(ensemble){
      const reviewed=rows(shots).filter(r=>r?.shot===c.id)
      const others=assets.filter(a=>a?.shot===c.id && a.use==='direct')
      if(!['multi_ref','ref_video'].includes(c.modality) || reviewed.length!==1 ||
         !ensembleProof({id,name:b.name,alias,componentIds:parts},directIds,k=>masters.get(k),c.copy_prompt,reviewed[0]) ||
         direct.some(a=>a.name!==masters.get(a.id)?.name || a.parentId || a.componentIds?.length ||
           '@'+ids.get(a.id)!==assetAlias(masters.get(a.id))) ||
         directIds.length!==others.length || directIds.some(key=>!others.some(a=>a.id===key)) ||
         !layouts.has(id) && directIds.filter(k=>masters.get(k)?.kind==='character').join('、')!==sources)return
    }else if(/^layout:\d+$/u.test(id))return
    const lines=c.copy_prompt.split('\n').slice(1)
    if(lines.some(line=>/^\s*(?:绑定图|References\b)/iu.test(line)))return
    const inline=lines.join('\n').replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"|<d>[\s\S]*?<\/d>/giu,'')
      .match(/(?<![a-zA-Z0-9_.])@[\p{L}\p{N}_]+/gu)
    const allowed=new Set([alias,...directIds.map(k=>'@'+ids.get(k))])
    if(!inline?.length || inline.some(token=>!allowed.has(token)))return
    const count=id.match(/^layout:CLIP_\d+:(\d+)$/u)
    if(count && Number(count[1])!==parts.length)return
    const prior=layouts.get(id)
    if(prior && (prior.sources!==sources || prior.alias!==alias || prior.name!==b.name))return
    if(!prior)layouts.set(id,{alias,sources,name:b.name,shots:[]})
    layouts.get(id).shots.push(c.id)
    aliases.set(alias,id)
    const proof=assets.filter(a=>a?.shot===c.id && (ensemble?a.use==='direct' && parts.includes(a.id):a.use==='component')),citations=new Map()
    if(proof.length!==parts.length || assets.some(a=>a?.shot===c.id && a.use===(ensemble?'component':'direct')))return
    for(const part of parts){
      const master=masters.get(part)
      if(!valid(part) || !ids.has(part) || /^layout:/iu.test(part) || !master || master.name===part)return
      const a=proof.find(r=>r.id===part)
      if(!a || (ensemble?a.layoutId!=null:a.layoutId!==id) || !valid(a.quoteId) || !valid(a.quote) || !valid(a.basis) ||
         /[\n\r]/u.test(a.quote) || !lines.some(line=>!/^\s*subject_definitions:/iu.test(line) && line.includes(a.quote)) ||
         citations.has(a.quoteId) && citations.get(a.quoteId)!==a.quote)return
      citations.set(a.quoteId,a.quote)
      const text=a.quote.replace(/@[\p{L}\p{N}_]+|<(?:Picture|Subject) \d+>/gu,'').trim()
      if(Array.from(text).length<8 || !/\p{L}/u.test(text))return
      if(propIds.has(part)){
        const entries=states.filter(r=>r[0]===c.id && r[1]===part)
        if(entries.length!==1 || entries[0].length!==7 || entries[0][2]!=='道具合成参考' ||
           !entries[0].slice(4).every(valid) || entries[0][4]!==a.state)return
      }
      components.add(part)
    }
  }
  for(const [id,{name,sources,shots}] of layouts){
    const recordsForId=records(id)
    const expected='- '+id+' · '+name+'（站位合成图 · 实际挂图） → '+shots.join(' / ')+' ｜ 来源：'+sources
    if(recordsForId.length!==1 || recordsForId[0].replace(/ ｜ 英文待补全$/u,'').replace(' · 计划变体） → ','） → ')!==expected)return
  }
  for(const id of components){
    const main=records(id)
    if(main.length!==1 || main[0].split(' ｜ 负面词：')[0].includes(' ｜ 来源：'))return
    const attached=clips.filter(c=>rows(c.bindings).some(b=>b?.id===id)).map(c=>c.id)
    const direct=assets.filter(a=>a?.id===id && a.use==='direct')
    if(direct.length!==attached.length || direct.some(a=>!attached.includes(a.shot)) ||
       main[0].split(' → ')[1]?.split(' ｜ ')[0]!==(attached.join(' / ')||'未直接挂入视频'))return
  }
  if(assets.some(a=>a?.use==='component'?!layouts.get(a.layoutId)?.shots.includes(a.shot):
    a?.layoutId!=null || components.has(a?.id) && a.use!=='direct' &&
      !(a.use==='tracked_prop' && propIds.has(a.id))))return
  if(states.some(([shot,id,mode])=>mode==='道具合成参考' && !layoutRows.some(a=>a.shot===shot && a.id===id && propIds.has(id))))return
  if(states.some(([shot,id,mode])=>mode==='道具登记，未直接挂图' && components.has(id) &&
    !assets.some(a=>a?.shot===shot && a.id===id && a.use==='tracked_prop')))return
  return [...components]
}

export function nativeCoverage(reg,input,clips){
  const parts=input.split(marker)
  const reject=reason=>{
    reg.negative=true
    reg.warn('独立场记回溯无效，'+reason)
    return []
  }
  if(parts.length===1)return clips.some(layoutClip)?reject('合成参考图缺少独立逐项核对'):[]
  const [body,record]=parts
  let review
  try{
    if(parts.length!==2 || !record.startsWith(fence+'json\n') || !record.trimEnd().endsWith(fence))throw Error()
    review=JSON.parse(record.trimEnd().slice(8,-3))
  }catch{return reject('请检查附录格式')}
  if(review?.markdownHash!==hash(body))return reject('导出稿已变化，请重新核对')
  const {events,assets,coverage_qc:qc}=review.result??{}
  if(review.passed!==true || !Array.isArray(review.missing) || review.missing.length || qc?.passed!==true || !Array.isArray(qc.missing_entities) || qc.missing_entities.length)return reject('仍有遗漏或未确认项目')
  const ledger=body.match(/^### 事件台账 · 分配 [^\n]+\n((?:- [^\n]+\n?)+)/mu)?.[1]||''
  const links=new Map([...ledger.matchAll(/^- (E\d+) .*?→ (.+)$/gmu)].map(m=>[m[1],new Set(m[2].match(/CLIP_\d+/gu)||[])]))
  const locations=new Map(clips.map(c=>[c.id,c]))
  const ids=reg.nativeIds
  if(!links.size || links.size!==rows(events).length || new Set(events.map(e=>e?.id)).size!==links.size ||
    !ids.size || !rows(assets).length || locations.size!==clips.length)return reject('原文事件或资产范围不完整')
  const mapped=new Map(),textOnly=new Set()
  for(const e of events){
    if(!links.has(e?.id) || !valid(e?.evidence) || !rows(e.ids).length)return reject('缺事件依据')
    for(const id of e.ids){
      if(!ids.has(id))return reject('事件引用未登记资产')
      if(!mapped.has(id))mapped.set(id,new Set())
      for(const clip of links.get(e.id))mapped.get(id).add(clip)
      if(!assets.some(a=>a?.id===id && links.get(e.id).has(a.shot)))return reject('事件与资产的镜号不匹配')
    }
  }
  const props=body.split(/^### 道具\s*$/mu)[1]?.split(/^#{1,3} /mu)[0]||''
  const propIds=new Set([...props.matchAll(/^#### [^\n]+\x60([^\x60\n]+)\x60\s*$/gmu)].map(m=>m[1]))
  const section=title=>body.split('### '+title+'\n')[1]?.split(/^#{1,3} /mu)[0]||''
  const table=title=>section(title).split('\n').filter(l=>l.startsWith('| CLIP_') && l.endsWith('|'))
    .map(l=>l.slice(1,-1).split('|').map(s=>s.trim()))
  const states=table('服装与道具逐镜核对依据')
  const voices=table('原声画外音依据')
  const components=layoutEvidence(body,clips,ids,assets,states,propIds,section,review.result.shots)
  if(!components)return reject('合成参考图与主资产、挂图槽、逐镜状态或引文不一致')
  if(components.length){
    for(const e of events){
      const expected=new Set(assets.filter(a=>links.get(e.id).has(a?.shot)).map(a=>a.id))
      if(new Set(e.ids).size!==e.ids.length || e.ids.length!==expected.size || e.ids.some(id=>!expected.has(id)))
        return reject('合成参考图事件漏核或重复登记资产')
    }
  }
  const cast=new Set([...section('角色').matchAll(/^#### [^\n]+（主资产[^）]*）\s+\x60([^\x60\n]+)\x60\s*$/gmu)].map(m=>m[1]))
  const checked=new Set(),mixedProps=new Set()
  const isMixed=id=>components.includes(id) || assets.some(a=>a?.id===id && a.use==='direct')
  // A prop that cannot take its own image slot must still be independently
  // verified in every shot. Do not infer this from a positive flag or alias.
  function trace(id,use,ledger){
    const entries=ledger.filter(r=>r[1]===id),proof=assets.filter(a=>a?.id===id)
    const range=mapped.get(id)
    if(!range || range.size!==entries.length || proof.length!==entries.length ||
       entries.some(([shot])=>!range.has(shot)) || new Set(entries.map(r=>r[0])).size!==range.size)return false
    const mixed=use==='tracked_prop' && isMixed(id)
    return entries.every(entry=>{
      const [shot,,mode,value,state,start,end]=entry
      const c=locations.get(shot)
      const item=proof.find(a=>a.shot===shot && (mixed || a.use===use))
      if(!item || !c || !valid(item.basis) || !valid(item.quote) ||
         item.quote.replace(/@[\p{L}\p{N}_]+/gu,'').trim().length<8 || /[\n\r]/u.test(item.quote))return false
      if(mixed){
        // A prop's registration follows the slot of this shot only. The
        // composite's actual slot and source list were checked above.
        const registration={direct:'道具参考',component:'道具合成参考',tracked_prop:item.offscreen===true?'画外登记':'道具登记，未直接挂图'}
        if(item.offscreen===true && item.use!=='tracked_prop' || item.use==='component' && !components.includes(id))return false
        const text=item.quote.replace(/@[\p{L}\p{N}_]+|<(?:Picture|Subject) \d+>/gu,'').trim()
        if(entry.length!==7 || registration[item.use]!==mode || ![state,start,end].every(valid) || item.state!==state ||
           !valid(item.quoteId) || !valid(c.copy_prompt) || c.unitIssues?.length ||
           Array.from(text).length<8 || !/\p{L}/u.test(text) ||
           !c.copy_prompt.split('\n').some(line=>!/^\s*(?:绑定图|References\b|subject_definitions:)/iu.test(line) && line.includes(item.quote)) ||
           assets.some(a=>a?.quoteId===item.quoteId && (a.shot!==shot || a.quote!==item.quote)))return false
        const slots=rows(c.bindings).filter(b=>b?.id===id || b?.parentId===id)
        if(item.use==='direct')return slots.length===1 && slots[0].id===id && !slots[0].parentId &&
          assetAlias({...slots[0],kind:'prop'})==='@'+ids.get(id)
        return !slots.length && ![...c.copy_prompt.matchAll(/@([\p{L}\p{N}_]+)/gu)].some(m=>m[1]===ids.get(id))
      }
      if(use==='tracked_prop')return range.size>1 && mode===(item.offscreen===true?'画外登记':'道具登记，未直接挂图') &&
        valid(state) && valid(start) && valid(end) && item.state===state
      return valid(mode) && valid(value) && c.mode==='voice_over' && c.dialogue===value &&
        !rows(c.bindings).some(b=>b===id || b?.id===id || b?.parentId===id) &&
        (!c.audio?.speechRoute || c.audio.speechRoute==='native') &&
        item.speaker===mode && item.dialogue===value &&
        (!valid(c.speaker) || c.speaker===mode) &&
        voiceEvidence(c.copy_prompt||c.prompt,item.quote,value,mode,!item.quoteId)
    })
  }
  for(const a of assets){
    const clip=locations.get(a?.shot)
    if(!clip || !mapped.get(a.id)?.has(a.shot))return reject('资产没有对应的剧本事件和执行片')
    const key=JSON.stringify([a.id,a.shot])
    if(checked.has(key))return reject('同镜资产核对重复')
    checked.add(key)
    const prompt=(clip.copy_prompt||clip.prompt||'').replace(/^(?:绑定图\s|References\s*[@：:])[^\n]*/imu,'')
    if(!valid(a.quote) || a.quote.trim().length<8 || !prompt.includes(a.quote) || !valid(a.basis))return reject('逐镜正文引文或用途依据不匹配')
    const alias=ids.get(a.id)
    if(a.use==='component')continue
    if(a.use==='tracked_prop' || a.use==='voice_only'){
      const prop=a.use==='tracked_prop'
      const mixed=prop && isMixed(a.id)
      if(mixed && mixedProps.has(a.id))continue
      if((!mixed && (alias!==a.id || reg.used.has(alias))) || !(prop?propIds:cast).has(a.id) ||
         !trace(a.id,a.use,prop?states:voices))return reject('跨镜道具或画外音缺逐镜正文与登记依据')
      if(mixed)mixedProps.add(a.id)
      else textOnly.add(a.id)
    }else if(a.use==='single_prop' && propIds.has(a.id) && alias===a.id && mapped.get(a.id).size===1 && !reg.used.has(alias)){
      textOnly.add(a.id)
    }else if(a.use!=='direct' || ![...prompt.matchAll(/@([\p{L}\p{N}_]+)/gu)].some(m=>m[1]===alias)){
      return reject('挂图或单镜道具用途与实际正文不符')
    }
  }
  if(mapped.size!==ids.size || new Set(assets.map(a=>a.id)).size!==ids.size)return reject('存在未回溯资产')
  if(components.length){
    reg.coveredComponents=components
    reg.layoutSlots=clips.filter(layoutClip).length
  }
  reg.evidence=true
  return [...textOnly]
}
