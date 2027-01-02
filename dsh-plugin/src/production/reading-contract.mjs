import {matchEvent} from './event-contract.mjs'
import {vendorCapabilities} from '../storyboard/vendor-capabilities.mjs'
import {canon,base,variant,variantId,sceneAliases} from './asset-readback.mjs'
import {storyParts} from './story-acts.mjs'

const rows=lines=>lines.filter(l=>l.startsWith('|')).map(l=>l.slice(1,-1).split('|').map(v=>v.trim()))
const number=id=>Number(id.slice(1))
function includesUnit(value,clip){
  const n=number(clip.id)
  for(const [,a,b] of value.matchAll(/U(\d+)(?:\s*[-–—~至]\s*U?(\d+))?/giu))
    if(n>=+a && n<=+(b||a))return true
  const time=value.match(/(\d+):([\d.]+)\s*[-–—~至]\s*(\d+):([\d.]+)/u)
  return !!time && clip.startSec>=60*time[1]+Number(time[2]) && clip.endSec<=60*time[3]+Number(time[4])
}
const ids=s=>[...s.matchAll(/(?:CHAR|PROP|SCENE|SC)_\d+(?:_[\p{L}\p{N}_]+)?/gu)].map(m=>canon(m[0]))
export function uploadOrder(c){
  const meta=(c.metadata||'').replace(/[\x60*]/gu,'')
  const text=meta.match(/(?:nativeRef|挂图清单)[：:]([^\n]+)/iu)?.[1]||''
  return [...text.matchAll(/(?:CHAR|PROP|SCENE|SC|FRAME|ASSET|DETAIL|VAR|LAYOUT)_[\p{L}\p{N}_]+/gu)].map(m=>canon(m[0]))
}

function assets(lines,clips,negative,failures,warnings){
  const mapping=sceneAliases(lines)
  const actual=clips.filter(c=>!c.postOnly).map(c=>[c,uploadOrder(c)])
  for(const row of rows(lines)){
    const key=canon(row[0]),label=row.at(-1)
    if(!/^(?:CHAR|SCENE|PROP)_\d+/u.test(key)||!/\bU\d+/u.test(label))continue
    for(const [,id] of label.matchAll(/(U\d+)/gu))if(!clips.some(c=>c.id===id))failures.push(key+' 引用不存在的单元 '+id)
    const diff=actual.filter(([c,slots])=>c.modality==='ref_video' && includesUnit(label.replace(/（[^）]*(?:仅电话|仅画外|仅声音)[^）]*）/gu,""),c)!==slots.some(s=>
      variant(key)?variantId(key)===variantId(s):base(s)===base(key)))
    if(diff.length)warnings.push(key+' 登记范围与实际挂图不同，请区分出镜和上传 '+diff.map(([c])=>c.id).join('、'))
  }
  if(/按第八章.*顺序上传.*张/u.test(negative)&&new Set(actual.map(([,slots])=>slots.join('|'))).size>1)
    warnings.push('第十一章要求全片统一上传，但各镜挂图数量或顺序不同，请按单元上传')
  let card='',hasPrompt=false
  for(const line of lines){
    if(/^#{3,6} /u.test(line)||/^- @/u.test(line)){
      card=ids(line)[0]||''
      if(hasPrompt&&!card&&/报告|附录|验收|说明|质检|小结|进度/u.test(line))failures.push('资产提示词和第九章之间插入了无关内容 '+line.slice(0,50))
    }
    if(!/中文[：:]|中文生图提示词[：:]/u.test(line))continue
    hasPrompt=true
    const side=line.match(/([左右])侧停靠[^，。]{0,20}大巴/u)?.[1]
    if(card.startsWith('SCENE_')&&side){
      for(const [c,slots] of actual){
        if(!slots.some(v=>variantId(v)===(mapping.get(card)||variantId(card))))continue
        const direction=c.metadata.match(/([左右])侧大巴(?:车)?门/u)?.[1]
        if(direction&&side!==direction&&!/换机位|反打/u.test(c.metadata))
          warnings.push(c.id+' 车门方位待核，空景在'+side+'侧，本镜在'+direction+'侧，请核对机位')
      }
    }
    if(card.startsWith('SCENE_')&&/白底[三四]视图|白底拼图|水平三格/u.test(line)&&!/禁止|不要|不得/u.test(line))
      warnings.push(card+' 空景采用多视图，请按机位拆成单幅再上传')
    if(/露出数字|清晰可读的文字/u.test(line)&&/任何可读屏幕文字|禁.*(?:文字|数字)|不生成.*(?:字|数字)|无可读/u.test(negative))
      warnings.push(card+' 纸面印字与禁字要求有冲突，请区分纹理和后期叠字')
  }
}
export function auditReading({visible,section,bible,fields},clips,failures,warnings){
  const profile=vendorCapabilities().find(v=>v.id===fields.渠道档案)
  const title=visible.find(l=>l.startsWith('# '))||''
  const named=title.match(/(?:seedance\s*2\.?5|happywan)(?:@[\w-]+)?/iu)?.[0]
  if(named && !fields.渠道档案?.toLowerCase().startsWith(named.toLowerCase().replace(/[\s.]/gu,'')))
    failures.push('标题渠道 '+named+' 与第一章 '+fields.渠道档案+' 不一致')
  if(!/^(?:adaptive|[1-9]\d*:[1-9]\d*)$/u.test(fields.画幅))failures.push('画幅格式错误 '+fields.画幅)
  else if(profile?.aspect_ratios?.length&&!profile.aspect_ratios.includes(fields.画幅))failures.push(profile.id+' 不支持画幅 '+fields.画幅)
  const beats=rows(section(3)).filter(r=>r[0]!=='节拍'&&!/^:?-+/u.test(r[0]))
  const missing=clips.filter(c=>!beats.some(row=>row[2]&&includesUnit(row[1]||'',c)))
  if(missing.length)failures.push('节拍未覆盖 '+missing.map(c=>c.id).join('、'))
  const qc=section(5).join('\n').trim(),summary=section(11).join('\n').trim()
  if(!/对白|画内|画外|台词|发声|默片|无声/u.test(qc))failures.push('第六章缺少剧本质检依据，请列出对白、声源、锁句及风险处理')
  if(!/核验|渠道|实投|待核|交付|验收/u.test(summary)||/^(?:未通过|不通过)|有阻断|禁止定稿|不能投喂/mu.test(summary))
    failures.push('第十二章核验状态冲突或缺少核验范围、缺项及处理说明')
  const generated=clips.filter(c=>!c.postOnly)
  const optics=generated.filter(c=>/焦距|机位高度/u.test(c.metadata)&&!/焦距|\d+\s*mm|近景|特写|中景|全景|运镜|固定机位|跟拍/iu.test(c.prompt))
  if(optics.length)warnings.push('摄影参数仅见于备注，单独复制正文时请补充景别或镜头 '+optics.map(c=>c.id).join('、'))
  const turns=clips.flatMap(c=>c.turns||[]),off=turns.filter(t=>t.voiceOver).length
  for(const c of generated){
    if(/(?:禁止|不得|不生成|任何可读).*?(?:屏幕文字|字幕|文字)/u.test(section(10).join('\n')) &&
       /(?:必须|直接|要求)(?:生成|显示|写出)(?:清晰|可读)*?(?:文字|字幕|屏幕文字)/u.test(c.prompt))
      failures.push(c.id+' 正文要求生成可读文字，与禁字要求冲突，请改为后期处理')
  }
  if(off && /(?:全部|所有|全片)(?:发声|台词|对白)?(?:均|都)?为?画内/u.test(section(9).join('\n')))
    failures.push('剪辑概述称全部画内，与 '+clips.filter(c=>c.turns?.some(t=>t.voiceOver)).map(c=>c.id).join('、')+' 画外发声冲突')
  for(const [label,re,n] of [['画外',/(?:电话)?画外(?:音)?\s*(\d+)\s*句/u,off],['画内',/画内(?:对白)?\s*(\d+)\s*句/u,turns.length-off]]){
    const match=qc.match(re)
    if(match&&+match[1]!==n)failures.push('第六章 '+label+' 声明 '+match[1]+' 句，正文 '+n+' 句')
  }
  const parts=storyParts(Object.values(bible.five_act_narrative).join(''))
  const counts=qc.match(/五幕正文动作\s*(\d+)\s*字、对白\s*(\d+)\s*字/u)
  if(counts && (+counts[1]!==parts.action||+counts[2]!==parts.dialogue))
    failures.push('五幕统计应为动作 '+parts.action+' 字、对白 '+parts.dialogue+' 字，请与成片发声分开统计')
  if(/三遍审片/u.test(qc))for(const row of rows(section(5))){
    if(!/^U\d+$/u.test(row[0]))continue
    const c=clips.find(v=>v.id===row[0])
    for(const [,quote] of row.join('|').matchAll(/「([^」]+)」/gu))
      if(!c?.prompt?.includes(quote))warnings.push(row[0]+' 审片引文未在本镜正文找到 '+quote.slice(0,50))
  }
  assets(section(7),clips,section(10).join('\n'),failures,warnings)
}

export function checkTask(task,clips,fields,failures){
  if(!task || typeof task!=='object'||Array.isArray(task))throw Error('任务要求须为对象')
  const keys=['vendor','modality','aspect_ratio','durationSec','budget','lockedLines','lockedFacts','events']
  if(!Object.keys(task).length||Object.keys(task).some(k=>!keys.includes(k)))throw Error('任务字段应为 '+keys.join('、'))
  for(const [k,name] of [['vendor','渠道档案'],['modality','模态'],['aspect_ratio','画幅'],['durationSec','成片总时长'],['budget','资产上限']]){
    if(!Object.hasOwn(task,k))continue
    const expected=task[k]
    if(k==='durationSec'?!(Number.isFinite(expected)&&expected>0):typeof expected!=='string'||!expected.trim())throw Error('无效任务要求 '+k)
    const actual=k==='durationSec'?parseFloat(fields[name]):fields[name]
    if(expected!==actual)failures.push('任务要求 '+name+' '+expected+'，文件为 '+(actual||'未提供'))
  }
  for(const key of ['lockedLines','lockedFacts']){
    const lines=task[key]??[]
    if(!Array.isArray(lines)||lines.some(s=>typeof s!=='string'||!s.trim()))throw Error('锁定原文须为非空文本列表')
    const source=key==='lockedLines'?clips.flatMap(c=>c.turns?.map(t=>t.text)||[]):clips.map(c=>c.prompt||'')
    for(const s of lines)if(!source.some(t=>key==='lockedLines'?t===s:t.includes(s)&&matchEvent(t,{kind:'action',anchors:[[s]]})))failures.push('投喂正文缺少任务锁定原文 '+s.slice(0,80))
  }
}

export function reviewPatterns(clips,warnings){
  const recurring=new Map()
  for(const c of clips){
    if(c.postOnly)continue
    const text=c.copy_prompt||c.prompt||''
    const normalized=text.replace(/整场只有|全场只有|整场仅有/gu,'全场仅').replace(/全场仅一/gu,'全场仅1').replace(/用上身和两手|用两手和上身/gu,'用双手与上身')
    for(const m of normalized.matchAll(/全场仅\d+[^（，。；\n]{1,12}|用双手与上身|色温[：:=]\s*\d+K/gu)){
      if(!recurring.has(m[0]))recurring.set(m[0],new Set())
      recurring.get(m[0]).add(c.id)
    }
    const scene=c.metadata?.match(/场景[：:]\s*([^\n｜]+)/u)?.[1]||''
    if(/河畔|户外|街道|步道/u.test(scene)&&/室内|办公室|家中/u.test(text.slice(0,100)))
      warnings.push(c.id+' 室内动作与场景 '+scene+' 可能不符，请复核场景归属')
    const item=text.match(/([\p{L}]{2,10})位于人物手中或身上可见位置，完整，由([\p{L}]+)持有/u)
    if(item&&/穿在|身上|口袋|披在/u.test(text.slice(0,90))&&text.slice(0,90).includes(item[1].slice(-2)))
      warnings.push(c.id+' 请核对穿着与持有人的交接 '+item[1]+' → '+item[2])
  }
  const repeated=[...recurring].filter(([,ids])=>ids.size>=6&&ids.size>=clips.length*.85)
  if(repeated.length>=2)warnings.push('跨镜重复模板，请核对场景与动作 '+repeated.map(([v,ids])=>v+' × '+ids.size).join('、'))
}

export function groupMessages(messages){
  const groups=new Map()
  for(const message of new Set(messages)){
    const unit=message.match(/^([US]\d+)\s/u)?.[1]
    const kind=message.replace(/^[US]\d+\s+/u,'').replace(/（S\d+）$/u,'')
    if(!groups.has(kind))groups.set(kind,{kind,units:[]})
    if(unit)groups.get(kind).units.push(unit)
  }
  return [...groups.values()].map(({kind,units})=>units.length?units.join('、')+' '+kind:kind)
}
