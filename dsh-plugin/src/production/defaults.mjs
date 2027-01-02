import {readEventSheet} from './event-sheet.mjs'
import {validateEvents} from './event-contract.mjs'
import {vendorCapabilities} from '../storyboard/vendor-capabilities.mjs'
import {normalizeModality} from '../storyboard/modalities.mjs'
import {supportsNativeAudio} from '../storyboard/audio-policy.mjs'

// Text provider/model selection is a bridge concern, never a video vendor.
export const PRODUCTION_DEFAULTS = Object.freeze({
  vendor:'seedance25@vercel-gateway', modality:'ref_video', aspect_ratio:'16:9',
  audioMode:'native_sync', musicMode:'post', mode:'faithful', approvalMode:'automatic',
  referenceStyle:'manual', durationBudget:'auto',
})

const record=v=>v!==null && typeof v==='object' && !Array.isArray(v)
const supplied=v=>v!=null && (typeof v!=='string' || v.trim()!=='')
const trim=v=>typeof v==='string'?v.trim():v
const fail=message=>{throw Object.assign(new Error(message),{status:400,code:'PRODUCTION_INPUT'})}
// Only explicit run options authorize a budget; not project/source metadata.
export function validateProductionBudget(options={}){
  if(!record(options))fail('生产预算 options 须为对象')
  for(const [key,min,max] of [['maxRequests',1,1000],['maxRepairPasses',0,4]]){
    if(!Object.hasOwn(options,key))continue
    const n=options[key]
    if(!Number.isSafeInteger(n)||n<min||n>max)fail(`${key} 须为 ${min} 至 ${max} 的整数`)
  }
}
const vendorKey=v=>String(v).toLowerCase().replace(/[\s_-]+/gu,'')
const vendors=new Map()
const sourceNames=new Set()
for(const profile of vendorCapabilities()) {
  for(const alias of [profile.id,profile.id.split('@')[0],...(profile.aliases || [])]) {
    // Generic brands such as "wan" or "seedance" do not identify a version.
    if(/\d|@/u.test(alias))sourceNames.add(alias)
    const key=vendorKey(alias)
    // An ambiguous short name is not a licence to pick an arbitrary channel.
    const old=vendors.get(key)
    vendors.set(key,old===null || old && old.id!==profile.id ? null : profile)
  }
}

// Only flag registered model names. A mention in a comparison, example or
// previous production is not authorization to change the selected channel.
const escapedName=name=>name.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&').replace(/[ _-]+/gu,'[ \\t_-]*')
const namePattern=new RegExp(`(?<![a-z0-9_@-])(?:${[...sourceNames].sort((a,b)=>b.length-a.length).map(escapedName).join('|')})(?![a-z0-9_@-]|\\.\\d)`,'giu')
export function sourceVendorIssues(text,selected){
  const mentions=new Map()
  let line=0
  for(const row of String(text ?? '').split(/\r\n?|\n/u)){
    line++
    for(const [name] of row.matchAll(namePattern)){
      const id=vendors.get(vendorKey(name))?.id
      if(id && id!==selected && !mentions.has(id))mentions.set(id,{vendor:id,line,name:name.slice(0,64)})
    }
  }
  if(!mentions.size)return []
  const hints=[...mentions.values()]
  return [{severity:'warning',code:'source_vendor_hint',selected,hints,
    message:`原稿提到 ${hints.map(h=>`${h.name}（第${h.line}行，对应档案 ${h.vendor}）`).join('、')}；当前视频档案为 ${selected}，未自动切换。如需改用原稿提到的型号，请在视频模型中选择对应渠道或设置 options.vendor 后重新预检。`}]
}

const aliases={
  vendor:['vendor','vendor_id','vendorId','videoModel','video_model','vendors','selected_vendor_profile'],
  modality:['modality','modalities','videoMode','video_mode','ai_mode','mode'],
  aspect_ratio:['aspect_ratio','aspectRatio','aspect'],
  audioMode:['audioMode','audio_mode'], musicMode:['musicMode','music_mode'],
  mode:['mode','adaptationMode','adaptation_mode'],approvalMode:['approvalMode','approval_mode'],
  referenceStyle:['referenceStyle','reference_style'],durationBudget:['durationBudget','duration_budget'],
  targetSec:['targetSec','target_sec','target_duration_sec'],maxSec:['maxSec','max_sec','duration_max'],
  title:['title'],genre:['genre'],toneStyle:['toneStyle','tone_style'],
  prompt_language:['prompt_language','promptLanguage'], image_model:['image_model','imageModel'],
  audio_model:['audio_model','audioModel'],music_model:['music_model','musicModel'],
  lockedDuration:['lockedDuration','locked_duration'],includeOptionalAssets:['includeOptionalAssets','include_optional_assets'],
}
function layers(source){
  if(!record(source))return []
  return [source.options,source,source.production_options,source.storyboard_settings,source.storyboard_meta,source.meta,source.intent,source.options?.intent].filter(record)
}
function select(layers,key){
  for(const [priority,group] of layers.entries())for(const layer of group)for(const name of aliases[key]){
    if(!Object.hasOwn(layer,name))continue
    let value=layer[name]
    // Older hosts call video modality `mode`; the planning desk uses the
    // same key for adaptation. Resolve according to its vocabulary.
    if(name==='mode' && (key==='modality')!==Boolean(normalizeModality(value)))continue
    if(name==='vendors' || name==='modalities')value=Array.isArray(value)?value.find(supplied):value
    if(supplied(value))return {value:trim(value),priority}
  }
  return {value:PRODUCTION_DEFAULTS[key],priority:3}
}
const flags=['allowTrim','allowNewEvents','allowDubbing']
const vendorMode=p=>['ref_video','multi_ref','t2v','i2v','multi_shot'].find(m=>p.modes.includes(m)) || p.modes[0]

/** Resolve explicit request → saved project → host preferences → built-ins.
 * Never flatten a project into the output: it may contain scripts and assets.
 * Resolve again safely on resume; a resolved decision must be idempotent. */
export function resolveProductionOptions(request={},project={},preferences={}) {
  if(!record(request) || (request.options!=null && !record(request.options)))fail('生产请求及 options 须为对象')
  const groups=[layers(request),layers(project),layers(preferences)]
  const field=key=>select(groups,key)
  const options={...request.options}
  if(Object.hasOwn(options,'eventSheet')){
    if(typeof options.eventSheet!=='string'||!options.eventSheet.trim()||options.eventSheet.length>16000||Object.hasOwn(options,'events'))
      fail('请提供一份独立剧情事件清单，最多 16000 字')
    const sheet=options.eventSheet.trim()
    try{options.events=readEventSheet(sheet.startsWith('#')?sheet:'# 剧情事件清单\n'+sheet).events}catch(e){fail(e.message)}
    delete options.eventSheet
  }
  if(Object.hasOwn(options,'events')){
    try{options.events=structuredClone(validateEvents(options.events))}catch(e){fail(e.message)}
  }
  if(options.eventTiming!==undefined && !['fixed','flexible'].includes(options.eventTiming))
    fail('编号时窗策略须为 fixed 或 flexible')
  validateProductionBudget(options)
  delete options.selection
  delete options.model
  // Only the explicit options bag may contain engine extensions. Do not carry
  // alternate names forward, even when they come from a stale saved preference.
  for(const names of Object.values(aliases)) for(const name of names) delete options[name]
  for(const key of Object.keys(aliases)) {
    const {value}=field(key)
    if(supplied(value))options[key]=value
  }
  // Automatic recovery can spend the request budget. Never inherit that
  // authorization from a project, preferences or an imported script.
  if(options.approvalMode==='unattended' && (!Object.hasOwn(request.options||{},'approvalMode') ||
    request.options.approvalMode!=='unattended'))fail('无人值守须由本次 options.approvalMode 明确选择')
  const profile=typeof options.vendor==='string' && vendors.get(vendorKey(options.vendor))
  if(!profile)fail('目标视频模型未登记或渠道不唯一，请指定有效的厂商档案')
  options.vendor=profile.id
  const modelPriority=field('vendor').priority
  const mode=field('modality')
  const normalized=normalizeModality(mode.value)
  if(!normalized || !profile.modes.includes(normalized)) {
    if(mode.priority<3 && mode.value!=='auto' && mode.priority<=modelPriority)fail(`${profile.id} 不支持所选模态`)
    options.modality=vendorMode(profile)
  }else options.modality=normalized

  const audio=field('audioMode')
  const synonyms={audioMode:{native:'native_sync','原生音频':'native_sync','原生同步':'native_sync','后期配音':'post','静音待配音':'silent_for_dubbing','完全静音':'mute'},
    musicMode:{'后期制作':'post','原生生成':'native','无音乐':'none','不配乐':'none'},
    approvalMode:{auto:'automatic','自动':'automatic','关键节点':'checkpoints'},
    referenceStyle:{'@':'manual',api:'native'},mode:{'忠实原稿':'faithful','导演优化':'director','严格控时':'timed','自由改编':'free'}}
  for(const [key,names] of Object.entries(synonyms))if(Object.hasOwn(names,options[key]))options[key]=names[options[key]]
  if(!supportsNativeAudio(profile,true) && options.audioMode==='native_sync' && (audio.priority===3 || audio.priority>modelPriority)) options.audioMode='post'
  // Explicit native_sync is intentionally retained: the planner must surface
  // the conflict for spoken material instead of silently converting to dubbing.
  if(profile.id!==PRODUCTION_DEFAULTS.vendor && field('referenceStyle').priority===3)options.referenceStyle='native'
  const aspect=field('aspect_ratio')
  const ratio=String(aspect.value).replace(/\s*[：x×:]\s*/giu,':')
  const equivalent=profile.aspect_ratios?.find(candidate=>{
    const [a,b]=candidate.split(':').map(Number),[w,h]=ratio.split(':').map(Number)
    return /^\d+:\d+$/u.test(ratio) && a>0 && b>0 && w>0 && h>0 && a*h===w*b
  })
  if(profile.aspect_ratios?.includes(ratio))options.aspect_ratio=ratio
  else if(equivalent)options.aspect_ratio=equivalent
  else if(aspect.priority>modelPriority || aspect.priority===3)options.aspect_ratio=profile.aspect_ratios?.includes('16:9')?'16:9':profile.aspect_ratios?.[0] || '16:9'
  else fail(`${profile.id} 不支持所选画幅`)

  for(const [key,values] of Object.entries({mode:['faithful','director','timed','strict_time','free'],approvalMode:['automatic','checkpoints','unattended'],audioMode:['native_sync','silent_for_dubbing','post','mute'],musicMode:['post','native','none'],referenceStyle:['manual','native']})) {
    if(!values.includes(options[key]))fail(`不支持的 ${key} 设置`)
  }
  for(const key of ['targetSec','maxSec'])if(options[key]!=null){
    const n=Number(options[key])
    if(key==='targetSec'){
      if(!['number','string'].includes(typeof options[key]) || !/^\d+(?:\.\d{1,3})?$/u.test(String(options[key])) || n<=0 || n>86400)fail('targetSec 须为正秒数，最多三位小数且不超过 86400 秒')
    }else if(!['number','string'].includes(typeof options[key]) || !Number.isSafeInteger(n) || n<1 || n>86400)fail(`${key} 须为正整数秒`)
    options[key]=n
  }
  // Preserve a lower-priority lock if the caller changes a different field.
  const locks={}
  for(const layer of groups.flat().reverse()){
    for(const flag of flags)if(typeof layer[flag]==='boolean')options[flag]=layer[flag]
    if(record(layer.locks))for(const [key,v] of Object.entries(layer.locks)) if(typeof v==='boolean' && /^[a-z][a-zA-Z0-9_]*$/u.test(key))locks[key]=v
  }
  if(Object.keys(locks).length)options.locks=locks
  return options
}
