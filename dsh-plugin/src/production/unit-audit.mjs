import {canon} from './asset-readback.mjs'
import {readAnnex} from './import-annex.mjs'
import {checkContinuity} from './continuity-readback.mjs'
import {readEditRecord,editSegments,checkEditTimeline} from './edit-map.mjs'
import {vendorCapabilities} from '../storyboard/vendor-capabilities.mjs'
import {indexBoard} from './board-readback.mjs'
import {timedSpeech} from './import-speech.mjs'
import {speechQuotes,withoutSpeech} from './speech-quotes.mjs'
import {splitUnits,unitHeader,phaseWindows} from './import-units.mjs'
// Import external timed U-sections as evidence. Never execute pasted commands,
// annex examples, quality checklists or emergency replacement prompts.
import {aliasErrors,readCopy} from '../exporters/copy-prompt.mjs'
import {dialogueLines} from './dialogue-lines.mjs'

import {attachSchedule,clockSeconds as seconds} from './import-schedule.mjs'
import {computeDialogueMinDuration} from '../storyboard/prompt-linter.mjs'
import {layoutErrors} from './scene-space.mjs'

// Only resolve narrative tags against names in the source script. A lone
// quotation, a different named speaker or a matching line in a pickup must
// never satisfy the main edit's lock.
function readTurns(text,cast){
  const turns=[]
  // Preserve the voice route when a speaker has an explicit audio label.
  text=text.replace(/([\p{L}\p{N}·_]+)[：:]\s*\[(OS(?:\/画外音)?|旁白|画外音|对白)\]\s*([“「『"])/giu,
    (_,name,kind,quote)=>(kind==='对白'?'':'画外音 ')+name+'：'+quote)
  const pattern=/([\p{L}\p{N}·_]{1,48})(?:[（(][^）)\n]*[）)])?[ \t]*[：:][ \t]*$/u
  let last=0,previousEnd=0
  for(const {text:line,index,end} of speechQuotes(text)){
    const m=text.slice(previousEnd,index).match(pattern)
    previousEnd=end
    if(!m)continue
    const tag=m[1]
    const start=index-m[0].length
    const fragment=text.slice(Math.max(last,start-150),start+tag.length).split(/\n|[。！？；]/u).at(-1)
    const context=fragment.replace(/\[[^\]\n]{1,40}\]/gu,'')
    last=end
    if(/^(?:Sound|SFX|音效|拟音|环境声|环境音)$/iu.test(tag))continue
    let speaker=tag
    // Resolve an exact bound alias only. Never strip the ID from an
    // unrelated tag or use the text of the line to guess its speaker.
    const ref=text[start-1]==='@' && tag.match(/^(CHAR_\d+)(?:_([\p{L}\p{N}_]+))?$/u)
    if(ref && cast.has('@'+tag))speaker=cast.get('@'+tag)
    else if(!cast.has(tag) && /说|喊|道|问|吼|答|补刀|甩锅|追问|叹|念|开口|低语|鞠躬/u.test(tag)){
      // A subject can precede coordinates or an action separated by commas.
      // Do not select the object of “A asks B” as the speaker.
      const clauses=context.split(/[，、,：:—]/u).reverse()
      for(const clause of clauses){
        const subject=clause.trim().replace(/^(?:画面?[左中右]|左前景|右前景|前\d+秒|第\d+秒)\s*/u,'')
        const name=[...cast.keys()].find(k=>subject.startsWith(k) || subject.startsWith('@CHAR_') && subject.split('_')[2]?.startsWith(k))
        if(name){speaker=cast.get(name);break}
        if([...cast.keys()].some(k=>subject.includes(k)))break
        if(clause===tag && !/^(?:微笑|嘴角|语调|像|低声|轻声|大声|含笑|笑|怒|缓缓|轻轻|冷冷|点头|摇头|开口|沉声)/u.test(tag))break
      }
    }else if(cast.has(tag))speaker=cast.get(tag)
    const voiceOver=/画外音|旁白|\bOS\b/iu.test(fragment) || /[（(]\s*(?:画外音?|旁白|OS)(?:[·，,]|\s*[）)])/iu.test(m[0])
    if(!cast.has(speaker) && /说|喊|答|问|嘟囔|开口|低语|画外音|旁白/u.test(tag)){
      // Use a named subject only. In "A asks B", B is not the speaker.
      const subjects=[...context.matchAll(/@CHAR_\d+(?:_[\p{L}\p{N}]+)?/gu)]
      let subject=subjects.at(-1)
      if(subjects.length===2 && /(?:冲向|扑向|走向|面向|向|抓住|搂住|抱住|望向|拦住)[^，。]{0,24}$/u.test(context.slice(0,subject.index)))subject=subjects[0]
      if(subject && !/(?:问|对|朝|向|看着|望向)\s*$/u.test(context.slice(0,subject.index))){
        const mapped=cast.get(subject[0])||cast.get(subject[0].split('_')[2])
        if(mapped)speaker=mapped
      }
    }
    if(!cast.has(speaker) && /说出|开口|哭喊|喊出|回答/u.test(tag)){
      const subject=context.split(/[，,]/u)[0].trim()
      const name=[...cast.keys()].find(n=>subject.startsWith(n))
      if(name)speaker=cast.get(name)
    }
    turns.push({speaker,text:line,...(voiceOver?{voiceOver:true}:{})})
  }
  return turns
}

// Imported free text may attach a verb to a declared Chinese alias. The
// original export and its signed read-back remain byte-for-byte strict.
function separateAliases(prompt,names){
  const [head,...body]=prompt.split('\n')
  const fixed=body.join('\n').replace(/@(?:CHAR|SCENE|SC|PROP|FRAME|LAYOUT|DETAIL|VAR|ASSET)_[\p{L}\p{N}_]+/gu,word=>{
    if(names.includes(word))return word
    const matches=names.filter(name=>word.startsWith(name))
    if(matches.length!==1)return word
    const tail=word.slice(matches[0].length)
    return /^(?:佩戴|戴|持|与|和|仅|无字|自然|假装|目光|淡定|憋笑|慈笑|缓缓|轻轻|抬手|拿起|坐下|站起|转身|开口|说|喊|问|答)/u.test(tail)
      ?matches[0]+' '+tail:word
  })
  return head+'\n'+fixed
}
const plain = s=>s.replace(/[\\*\x60]/gu,'').trim()
const norm = s=>s.normalize('NFKC').replace(/[\s\p{P}]/gu,(c,i,t)=>c==='.' && /\d/u.test(t[i-1]) && /\d/u.test(t[i+1])?c:'')
const timeRange=/(\d+:\d{2}(?:\.\d+)?)\s*[-–—~至]\s*(\d+:\d{2}(?:\.\d+)?)/u
const assetId=/(?:CHAR|SCENE|SC|PROP)_\d+/gu

// A native heading can wrap a reading copy with per-line source cues.
// Preserve those cues rather than averaging every speaker over the cut.
export function readNativeSound(c,failures,warnings){
  const prompt=c.copy_prompt||c.prompt||''
  if(c.speechWindow!==undefined || !/^(?:声音设计|音轨)[：:]/mu.test(prompt) ||
    !/^\s*(?:成片\s*)?\d[\d:.]*(?:s|秒)?\s*[-–—~至]\s*\d[\d:.]*(?:s|秒)?\s+/imu.test(prompt))return
  const add=(code,message,severity='blocker')=>(severity==='blocker'?failures:warnings).push(c.id+' '+message)
  const cast=new Map()
  const turns=readTurns(prompt,cast)
  for(const t of turns)cast.set(t.speaker,t.speaker)
  const unit={...c,prompt,phases:phaseWindows(prompt),segments:editSegments(c,()=>{})}
  const windows=timedSpeech(unit,turns,cast,add)
  if(!windows.length)return
  c.speechWindows=windows
  if(windows.length<turns.length)warnings.push(c.id+' 部分发言没有单独的发声窗，须逐句核对')
}

export function readLongUnits(text) {
  return readSections(text).units
}
export function readSections(text) {
  const lines=text.split(/\r?\n/u)
  const {units,pickups,visible,missingGroups}=splitUnits(lines)
  // An exact model_id AND channel on the same row can name a profile.
  // A brand, an alias or a fallback instruction alone cannot select one.
  const tables=visible.flatMap((line,i)=>{
    const m=plain(line).match(/^\|\s*模型\s*\|\s*([\w./-]+)\s*[（(]([\w.-]+)[）)]\s*\|$/u)
    if(!m)return []
    const mode=plain(visible[i+1]||'').match(/^\|\s*模态\s*\|\s*([\w-]+)\b/u)?.[1]
    return vendorCapabilities().filter(p=>p.model_id===m[1] && p.channel===m[2].toLowerCase()).map(p=>({id:p.id,mode}))
  })
  if(tables.length===1)for(const u of units){
    if(u.vendor)continue
    u.vendor=tables[0].id
    u.declaredMode??=tables[0].mode
    u.vendorSource='table'
  }
  const annex=readAnnex(text,units)
  const script=dialogueLines(text)
  const namesInScript=[...new Set(script.map(t=>t.speaker).filter(Boolean))]
  const cast=new Map(namesInScript.sort((a,b)=>b.length-a.length).map(x=>[x,x]))
  for(const u of units){
    const head=u.prompt.split('\n')[0]
    for(const [,name] of head.matchAll(/@CHAR_\d+_([\p{L}\p{N}]+)/gu)){
      const full=namesInScript.filter(x=>x.endsWith(name))
      if(!cast.has(name) && full.length===1 && name.length>=2)cast.set(name,full[0])
    }
  }
  for(const row of visible){
    const cells=plain(row).split('|').map(c=>c.trim())
    const id=cells.findIndex(c=>/^CHAR_\d+$/u.test(c))
    const name=cells[id+1]?.split(/[（(]/u)[0].trim()
    if(id>0 && name && cast.has(name))cast.set('@'+cells[id],name)
  }
  for(const u of units){
    for(const [alias,id,name] of u.prompt.split('\n')[0].matchAll(/@(CHAR_\d+)_([\p{L}\p{N}_]+)/gu)){
      const owner=cast.get('@'+id)
      if(cast.has(name) && (!owner || owner===cast.get(name)))cast.set(alias,cast.get(name))
    }
  }
  const spoken=text=>readTurns(text,cast)
  const seen=new Set(),boardIds=new Map(),owners=new Map(),aliases=new Map()
  for(const [i,u] of [...units,...pickups].entries()){
    const prompt=u.prompt
    const firstLine=prompt.split('\n')[0]
    const spec=plain(u.header+'\n'+u.metadata+'\n'+firstLine+'\n'+(prompt.split('\n')[1]?.match(/^\[([^\]]+)\]/u)?.[1]||''))
    const refLine=prompt.match(/References\s*[:：]([^\n]+)/iu)?.[1]||''
    const header=/^(?:绑定图 |References @)/u.test(firstLine)?firstLine:''
    const names=[...header.matchAll(/@(?:CHAR|SCENE|SC|PROP|FRAME|LAYOUT|DETAIL|VAR|ASSET)_[\p{L}\p{N}_]+/gu)].map(m=>m[0])
    const declared=plain(u.metadata).match(/(?:挂图清单|绑定图|References)\s*[：:]([^\n]+)/iu)?.[1]||''
    const refs=[...new Set([...([refLine,declared,header].join(' ')).matchAll(assetId)].map(m=>m[0]))]
    const declarations=[...plain(u.metadata).matchAll(/^[ \t]*-?[ \t]*nativeRef[ \t]*[：:][ \t]*(.*)$/gimu)]
    const slotPairs=line=>[...line.matchAll(/(?:\[?Image\s+(\d+)\]?)\s*=\s*@?((?:CHAR|SCENE|PROP|SC)_\d+[A-Z]?(?:_[\p{L}\p{N}_]+)?)/gu)]
    const inlineSlots=slotPairs(firstLine)
    const table=declarations[0]?.[1]||''
    const ordered=slotPairs(declared)
    const slots=declarations.length?slotPairs(table):ordered.length?ordered:inlineSlots
    u.slotIds=slots.map(m=>m[2])
    for(const id of u.slotIds)if(!refs.includes(id))refs.push(id)
    const prev=spec.match(/@(U\d+)_(?:尾帧|end_frame)/iu)?.[1].toUpperCase()
    const frameMode=names.some(n=>n.startsWith('@FRAME_'))||/\bFrames\b|I2V|延续帧|首尾帧|首帧静帧/iu.test(spec)
    const inferred=names.filter(n=>n.startsWith('@FRAME_')).length===2 || /start_end|首尾帧|尾帧静帧/iu.test(spec)?'start_end':frameMode?'i2v':refs.length||/References|ref_video/iu.test(spec)?'ref_video':'t2v'
    const modality=u.declaredMode || inferred
    const turns=spoken(prompt)
    const issues=[]
    const add=(code,message,severity='blocker')=>issues.push({code,message,severity})
    u.editRecord=readEditRecord(u.metadata,message=>add('edit_record',message))
    const orderAliases=line=>[...line.matchAll(/@(?:CHAR|SCENE|SC|PROP|ASSET)_\d+[\p{L}\p{N}_]*/gu)].map(m=>canon(m[0]))
    const order=ordered.length?ordered.map(m=>canon(m[2])):orderAliases(declared)
    const bound=orderAliases(firstLine)
    const checkOrder=(actual,expected)=>{
      if(!actual.length||!expected.length)return
      const i=Array.from({length:Math.max(actual.length,expected.length)},(_,j)=>j).find(j=>actual[j]!==expected[j])
      if(i!=null)add('slot_order','挂图槽 '+(i+1)+' 清单 '+(expected[i]||'缺失')+' 与正文 '+(actual[i]||'缺失')+' 不符')
    }
    checkOrder(bound,order)
    if(declarations.length)checkOrder(order.length?order:bound,slots.map(m=>canon(m[2])))
    if(/^绑定\s*\[Image/iu.test(firstLine) && !inlineSlots.length){
      const labels=[...firstLine.matchAll(/\[Image\s+(\d+)\]\s*([^、，,。｜|\s]+)/giu)]
      if(!slots.length||labels.length!==slots.length)add('slot_order','绑定名称与挂图槽数不一致')
      for(const [j,m] of labels.entries()){
        const id=slots[j]?.[2]
        if(+m[1]!==j+1||!id||!(id.endsWith('_'+m[2])||canon(id)===canon(m[2])))
          add('slot_order','挂图槽 '+(j+1)+' 清单 '+(id||'缺失')+' 与正文 '+m[2]+' 不符')
        else if(slots.filter(v=>v[2].endsWith('_'+m[2])).length>1)add('slot_ambiguous','挂图名称不唯一 '+m[2],'review')
      }
    }
    if(declarations.length && !(declarations.length===1 && u.postOnly && /^无挂图/u.test(table))){
      const slotUsage=inlineSlots.length?prompt.slice(firstLine.length):prompt
      const called=new Set([...withoutSpeech(slotUsage).matchAll(/\[Image\s+(\d+)\]/giu)].map(m=>Number(m[1])))
      const rest=slots.reduce((s,m)=>s.replace(m[0],''),table)
      if(declarations.length!==1 || !slots.length || /[^\s,，、|｜;；]/u.test(rest) ||
          new Set(u.slotIds).size!==slots.length)
        add('slot_order','nativeRef 需要唯一的 Image 槽位与资产映射')
      if(inlineSlots.length && inlineSlots.map(m=>m[1]+'='+m[2]).join()!==slots.map(m=>m[1]+'='+m[2]).join())
        add('slot_order','正文首行与 nativeRef 映射冲突')
      if(called.size!==slots.length || slots.some(m=>!called.has(Number(m[1]))))
        add('slot_order','正文 Image 序号与 nativeRef 声明不一致')
    }else if(!slots.length && /\[Image\s+\d+\]/iu.test(prompt) && !refs.length)
      add('copy_binding','正文含 Image 槽位但未提供可核对的挂图清单','review')
    if(slots.some((m,j)=>+m[1]!==j+1))add('slot_order','Image 槽位须从 1 起连续且不重复')
    const slotNames=plain(u.metadata).match(/^\s*-\s*绑定[：:]\s*([^｜|\n]+)/mu)?.[1]
    if(slotNames && slots.length){
      const expected=[...slotNames.matchAll(/@([\p{L}\p{N}_]+)/gu)].map(m=>m[1])
      if(expected.length && expected.join()!==u.slotIds.join())add('slot_order','绑定清单与 Image 槽位不一致')
    }
    if(u.annex){
      for(const key of ['takes','requiredMasks'])if(u.annex[key]!==undefined){
        if(u.editRecord[key]!==undefined && JSON.stringify(u.editRecord[key])!==JSON.stringify(u.annex[key]))add('edit_record','剪辑依据与附录冲突 '+key)
        else u.editRecord[key]=u.annex[key]
      }
    }
    u.segments=editSegments(u,message=>add('edit_source',message))
    for(const message of u.headerErrors)add('unit_header',message)
    if(u.declaredMode && ((frameMode && modality!==inferred) || (refs.length && modality==='t2v')))
      add('mode_binding','声明模态与实际绑定图或帧槽冲突')
    if(!Number.isFinite(u.startSec+u.endSec) || !prompt || !u.durationSec || !Number.isFinite(u.durationSec) || !(u.endSec>u.startSec))add('unit_incomplete','缺少可读投喂正文、时长或有效时间窗')
    if(seen.has(u.id))add('unit_duplicate','单元编号重复')
    seen.add(u.id)
    if(u.durationSec && Math.abs(u.reelEndSec-u.reelStartSec-u.durationSec)>.001)
      add('unit_duration','标称 '+u.durationSec+' 秒，源窗 '+(u.reelEndSec-u.reelStartSec).toFixed(2)+' 秒，须标明实际取用和独立插入时长','review')
    const missing=refs.filter(id=>!u.slotIds.some(s=>canon(s)===canon(id)||canon(s).startsWith(canon(id)+'_')) && !names.some(n=>canon(n)===canon(id) || canon(n).startsWith(canon(id)+'_')))
    if(names.some(n=>/^@(?:CHAR|PROP|SCENE|SC)_\d+$/u.test(n)))
      add('alias_legacy','已按原名读取简写资产，交付前需核对完整别名和场景变体','review')
    if(missing.length || frameMode && !names.some(n=>n.startsWith('@FRAME_')))add('copy_binding','缺少固定别名绑定头或实际输入帧 '+missing.join('、'))
    if(!names.length && /@(?:CHAR|PROP|SCENE|SC|FRAME)_/u.test(prompt))add('copy_binding','内联资产缺首行绑定头')
    if(names.length){
      const separated=separateAliases(prompt,names)
      if(separated!==prompt)add('alias_spacing','中文动作紧接别名，请在别名后加空格以明确边界','review')
      const problems=aliasErrors(separated,names.map(alias=>({alias})))
      if(problems.length)add('copy_inline',problems.join('，'))
      for(const name of names){
        const code=name.match(assetId)?.[0]?.replace(/^SC_/u,'SCENE_')
        // DAY/NIGHT/DAWN are different images of the same location.
        const variant=name.match(/^@SC(?:ENE)?_\d+_(DAY|NIGHT|DAWN|DUSK)(?:_|$)/u)?.[1]
        const id=variant?code+'_'+variant:code
        if(!id)continue
        if(aliases.has(id)&&canon(aliases.get(id))!==canon(name))add('copy_drift',id+' 全片别名不一致')
        aliases.set(id,name)
      }
    }
    if(frameMode && !/^(?:绑定图 |References @)/u.test(firstLine) && /\bReferences\s*[:：]/iu.test(prompt) && !refs.length)add('frame_reference_conflict','帧模式混入普通参考清单')
    if(frameMode && refs.length)add('frame_reference_conflict','帧模式正文同时列普通参考图，须区分静帧制图来源和实际视频上传槽')
    if(!u.pickup && prev && prev!==units[i-1]?.id)add('frame_source','尾帧引用并非紧邻上一个单元')
    if(prev && modality==='start_end')add('frame_source','承接尾帧与独立起止帧同时声明')
    const phases=phaseWindows(prompt)
    u.phases=phases
    if(!u.pickup)indexBoard(u,plain(u.board||u.metadata),boardIds,add)
    u.speechWindows=timedSpeech(u,turns,cast,add,script)
    if(!phases.length && prompt)add('unit_phase','缺少可核验的动作时间段')
    if(missingGroups.length && i===0)for(const g of missingGroups)add('unit_missing',g.id+' 有分镜但未找到投喂正文')
    let t=0
    const unmapped=[],masks=[]
    for(const {from,to,start,end,body} of phases){
      const lines=spoken(body).filter(t=>!u.speechWindows.some(w=>norm(w.text)===norm(t.text)))
      const budget=computeDialogueMinDuration({dialogue:lines.length?'发言：'+lines.map(t=>t.text).join('，'):'',speech_rate:/缓慢|温厚平缓|慢拍|哽咽/u.test(body)?'slow':'normal'})
      if(budget.min_duration_sec>end-start+0.001)
        add('speech_budget',from+'–'+to+' 对白建议预留 '+budget.min_duration_sec+' 秒，需试读或核对跨镜声音','review')
      const visual=withoutSpeech(body)
      const newView=/景别[：:]|反打|过肩|越肩|硬切|切至|切到|切回/u.test(visual)
      if(newView && /(?:双人|三人|多人)(?!床|沙发|座椅|餐桌|桌|位沙发)|双前景|过肩|越肩|对坐/u.test(visual) && !(/画(?:面)?左/u.test(visual) && /画(?:面)?右/u.test(visual)) && !/画外|被遮挡|前后重叠/u.test(visual))unmapped.push(from)
      const mask=visual.match(/(?:遮罩|后期叠字|跟踪替字)[：:]\s*([^。；，,]{1,60})/u)
      if(mask)masks.push({target:mask[1],start_sec:start,end_sec:end,action:'后期遮罩'})
      else if(/后期叠字|无字(?:面板|光幕|表格)|空白表格/u.test(visual) && !/后期遮罩秒数表/u.test(text))add('mask_pending',from+'–'+to+' 是画面时窗，缺少后期遮罩对象、跟踪区域或确切入出点','review')
      if(!body || !Number.isFinite(start+end) || Math.abs(start-t)>.001 || end<=start)add('unit_phase','单元内部时间码断开、重叠或逆序')
      t=end
      if(/硬切|切至|切到|(?:，|。)切(?=[\p{Script=Han}])/u.test(visual.replace(/^(?:硬切|切至|切到)/u,'')))
        add('cut_window','同一时间段又切换视点，需注明切点和新构图','review')
    }
    if(unmapped.length)add('cut_projection','多人或肩后机位缺少明确画左、画右或遮挡关系，需按平面图复核 '+unmapped.join('、'),'review')
    u.post_masks=masks
    if(phases.length && u.durationSec && Math.abs(t-u.durationSec)>.001)add('unit_phase','内部时间码终点与生成时长不符')
    if(!u.speechWindows.length && phases.length>1 && turns.length && !phases.some(m=>spoken(m.body).length))
      add('speech_window','对白未绑定到动作时间段，需说明各句发声时窗或后期音轨','review')
    const mapping=plain(u.metadata).match(/映射原镜\s*[:：]\s*([^｜|\n（(]+)/iu)?.[1]
    // A heading is a provenance reference, not exclusive ownership.
    // Several new edits may legitimately refer to the same original.
    const origin=plain(u.header).match(/原镜\s*[：:]?\s*(S\d+(?:\s*[-–—~至]\s*S?\d+)?)/iu)?.[1]
    u.origin=mapping?.trim()||origin||plain(u.header).match(/[（(](S\d+[a-z]?)[)）]/iu)?.[1]
    if(u.annex?.origin && u.origin && u.origin!==u.annex.origin)add('edit_record','原镜与剪辑附录不符')
    u.sourceShots=[]
    if(mapping && !u.pickup){
      for(const part of mapping.trim().split(/\s*[,，、;；]\s*/u)){
        const range=part.match(/^S(\d{1,6})(?:\s*[-–—~至]\s*S?(\d{1,6}))?$/iu)
        if(!range){add('unit_range','源镜编号或范围无法解析');break}
        const a=Number(range[1]),b=Number(range[2]||range[1])
        if(a>b || u.sourceShots.length+b-a>=800){add('unit_range','源镜范围无效或过大');break}
        for(let n=a;n<=b;n++){
          if(owners.has(n)){
            if(!issues.some(x=>x.code==='unit_overlap'))add('unit_overlap','与 '+owners.get(n)+' 重复认领源镜 S'+n+' 等，须按实际取用范围去重或标明拆分点')
          }else owners.set(n,u.id)
          u.sourceShots.push(n)
        }
      }
    }
    Object.assign(u,{modality,turns,mode:turns.length?'on_screen':'none',dialogue:turns.map(t=>t.text).join(''),speaker:'',
      bindings:refs.map(id=>({id,name:id})),unitIssues:issues})
  }
  attachSchedule(visible,units)
  for(const message of annex.errors)units[0]?.unitIssues.push({code:'appendix',severity:'blocker',message})
  const maskIds=new Set(units.flatMap(u=>u.post_masks.map(m=>m.target)))
  for(const [u,m] of annex.masks){
    if(maskIds.has(m.target))u.unitIssues.push({code:'mask_duplicate',severity:'blocker',message:'遮罩表和附录重复登记 '+m.target})
    else u.post_masks.push(m)
  }
  const timeline=units.length?checkEditTimeline(units,visible):null
  const continuity=checkContinuity({units,visible})
  return {units,pickups,visible,script,spoken,owners,timeline,continuity}
}

// Compare complete delivery sections before model batching. Evidence must be
// taken from the original, including Markdown escapes and unmodified dialogue.
export function unitFindings(text,parsed) {
  const out=[]
  if(/^###\s+镜头\s+/mu.test(text)){
    for(const [i,block] of text.split(/^###\s+镜头\s+/mu).slice(1).entries()){
      const header=block.split('\x60\x60\x60')[0]
      const match=block.match(/^\x60{3}(?:text|txt)?[ \t]*\n([\s\S]*?)^\x60{3}/mu)
      const payload=match?.[1].trim()||''
      const id=header.match(/镜号[：:]\s*([^\s｜]+)/u)?.[1]||String(i+1)
      const restored=readCopy(header,payload)
      if(restored.unitIssues?.length || !restored.copy_prompt && /挂图清单[：:]\s*\x60|模态：(?:i2v|start_end)/u.test(header)){
        const missing=!header.includes('<!-- film-bind ')
        out.push({category:'copy_binding',claim:id+(missing?' 缺少固定挂图别名校验凭据，旧稿或凭据已移除。请从原工程核对绑定后重新导出，禁止放行':' 固定挂图别名或正文回读不一致，禁止放行'),location:id,severity:'blocker',evidence:payload.split('\n')[0].slice(0,500)||header.split('\n')[0]})
      }
    }
  }
  if(!unitHeader.test(text))return out
  const {units,pickups,visible,script,spoken,owners,continuity}=parsed||readSections(text)
  const push=(category,claim,evidence,location,severity='blocker')=>{
    out.push({category,claim,evidence:evidence.slice(0,900),location,severity})
  }
  for(const item of continuity.observations){
    const location=item.unit||'L'+item.line
    push(item.code,location+' '+item.message,item.evidence,location,item.severity)
  }
  for(const u of [...units,...pickups]){
    for(const issue of u.unitIssues)push(issue.code,u.id +(u.pickup?' 补拍 ':' ')+issue.message,issue.evidence||(/^copy_|frame_reference/.test(issue.code)?u.prompt.split('\n')[0]||u.header:u.header),u.id,issue.severity)
  }
  const lines=text.split(/\r?\n/u)
  const shots=[]
  for (const line of visible){
    if(!line.startsWith("|"))continue
    const cells=plain(line).split('|').map(s=>s.trim())
    const sid=cells[1]?.match(/^S(\d+)\b/u)
    if(!sid)continue
    const unit=/\[UI_\d+/u.test(cells[1])?undefined:cells[1].match(/\bU\d+\b/iu)?.[0]
    const body=cells.slice(4).join(' ').split('对白：')[1]?.split(/；\s*音效/u)[0]||''
    const span=cells[2]?.match(timeRange)
    shots.push({sid:sid[0],unit,line,turns:spoken(body),start:span && seconds(span[1]),end:span && seconds(span[2])})
  }
  for(const m of text.matchAll(/^\x60{3}json\s*\n([\s\S]*?)^\x60{3}/gmu)){
    let data
    try{data=JSON.parse(m[1])}catch{continue}
    const plan=data?.layout??data
    if(!plan?.points || !(plan.furniture || plan.slots || plan.openings))continue
    for(const problem of layoutErrors(plan))push('layout_invalid',problem,m[1].trim(),'layout')
  }
  for(const pickup of pickups){
    const shot=shots.find(s=>s.sid===pickup.id)
    if(!shot && shots.length)push('pickup_unknown','补拍没有对应源镜',pickup.header,pickup.id)
    if(!shot)continue
    const signature=rows=>rows.map(t=>t.speaker+'\n'+norm(t.text)).join('\n')
    if(signature(shot.turns)!==signature(pickup.turns))
      push('pickup_dialogue','补拍与源镜发言人或对白不一致',pickup.header,pickup.id)
    if(Math.abs(shot.end-shot.start-pickup.durationSec)>.001)
      push('pickup_duration','补拍时长与源镜不同，请注明剪辑取用点',pickup.header,pickup.id,'review')
  }
  const byId=new Map(units.map(u=>[u.id,u]))
  const matches=(turns,t)=>turns.some(x=>x.speaker===t.speaker && norm(x.text).includes(norm(t.text)))
  for (const shot of shots){
    const owner=owners.get(Number(shot.sid.slice(1)))
    if(owner && owner!==shot.unit || shot.unit && !byId.has(shot.unit) ||
        shot.unit && byId.get(shot.unit)?.sourceShots.length && !owner)
      push('unit_owner',shot.sid+' 的分镜归属与单元映射不一致',shot.line,shot.sid)
    if(!byId.has(shot.unit))continue
    for(const t of shot.turns){
      if(norm(t.text).length<4 || matches(byId.get(shot.unit).turns,t))continue
      const found=units.filter(u=>matches(u.turns,t))
      if(found.length===1){
        push('unit_speech_moved',shot.sid+' 标在 '+shot.unit+'，同角色原句只出现在 '+found[0].id,shot.line,shot.sid)
        break
      }
    }
  }
  if(shots.length){
    const present=new Set(shots.map(s=>Number(s.sid.slice(1))))
    for(const u of units){
      if(u.sourceShots.some(n=>!present.has(n)))push('unit_missing_shot','映射的源镜在分镜中未找到，请核实是否只提交了节选',u.header,u.id,'review')
      const rows=shots.filter(s=>s.unit===u.id)
      if(!rows.length || !rows.every(s=>s.end>s.start))continue
      if(Math.abs(rows[0].start-u.startSec)>.001 || Math.abs(rows.at(-1).end-u.endSec)>.001 ||
         rows.some((s,i)=>i && Math.abs(s.start-rows[i-1].end)>.001))
        push('unit_edit_mismatch','分镜与成片时间窗不一致，需核对源镜剪辑取用点',u.header,u.id,'review')
    }
  }
  const board=shots.flatMap(s=>s.turns)
  const sound=units.flatMap(u=>u.turns)
  // Consume each spoken occurrence once. Adjacent fragments from one
  // speaker can restore a sentence, or a single take can cover several.
  const tracks=[false,true].map(voice=>sound.filter(r=>!!r.voiceOver===voice)
    .map(r=>({speaker:r.speaker,rest:norm(r.text)})))
  const take=(rows,t)=>{
    const target=norm(t.text)
    if(!target)return false
    for(let i=0;i<rows.length;i++){
      if(!rows[i].rest)continue
      let remaining=target
      for(let j=i;j<rows.length;j++){
        const row=rows[j]
        if(!row.rest || (t.speaker && row.speaker!==t.speaker) || row.speaker!==rows[i].speaker)break
        if(row.rest.startsWith(remaining)){
          const skipped=rows.slice(0,i).filter(r=>r.rest && !r.reported)
          for(const earlier of skipped)earlier.reported=true
          if(skipped.length)
            push('speech_order','请核对发言顺序或未对应的前句',t.text,'L'+t.line,'review')
          for(let n=i;n<j;n++)rows[n].rest=''
          row.rest=row.rest.slice(remaining.length)
          return true
        }
        if(!remaining.startsWith(row.rest))break
        remaining=remaining.slice(row.rest.length)
      }
    }
    return false
  }
  const carries=(rows,t)=>{
    let span=''
    for(const row of rows){
      span=row.speaker===t.speaker?span+norm(row.text):''
      if(span.includes(norm(t.text)))return true
    }
    return false
  }
  // A timed post-production take can be scheduled before its audio
  // exists. Keep the lock unresolved for review, never count it as verified.
  const postCues=visible.filter(line=>/后配|后期配|对齐|配入/u.test(line) && /原声|画外音|旁白|配音/u.test(line))
    .map(line=>({line,range:line.match(timeRange)}))
    .filter(c=>c.range && seconds(c.range[1])<seconds(c.range[2]) && units.some(u=>
      seconds(c.range[1])>=u.startSec && seconds(c.range[2])<=u.endSec && /后期配|后配/u.test(u.prompt)))
  for(const t of script){
    const track=sound.filter(r=>!!r.voiceOver===!!t.voiceOver)
    const matched=take(tracks[Number(!!t.voiceOver)],t)
    if(!t.locked){
      if(!matched && !t.voiceOver)push('speech_missing',(t.speaker||'未署名')+'的普通对白未按原词和发言人匹配，请核对删句、换人或分句',lines[t.line-1],'L'+t.line,'review')
      if(!matched && t.voiceOver)push('voice_pending','画外音原词未在投喂段匹配，请核实后配音轨',lines[t.line-1],'L'+t.line,'review')
      continue
    }
    if(!matched && t.voiceOver && postCues.length && !track.some(r=>norm(r.text)===norm(t.text))){
      const cue=postCues.find(c=>!c.used && (
        t.speaker && c.line.includes(t.speaker) ||
        /原声/u.test(lines[t.line-1]) && /父亲|爸爸|爸/u.test(t.text) && /(?:父亲|爸爸)(?:修复|生前)?原声/u.test(c.line)))

      if(cue){
        cue.used=true
        const span=seconds(cue.range[2])-seconds(cue.range[1])
        const minimum=computeDialogueMinDuration({dialogue:'发言：'+t.text}).min_duration_sec
        if(span+.001<minimum)push('voice_duration','锁定后配时窗过短，建议预留 '+minimum+' 秒',cue.line,'L'+t.line,'review')
        push('voice_pending',(t.speaker||'画外音')+'锁定原声已安排 '+cue.range[0]+' 后配，需按剧本逐字复核音轨',lines[t.line-1],'L'+t.line,'review')
        continue
      }
    }
    const missing=[]
    if(!t.voiceOver && board.length && !carries(board,t))missing.push('分镜')
    if(!matched)missing.push(t.voiceOver?'画外音轨':'投喂')
    if(missing.length)push('locked_dialogue_changed',(t.speaker||'未署名画外音')+'的锁定原话在'+missing.join('与')+'未完整匹配，须核对发言人、分句或后期音轨',lines[t.line-1],'L'+t.line)
  }
  if(script.length){
    for(const row of tracks.flat()){
      if(row.rest)push('speech_extra','投喂仍有未对应剧本的发言，请核实重复或改词',row.rest,row.speaker||'未署名','review')
    }
  }
  return out
}
