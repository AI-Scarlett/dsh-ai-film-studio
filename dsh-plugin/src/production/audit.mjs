import {readDub} from './reading-edit.mjs'
import {manifestRows} from '../reference-manifest.mjs'
import {readEditRecord} from './edit-map.mjs'
import {unitHeader} from './import-units.mjs'
import {speechQuotes,withoutSpeech} from './speech-quotes.mjs'
import {readCopy} from '../exporters/copy-prompt.mjs'
import {readLongUnits} from './unit-audit.mjs'
import {attachmentIssues} from './attachment-plan.mjs'
import {stagingDefects} from '../storyboard/staging.mjs'
import {speechWindow} from './speech-clock.mjs'
import {computeDialogueMinDuration} from '../storyboard/prompt-linter.mjs'
import {oiiSpeechSeconds,OII_VOICE_PAD} from './planner.mjs'
import {capabilityFor} from '../storyboard/vendor-capabilities.mjs'
import {readStyle} from '../storyboard/style-lock.mjs'
import {masterCamera,shotStyle,shotStyleInput} from './shot-master.mjs'

const list = v => Array.isArray(v) ? v : []
const clean = s => String(s ?? '').trim()
const words = s => clean(s).replace(/\s+/gu,'')
// The renderer appends labelled ambience after dialogue. Timing notes may
// quote a cue word. Do not swallow quoted speech or unlabelled extra lines.
const spoken = s => [...speechQuotes(s)].flatMap(({text,index,end})=>{
  const before=s.slice(0,index),after=s.slice(end)
  // Only an explicitly labelled physical noise with an inanimate source,
  // a sound count and a closed phrase. Never discard quoted vocal effects.
  if(/^(?:笃|咚|砰|咔哒|叮当|哐当|滴答|啪){1,3}$/u.test(text) &&
    /(?:^|[。.]\s*)(?:环境音|音效|Ambient sound)[：:]\s*(?:门边|门外|门口|门板|窗外|窗边|铁盆|钟表|桌面|地板)(?:传来|响起|发出)?[一二两三四五六七八九十几数]声\s*$/iu.test(before) &&
    /^(?:[，,；;。.]|$)/u.test(after))return []
  if(/(?:^|[。.]\s*)(?:环境音|Ambient sound)[:：][^“”「」『』"\n]*?(?:避开|避让|错开|压低至|对齐)\s*$/iu.test(before) &&
    /^(?:的)?(?:字头|字尾|起音|尾音|重音)/u.test(after))return []
  return [text]
})
// A fixture outside the frame describes illumination, not a speaker.
// Remove just that modifier and noun before checking voice cues. Keep
// other off-screen labels even when they share the same sentence.
const voiceMode=value=>{
  const text=value.replace(/\boff[- ]?screen\s+(?:(?:soft|hard|diffused|warm|cool|natural|artificial|overhead|practical|key|fill|rim|back|side|main|ambient|directional|white|studio|window|motivated)\s+){0,5}(?:light(?:ing|s)?|lamps?|softbox|light source)\b/giu,'')
  const off=/画外音|旁白|\bvoice[- ]?over\b|\boff[- ]?screen\b/iu.test(text)
  if(off && /\bon[- ]screen dialogue with synchronized lips by\b/iu.test(text))return 'ambiguous'
  return off?'voice_over':'on_screen'
}
const soundOf = s => /^overall_soundscape:/mu.test(s) ? s.match(/^overall_soundscape:[ \t]*(.*)$/mu)[1] : /^subject_definitions:/mu.test(s) ? '' : s
const seconds = s => s.split(':').reduce((n,x)=>60*n+Number(x),0)
const fields = ['subject_definitions','summary','retention_analysis','detailed_description','overall_soundscape','non_diegetic_music']

// Some reference packs place dialogue inside the action section. Read
// explicit speech tags there only. A quotation inside a turn stays inside.
function taggedSpeech(prompt,edit){
  const detail=prompt.match(/^(?:detailed_description|integrated_multimodal_description):[ \t]*([\s\S]*?)(?=^overall_soundscape:)/mu)?.[1]
  if(!detail || !/<\/?d>/iu.test(detail))return
  const turns=[...detail.matchAll(/<d>\s*(?:\[[a-z -]+\]\s*)?([^<>]+?)\s*<\/d>/giu)]
  const pieces=turns.map(m=>m[1].trim())
  if(!turns.length || pieces.includes('') || (detail.match(/<\/?d>/giu)||[]).length!==2*turns.length)return {pieces,invalid:true}
  const markers=[...detail.matchAll(/^\[Shot\s+(\d+)\][ \t]*(?:At\s+(\d+:[0-5]\d(?:\.\d+)?))?/gimu)]
  const starts=markers.map((m,i)=>m[2]?seconds(m[2]):i?undefined:0)
  if(markers.some((m,i)=>Number(m[1])!==i+1 || !(starts[i]<edit) || i && starts[i]<=starts[i-1]))return {pieces,invalid:true}
  if(!markers.length)return {pieces,window:{startSec:0,endSec:edit}}
  // The outer window remains useful for the whole-block audit. Inside it,
  // only lines assigned to the same shot share its time allowance.
  const cuts=[]
  let k=-1
  for(const [i,turn] of turns.entries()){
    while(markers[k+1]?.index<turn.index)k++
    if(k<0)return {pieces,invalid:true}
    if(cuts.at(-1)?.shot!==k+1)cuts.push({shot:k+1,from:i,count:0,startSec:starts[k],endSec:starts[k+1]??edit})
    cuts.at(-1).count++
  }
  return {pieces,cuts,window:{startSec:cuts[0].startSec,endSec:cuts.at(-1).endSec}}
}

function refs(header) {
  const manifest = header.match(/挂图清单[：:](.*)/u)?.[1]
  if (manifest) return manifestRows(manifest).filter(Boolean)
  return [...header.matchAll(/`<Picture (\d+)>`\s*([^\s。；`]+)/gu)].map(([,n,id])=>({id,picture:Number(n),name:id,kind:/^CHAR_/iu.test(id)?'character':'asset'}))
}

// Read the first original fenced payload, never appendix, translated copy, or review comments.
export function parsePack(markdown) {
  const text=String(markdown ?? '').replace(/\r\n?/gu,'\n')
  const vendor=text.match(/(?:厂商档案|视频厂商档案)[：:]\s*`?([\w.-]+@[\w.-]+)/u)?.[1]
  // Accept only an exact channel and mode in the introduction.
  const intro=text.split(/^###\s+镜头/mu)[0]
  const profiles=[...intro.matchAll(/(?:^|｜)[ \t　]*([\w.-]+@[\w.-]+)[ \t　]*｜[ \t　]*(ref_video|i2v|t2v|multi_ref|multi_shot|start_end|v2v)[ \t　]*(?=｜|$)/gmu)]
  const profile=profiles.length===1?profiles[0]:null
  let cursor=0
  if(unitHeader.test(text)){
    const units=readLongUnits(text)
    if(units.length)return units
  }
  const blocks=!/^###\s+镜头/mu.test(text)
  return text.split(blocks?/^# +块 +(?=\d+)/mu:/^###\s+镜头\s*/mu).slice(1).map((block,i)=>{
    const part=blocks?block:block.split(/^##\s+/mu)[0]
    const header=part.split('```')[0]
    const pasted=clean(part.match(/^```(?:text|txt)?[ \t]*\n([\s\S]*?)^```/mu)?.[1])
    const restored=readCopy(header,pasted)
    const manifests=[...header.matchAll(/挂图清单[：:](.*)/gu)]
    if(manifests.length>1 || (manifests[0]?.[1].trim().startsWith('`') && manifestRows(manifests[0][1]).includes(null)))
      restored.unitIssues=[...(restored.unitIssues||[]),{code:'copy_binding',severity:'blocker',message:'重复或损坏的挂图清单，须核对原始行'}]
    if(!blocks && !restored.copy_prompt && !restored.unitIssues && (refs(header).length || /- 模态：(?:i2v|start_end)|模态：(?:i2v|start_end)/u.test(header)))restored.unitIssues=[{code:'copy_binding',severity:'blocker',message:'有附件但缺少投喂正文绑定头与内联标记'}]
    const {prompt}=restored
    const id=blocks?'B'+header.match(/^\d+/u)[0]:header.match(/镜号[：:]\s*([^\s｜]+)/u)?.[1] || header.match(/^([A-Za-z][\w.-]*)/u)?.[1] || `S${String(i+1).padStart(2,'0')}`
    const durationSec=Number(header.match(/(?:时长[：:]|｜)\s*约?\s*(\d+(?:\.\d+)?)\s*(?:秒|s)/iu)?.[1] || 0)
    const trims=[...header.matchAll(/^- 取材[ \t　]+(\d+:[0-5]\d(?:\.\d{1,3})?)–(\d+:[0-5]\d(?:\.\d{1,3})?)[ \t　]*→[ \t　]*成片[ \t　]+(\d+:[0-5]\d(?:\.\d{1,3})?)–(\d+:[0-5]\d(?:\.\d{1,3})?)[ \t　]*$/gmu)]
    const trim=trims[0]
    const range=header.match(/(?:时间范围|时间轴)[：:]\s*([\d:]+(?:\.\d+)?)\s*[-–~至]\s*([\d:]+(?:\.\d+)?)/u)
    const startSec=range ? Math.round(seconds(range[1])*1000)/1000 : trim?seconds(trim[3]):cursor
    const endSec=range ? Math.round(seconds(range[2])*1000)/1000 : trim?seconds(trim[4]):startSec+durationSec
    const cut=header.match(/^- 剪辑取用：([\d.]+) 秒/mu)
    const editErrors=[]
    if(/^- 剪辑取用[：:]/mu.test(header) && (!cut || (header.match(/^- 剪辑取用[：:]/gmu)||[]).length!==1))
      editErrors.push('剪辑取用重复或无法解析')
    const editRecord=readEditRecord(header,msg=>editErrors.push(msg))
    if(/^- 取材[ \t　]/mu.test(header)){
      if(trims.length!==1 || cut || range || editRecord.takes)editErrors.push('取材与成片时码重复或无法解析')
      else editRecord.takes=[[seconds(trim[1]),seconds(trim[2])]]
    }
    if(cut && !range)editErrors.push('剪辑取用缺少成片时码')
    const markers=header.match(/^- 镜内发声窗口.*$/gmu)||[]
    const bounds=markers.length===1 && markers[0].match(/^-\s*镜内发声窗口[：:]\s*(\d+(?:\.\d+)?)\s*[-–至]\s*(\d+(?:\.\d+)?)\s*秒\s*$/u)
    const timing=markers.length?{speechWindow:bounds?{startSec:Number(bounds[1]),endSec:Number(bounds[2])}:null}:{}
    cursor=endSec
    const tagged=taggedSpeech(prompt,cut?Number(cut[1]):durationSec)
    if(tagged){
      if(tagged.invalid)timing.speechWindow=null
      else if(!markers.length)timing.speechWindow=tagged.window
      else if(bounds && Number(bounds[2])<=(cut?Number(cut[1]):durationSec))
        timing.speechWindow={startSec:Math.max(tagged.window.startSec,Number(bounds[1])),endSec:Math.min(tagged.window.endSec,Number(bounds[2]))}
    }
    const sound=soundOf(prompt), dialogue=[...(tagged?.pieces||[]),...spoken(sound)].join('')
    const job=header.match(/^- 后期对白任务：(.*)$/mu)?.[1]
    let audio
    if(job) {
      try {
        const pair=job.startsWith('[')?JSON.parse(job):readDub(job)
        if(Array.isArray(pair) && pair.length===2 && pair.every(v=>typeof v==='string' && v.trim())) audio={speechRoute:'post',speaker:pair[0],dialogue:pair[1]}
      } catch { /* Incomplete jobs cannot substitute for actual dialogue. */ }
    }
    const voiceText=tagged?prompt.split(/^(?:detailed_description|integrated_multimodal_description):/mu).at(-1).split(/<d>/iu)[0]:sound.split(/[“「『"]/u)[0]
    const mode=!dialogue?'none':voiceMode(voiceText)
    const modality=header.match(/(?:模态[：:]|｜)\s*(ref_video|i2v|t2v|multi_ref|multi_shot|start_end|v2v)/u)?.[1]
    return {id,...restored,imported:true,header:header.split("\n")[0],metadata:header,audio,editErrors,editRecord,title:header.split('\n')[0].split('｜')[1]?.trim() || '',vendor:header.match(/厂商[：:]\s*([\w.-]+@[\w.-]+)/u)?.[1] || vendor || profile?.[1],modality:modality || profile?.[2],mode,durationSec,startSec,endSec,...timing,...(cut?{editSec:Number(cut[1])}:trim?{editSec:Math.round((endSec-startSec)*1000)/1000}:{}),prompt,dialogue,dialogueIds:[],eventIds:[],bindings:refs(header),action:prompt.match(/^detailed_description:(.*)$/mu)?.[1]?.trim() || '',speaker:'',draft:/待修复草稿/u.test(header)}
  })
}

function auditBindings(clip,prompt,add) {
  if(['i2v','start_end','t2v'].includes(clip.modality)) return
  const definitions=prompt.match(/^subject_definitions:(.*)$/mu)?.[1] || withoutSpeech(prompt)
  const rows=list(clip.bindings)
  const names=rows.filter(r=>r.subject).map(r=>{
    const terms=[r.name,...list(r.aliases)].map(x=>clean(x).split(/[（(]/u)[0]).filter(Boolean)
    if(clip.imported && /^\p{Script=Han}{3,}$/u.test(terms[0] || '')) {
      terms.push(terms[0].slice(-2))
      if(terms[0][0]===terms[0][1]) terms.push(terms[0].slice(0,2))
    }
    return {id:r.id,terms}
  })
  for (const [type,key] of [['Subject','subject'],['Picture','picture']]) {
    const slots=new Map()
    for(const row of rows.filter(r=>r[key])) {
      const num=Number(row[key])
      if (slots.has(num) && slots.get(num)!==row.id) add('binding_mismatch',`${type} ${num} 同时分配给多个资产`)
      slots.set(num,row.id)
      if (!/^subject_definitions:/u.test(prompt) && !definitions.includes(`<${type} `)) continue
      const marker=`<${type} ${num}>`
      const index=definitions.indexOf(marker)
      if (index<0) {add('binding_missing',`${marker} 未绑定 ${row.name}`);continue}
      if(definitions.lastIndexOf(marker)!==index) add('binding_duplicate',`${marker} 被重复定义`)
      const tail=definitions.slice(index+marker.length).trimStart()
      if(key==='picture' && row.subject && /^<Subject /u.test(tail) && !tail.startsWith(`<Subject ${row.subject}>`)) add('binding_mismatch',`${marker} 与人物编号不一致`)
      if(key!=='subject') continue
      const label=tail.split(/[<：:。；;，,]/u)[0].trim()
      const own=names.find(n=>n.id===row.id)?.terms || []
      const wrong=names.find(n=>n.id!==row.id && n.terms.some(term=>label.includes(term) && !own.some(x=>x.includes(term))))
      if(wrong) add('binding_mismatch',`${marker} 应为 ${row.name}，正文标为 ${label}`)
    }
    if(slots.size) for(const match of definitions.matchAll(new RegExp(`<${type} (\\d+)>`,'gu'))) if(!slots.has(Number(match[1]))) add('binding_unknown',`${match[0]} 不在挂图清单`)
  }
}

export function directsCut(visual){
  // Only the transition between two named sounds belongs to the audio
  // track. Keep all other cut instructions, including ones after the cue.
  const positive=visual
    .replace(/(?:环境音|音效|环境声|overall_soundscape)\s*[：:][^。\n]*/gu,track=>track.replace(
      /((?:收口|话落|句末|尾音|对白结束|台词结束)(?:之?后)?再?)切(?:至|到)([^，。；\n切]{0,14}(?:环境声|场景声|底噪|底声|音效))(?=[，。；\n]|$)/gu,
      (text,when,to)=>/画面|镜头|特写|近景|中景|全景|远景|半身|反打|机位/u.test(to)?text:when+'转为'+to))
    .replace(/(?:环境音|音效|环境声|overall_soundscape)\s*[：:]\s*([^，。；\n切]{0,24}(?:声|音|响|噪))切(?:至|到)([^，。；\n切]{1,24}(?:声|音|响|噪))(?=[，。；\n]|$)/gu,
      (text,from,to)=>/画面|镜头|特写|近景|中景|全景|远景|半身|反打|机位/u.test(from+to)?text:from+'转为'+to)
    .replace(/(?:不要|不能|不可|不|勿|禁止|无须|不得|避免|无需|无)(?:再|另|提前|额外|单独|继续)?(?:进行)?(?:正反打|反切|硬切|跳切|切)/gu,'')
  return /正反打|反切|(?:随后|接着|然后|再|画面|镜头)(?:硬切|跳切|切入|切回|切换到|切换至|切向)|(?<!不|无|横)切(?:至|到|正反打|[^，。；\n]{0,6}(?:特写|近景|中景|半身|全景|远景))/u.test(positive)
}

function checkText(clip,profile,style,add) {
  const prompt=clean(clip.prompt)
  if(!prompt) {add('prompt_missing','缺少最终投喂正文');return}
  if(clip.draft) add('draft_prompt','原包标记为待修复草稿')
  const h3=profile?.prompt_template==='h3_six_section' || /^subject_definitions:/mu.test(prompt)
  const visual=withoutSpeech(prompt)
  if(h3) {
    const rows=prompt.split('\n')
    if(rows.length!==6 || fields.some((k,i)=>!rows[i]?.startsWith(k+':') || !rows[i].slice(k.length+1).trim())) add('invalid_sections','六段式标题、顺序或内容不完整')
  }
  const tone=readStyle(prompt)
  if(!tone || (h3 && !/^summary:.*(?:影调风格|Tone & Style)[：:]/mu.test(visual))) add('style_missing','正文缺少独立影调风格或位置错误')
  else if(style && words(style).replace(/[。.]+$/u,'')!==words(tone)) add('style_changed','影调与原始锁定内容不一致')
  if((visual.match(/(?:影调风格|Tone & Style)[：:]|【风格】/giu)||[]).length>1) add('style_duplicate','重复影调风格')
  const sound=soundOf(visual)
  if(/(不驱动口型|嘴唇清晰张合)[。，,；\s]*\1/u.test(sound) || /嘴唇清晰张合.*人物真实同步张嘴说话/u.test(sound)) add('repeated_lipsync','口型指令重复','warning')
  if(/静音/u.test(sound) && /环境音[：为]|轻叹|笑声/u.test(sound)) add('audio_conflict','同时要求静音和环境声')
  if(/闭口/u.test(sound) && /嘴唇微动|嘴唇轻动|咬下|张嘴吃/u.test(visual)) add('mouth_conflict','闭口指令与口部表演冲突')
  if((h3 || profile?.supports_multi_shot===false) && (directsCut(visual) || /^\[Shot\s+(?:[2-9]|\d{2,})\]/imu.test(visual))) add('in_shot_cut','单镜含切镜指令，请核对是否应拆镜')
  if(/（\s*[/／]/u.test(soundOf(prompt))) add('unresolved_text','对白含未确认的备选词')
  auditBindings(clip,prompt,add)
}

// Only flag an explicit reversal of the same object. Other wording requires
// semantic review; assigning an event identifier never certifies meaning.
export function reversedAction(original,rendered) {
  const text=withoutSpeech(String(rendered||''))
  const pairs=[['打开','关上'],['拿起','放下'],['穿上','脱下'],['进入','离开'],['推开','关上'],['举起','放下']]
  for(const [a,b] of pairs) for(const [from,to] of [[a,b],[b,a]]){
    const source=String(original||'')
    if(source.includes(to))continue
    for(const match of source.matchAll(new RegExp('(?<!不|未|没)'+from+'(?:了)?([\\p{Script=Han}]{1,8})(?=[，。！？、；\\s]|$)','gu'))){
      const noun=match[1]
      if(new RegExp('(?<!不|未|没)'+to+'了?'+noun,'u').test(text) && !text.includes(from))return from+' → '+to+' '+noun
    }
  }
  return ''
}

export function auditDelivery(source={},clips=[],options={}) {
  const issues=[], dialogues=list(source.dialogues), events=list(source.events)
  const queue=list(clips), planOnly=options.planOnly===true
  const track=new Map(dialogues.map(d=>[d.id,[]])), eventIndex=new Map(), seen=new Set()
  const byId=new Map(dialogues.map(d=>[d.id,d]))
  const speakers=[...new Set(dialogues.map(d=>d.speaker).filter(Boolean))].sort((a,b)=>b.length-a.length)
  const external=queue.some(c=>c.imported), unmatched=[]
  const timedImports=[]
  let totalSec=0, generationSec=0, lastEnd=0, previous=-1
  const strict=options.strictDuration || options.lockedDuration || ['timed','strict_time'].includes(options.mode)
  function report(code,message,clipId='',dialogueId='',severity='error') {issues.push({severity,code,message,clipId,dialogueId})}
  if(!queue.length) report('empty_delivery','未找到可审计镜头')
  for(const [index,c] of queue.entries()) {
    const add=(code,msg,severity='error',dialogueId='')=>report(code,msg,c.id,dialogueId,severity)
    for(const item of c.unitIssues||[])add(item.code,item.message,item.severity==='review'?'warning':'error')
    if(!c.id || seen.has(c.id)) add('clip_id','镜号重复或为空')
    seen.add(c.id)
    const vendor=options.vendor || c.vendor
    const profile=vendor ? capabilityFor(vendor) : null
    if(vendor && !profile) add('unknown_vendor','未知厂商档案')
    const dur=Number(c.durationSec)
    if(!Number.isFinite(dur) || dur<=0 || (profile?.duration?.enum?.length && !profile.duration.enum.includes(dur))) add('invalid_duration','时长无效或不在厂商允许范围')
    if(Number.isFinite(dur) && dur>0) generationSec+=dur
    const edit=Number(c.editSec ?? dur)
    if(!Number.isFinite(edit) || edit<=0 || edit>dur) add('edit_duration',`剪辑需 ${edit} 秒，生成 ${dur} 秒；请核对取用区间或拆镜`)
    if(Number.isFinite(edit) && edit>0)totalSec=Math.round((totalSec+edit)*1000)/1000
    // Inserts affect program time only, never generation time.
    const advance=items=>{
      for(const item of list(items)){
        if(!Number.isFinite(item.startSec) || !Number.isFinite(item.endSec) ||
          Math.abs(item.startSec-lastEnd)>0.0005 || !(item.endSec>item.startSec)){
          add('timeline_gap','独立插入段未连续衔接')
          continue
        }
        totalSec=Math.round((totalSec+item.endSec-item.startSec)*1000)/1000
        lastEnd=item.endSec
      }
    }
    if(c.unit && c.imported)advance(c.insertsBefore)
    if(c.editSec!=null && (c.startSec==null || c.endSec==null))add('timeline_gap','缺少成片起止时码')
    if(c.startSec!=null && c.endSec!=null) {
      if(!Number.isFinite(Number(c.startSec)) || !Number.isFinite(Number(c.endSec)) || Math.abs(c.endSec-c.startSec-edit)>0.0005 || Math.abs(c.startSec-lastEnd)>0.0005) add('timeline_gap','时间码不连续或与片长不符')
      lastEnd=c.endSec
    }
    if(c.unit && c.imported)advance(c.insertsAfter)
    if(!planOnly) {
      if(!c.imported && (Array.isArray(c.bindings)||Array.isArray(c.referenceList)))
        for(const reason of attachmentIssues(c))add('attachment_mismatch',reason)
      // Recompute from the source and the actual camera evidence. Neither a
      // model-supplied style nor a hand-edited clipboard payload can self-certify.
      const style=source.toneStyle && !c.imported && c.shotMaster ? shotStyle(shotStyleInput(source,c),masterCamera(c),profile?.lang) : source.toneStyle
      if(c.shotMaster && style && c.shotMaster.style!==style && profile?.lang!=='en')add('style_changed','镜头主档与锁定风格不一致')
      checkText(c,profile,profile?.lang==='en' && /\p{Script=Han}/u.test(style) ? c.toneStyle : style,add)
    }
    const audio=c.audio || {}, post=audio.speechRoute==='post' || audio.mode==='post'
    const payload=clean(c.prompt), sound=soundOf(payload)
    if(!planOnly && payload){
      const actionText=payload.match(/^detailed_description:\s*(.+)$/mu)?.[1] ||
        withoutSpeech(payload.match(/【完整脚本】([^【\n]+)/u)?.[1]||'')
      const detail=actionText?.split(/。前[\d.]+秒/u)[0].replace(/[。！.\s]+$/u,'')
      if(c.staging){
        for(const [role,fields] of [['05',c.shotIR?.camera?.camera_motion],
          ...list(c.performances).map(p=>['06',{microTimeline:p?.micro_timeline}]),['11',{action:detail||c.action}]]){
          if(!fields)continue
          for(const message of stagingDefects(c.staging,fields)){
            issues.push({code:'staging_conflict',severity:'error',clipId:c.id,responsible_agent:role,message})
          }
        }
      }
      if(detail && list(source.characters).some(a=>a.name===detail))add('action_missing','详细动作只有人物姓名，请补充实际表演')
      for(const task of list(source.postTasks)){
        if(task.text && task.text.length>=4 && payload.includes(task.text))add('post_text_leak','后期字卡原文混入视频提示词，请移至后期制作任务')
      }
    }
    const tagged=c.imported?taggedSpeech(payload,edit):undefined
    const actual=c.unit?c.turns.map(t=>t.text):[...(tagged?.pieces||[]),...spoken(sound)]
    const pieces=post ? [clean(audio.dialogue)].filter(Boolean) : planOnly ? [clean(c.dialogue)].filter(Boolean) : actual
    if(post && actual.length && !planOnly) add('duplicate_audio','后期对白重复写入原生声音')
    if((audio.speechRoute==='none' || ['mute','ambience'].includes(audio.mode)) && (pieces.length || list(c.dialogueIds).length)) add('audio_route','无对白通道中存在对白')
    if(!planOnly && !c.imported) {
      if(audio.speechRoute==='native' && profile?.supports_audio===false) add('audio_route','模型不支持原生对白')
      for(const [key,label] of [['music','配乐'],['sfx','环境音']]) {
        const value=clean(audio[key]), route=audio[key+'Route']
        if(!value || !route) continue
        const section=key==='music' && /^non_diegetic_music:/mu.test(payload) ? payload.match(/^non_diegetic_music:(.*)$/mu)[1] : sound
        const found=words(withoutSpeech(section)).includes(words(value))
        if(route==='native' && !found && !(profile?.lang==='en' && /\p{Script=Han}/u.test(value))) add('audio_missing',`原生${label}未出现在最终正文`)
        if(route!=='native' && found) add('audio_route',`非原生${label}重复出现在正文`)
      }
    }
    if(!planOnly && !post && pieces.length && !c.imported && (audio.sourceMode || c.mode)==='voice_over' && voiceMode(withoutSpeech(sound))!=='voice_over') add('voice_mode','画外音标记丢失')
    const primary=pieces[0] || ''
    const window=speechWindow(c)
    if(window===null)add('speech_window','镜内发声窗口缺失、重复、越界或起止顺序无效')
    const available=window?Math.round((window.endSec-window.startSec)*1000)/1000:edit
    // The extractor already removed the speaker. A colon inside the line
    // (主簿白：…) must not discard spoken words from its time budget.
    const estimate=computeDialogueMinDuration({dialogue:primary && '发言：'+primary,voice_profile:{speaking_rate:/放慢语速|慢速/u.test(sound)?'slow':audio.rate}}).min_duration_sec
    const minSec=Number(c.minSec)>0 && (!primary || primary===clean(c.dialogue)) ? Number(c.minSec) : Math.max(Number(c.minSec)||0,estimate)
    const checkTiming=(minimum,spokenSec)=>{
      if(minimum>dur+0.0005) add('dialogue_too_long',`当前 ${dur} 秒，按动作或对白预算至少需要 ${minimum} 秒`)
      if(window!==null && (c.editSec!=null || window || pieces.length>1) && primary && spokenSec>available+0.0005)
        add('speech_window','剪辑取用 '+edit+' 秒，可发声 '+available+' 秒，预计发声 '+spokenSec+' 秒，请实测或复核跨镜声轨，不可截断对白',strict?'error':'warning')
    }
    // The pack does not certify speaker/rate or source IDs. Wait until the
    // verbatim fragment join below recovers them from the original script.
    if(c.imported && (c.editSec!=null || window || pieces.length>1) && primary){
      const cuts=post || planOnly ? undefined : tagged?.cuts
      timedImports.push({offset:unmatched.length,count:pieces.length,checkTiming,estimate,window,cuts,speaker:audio.speaker,add})
    }else checkTiming(minSec,c.clocks?.spokenSec ?? c.clocks?.speechSec ?? estimate)
    for(const id of list(c.eventIds)) if(!eventIndex.has(id)) eventIndex.set(id,index)
    if(c.imported) {for(const text of pieces) unmatched.push({text,clipId:c.id});continue}
    const ids=list(c.dialogueIds)
    if(ids.length>1 && pieces.length!==ids.length) add('ambiguous_dialogue','多段对白与引用数量不匹配')
    if(!ids.length && pieces.length) add('unmapped_dialogue','正文出现未分配的对白')
    for(const [j,id] of ids.entries()) {
      if(!track.has(id)) {add('unknown_dialogue','对白编号不存在','error',id);continue}
      const d=byId.get(id)
      const speaker=clean(audio.speaker || c.speaker)
      if(speaker && d.speaker && speaker!==d.speaker) add('speaker_changed','对白说话人发生变化','error',id)
      else if(!planOnly && !post && d.speaker && pieces[j]) {
        // Voice profiles contrast the speaker with other actors. Strip only
        // the comparison clause, retaining any actual dialogue attribution.
        const prefix=sound.slice(0,sound.indexOf(pieces[j])).split(/[。；;\n]/u).at(-1)
          .replace(/(?:与|和|跟)[^。；;：:“”\n]{1,80}?(?:区分|区别开来|不同)(?=[，,。；;：:\s]|$)/gu,'')
        const other=speakers.find(name=>name!==d.speaker && !d.speaker.includes(name) && prefix.includes(name))
        if(other && !prefix.includes(d.speaker)) add('speaker_changed',`原说话人 ${d.speaker}，正文疑为 ${other}`,'error',id)
      }
      const actualText=ids.length===1 ? pieces.join('') : pieces[j]
      if(actualText) track.get(id).push({text:actualText,clipId:c.id,index})
    }
  }
  // Legacy documents carry no immutable IDs. Match complete, consecutive spoken
  // fragments once, never search notes or reuse one hit for two source turns.
  if(external) for(const d of dialogues) {
    const expected=words(d.text)
    if(!expected) continue
    for(let i=0;i<unmatched.length;i++) {
      let joined=''
      for(let j=i;j<unmatched.length && !unmatched[j].used;j++) {
        joined+=words(unmatched[j].text)
        if(!expected.startsWith(joined)) break
        if(expected!==joined) continue
        for(let k=i;k<=j;k++) {
          unmatched[k].used=true
          unmatched[k].sourceLine=d
          track.get(d.id).push({...unmatched[k],index:k})
        }
        break
      }
      if(track.get(d.id).length) break
    }
  }
  for(const {offset,count,checkTiming,estimate,window,cuts,speaker,add} of timedImports){
    const fragments=unmatched.slice(offset,offset+count)
    if(fragments.length===1 && !fragments[0].sourceLine && !window){checkTiming(estimate,estimate);continue}
    const elapsed=[0]
    for(const {sourceLine,text} of fragments){
      if(speaker && sourceLine?.speaker && speaker!==sourceLine.speaker)add('speaker_changed','后期对白说话人发生变化','error',sourceLine.id)
      elapsed.push(elapsed.at(-1)+Math.round(oiiSpeechSeconds({...sourceLine,text})*1000))
    }
    const ms=elapsed.at(-1)
    checkTiming(ms/1000+OII_VOICE_PAD,ms/1000)
    if(window && cuts?.length>1)for(const cut of cuts){
      const start=Math.max(window.startSec,cut.startSec), end=Math.min(window.endSec,cut.endSec)
      const available=Math.max(0,Math.round((end-start)*1000))
      const required=elapsed[cut.from+cut.count]-elapsed[cut.from]
      if(!available || required>available)
        add('speech_window','子镜 '+cut.shot+' 可发声 '+available/1000+' 秒，预计发声 '+required/1000+' 秒，请核对切点或跨镜声轨',strict?'error':'warning')
    }
  }
  const missing=[], duplicates=[],changed=[]
  for(const d of dialogues) {
    const rows=track.get(d.id), want=words(d.text), got=rows.map(r=>words(r.text)).join('')
    if(!got) {missing.push(d.id);report('dialogue_missing',`未找到原文对白（第 ${d.line ?? '?'} 行，${d.speaker || '未署名'}）`,'',d.id);continue}
    if(got!==want) {
      const repeated=want && got.includes(want+want)
      ;(repeated ? duplicates : changed).push(d.id)
      report(repeated?'dialogue_duplicate':'dialogue_changed',repeated?'对白重复':'拼接后与原始台词不一致',rows[0].clipId,d.id)
    }
    if(rows[0].index<previous) report('dialogue_order','对白顺序与原稿不符',rows[0].clipId,d.id)
    previous=rows.at(-1).index
  }
  for(const row of unmatched.filter(r=>!r.used)) {
    const d=dialogues.find(x=>words(x.text)===words(row.text))
    if(d) {duplicates.push(d.id);report('dialogue_duplicate','原文对白重复',row.clipId,d.id)}
    else report('unmatched_dialogue','声音段引语无法对应原文，需核对是否改写或含制作说明',row.clipId,'','warning')
  }
  const absent=[],reversed=[]
  if(!external)for(const clip of queue){
    for(const id of list(clip.eventIds)){
      const event=events.find(e=>e.id===id)
      if(!event || list(event.dialogueIds).length)continue
      const conflict=reversedAction(event.text,clip.action)||reversedAction(event.text,clip.prompt)
      if(conflict){
        reversed.push(id)
        report('event_action_reversed','事件 '+id+' 动作相反：'+conflict,clip.id)
      }
    }
  }
  if(external && events.length) report('event_unverified','外部文本无事件编号，事件依赖需人工核对','','','warning')
  if(!external) for(const e of events) {
    const i=eventIndex.get(e.id)
    if(i==null) {absent.push(e.id);report('event_missing',`事件 ${e.id} 未分配`);continue}
    for(const dep of list(e.dependsOn)) if(!eventIndex.has(dep) || eventIndex.get(dep)>i) report('event_dependency',`事件 ${e.id} 的前置事件 ${dep} 缺失或晚于本事件`,queue[i].id)
    for(const id of list(e.dialogueIds)) if(track.get(id)?.some(row=>!list(queue[row.index]?.eventIds).includes(e.id))) report('event_dialogue','对白未分配给原始事件',queue[i].id,id)
  }
  const target=Number(options.targetSec ?? source.targetSec)
  if(target>0 && totalSec!==target) report('target_duration',`累计 ${totalSec} 秒，目标 ${target} 秒；请调整预算或审核改编，未自动删改台词`,'','',strict?'error':'warning')
  const total=dialogues.length,covered=total-missing.length-changed.length
  const result={total,covered,missing,duplicates,changed,percent:total?Math.round(10000*covered/total)/100:100}
  const coverage={...result,dialogues:result,events:{total:events.length,covered:external?null:events.length-absent.length,missing:absent,reversed,assigned:!external && !absent.length,verified:false,semantic_status:reversed.length?"blocked":"not_run"}}
  return {ok:!issues.some(i=>i.severity==='error'),planOnly,issues,coverage,totalSec,generationSec,clipCount:queue.length}
}
