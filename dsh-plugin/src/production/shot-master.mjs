import {sourceProjection} from '../crew/facing-light.mjs'
import {locationSound} from './location-sound.mjs'
// Canonical, vendor-neutral projection. Build once from trusted role outputs,
// never from an LLM's proposed master, a rendered caption, or an audit opinion.
import {resolveToneStyle} from '../storyboard/prompt-linter.mjs'
import {describeLock,safeLock} from './spatial-fields.mjs'
import {cameraProse} from './optics.mjs'
import {fitsEdit} from './speech-clock.mjs'

const list=x=>Array.isArray(x)?x:[]
const text=x=>typeof x==='string'||typeof x==='number'?String(x).replace(/\s+/gu,' ').replace(/```/gu,'′′′').trim().replace(/[。；，,;]+$/u,''):''
const flat=x=>Array.isArray(x)?x.map(flat).filter(Boolean).join('、'):x && typeof x==='object'?Object.values(x).map(flat).filter(Boolean).join('；'):text(x)
const distinct=xs=>[...new Set(xs.map(text).filter(Boolean))]
const pick=(row,keys)=>Object.fromEntries(keys.filter(k=>row?.[k]!=null).map(k=>[k,structuredClone(row[k])]))
const opticalFields=['focal_length','full_frame_equivalent_mm','sensor_format','aperture','camera_height','camera_angle','shot_size','composition','focus_target','focus_point','depth_of_field','camera_motion','lighting','framing_must_include','lighting_contrast','light_quality','shadow_detail','lighting_change','color_temperature','white_balance','light_source']
const owner=Object.freeze({timing:'00',dialogue:'00',voice:'03',scene_id:'04',actors:'04',cut:'04',door:'04',camera:'05',delivery:'06',reference_ids:'10',action:'11'})

// Keep bilingual descriptions grouped: a comma inside a translation is NOT a
// boundary. Never remove a clause containing unrelated locked texture / genre.
function splitStyle(style){
  let depth=0,start=0
  const chunks=[]
  for(let i=0;i<style.length;i++){
    const ch=style[i]
    if(ch==='（'||ch==='(')depth++
    if(ch==='）'||ch===')')depth=Math.max(0,depth-1)
    if(!depth && /[，、,；;。]/u.test(ch)){chunks.push([start?style[start-1]:'',style.slice(start,i)]);start=i+1}
  }
  chunks.push([start?style[start-1]:'',style.slice(start)])
  return chunks
}
const depthCue=/(?:浅|深|大|小|中等?|极浅|极深)景深|背景(?:柔焦|虚化)|全景清晰|散景|\b(?:bokeh|(?:shallow|deep) (?:focus|depth of field|dof))\b/iu
const focusCue=/^(?:焦点(?:在|落|锁|对)|对焦|聚焦|focus (?:on|at))/iu
const tempCue=/(?:色温|白平衡|\b\d{3,5}\s*[kK]\b|\bwhite balance\b)/iu
const lightCue=/(?:[高中低]反差|[硬柔软]光|(?:high|low|medium)[- ]contrast|(?:hard|soft) lighting|[暖冷]?(?:顶|侧|逆|顺|主|补|烛|灯|窗|炉火|环境|钨丝|日|天)光|光源|暖光|冷光|吊灯|炉火|夕阳|晨光|夜光|\b(?:tungsten|sunlight|daylight|key light|backlight|lighting from)\b)/iu
const immutableCue=/胶片|电影|颗粒|皮肤|纹理|质感|写实|现实|时代|禁止|严禁|不得|no\b|film|grain|realism|texture|cinematic/iu
// One trailing style field per compiled shot. Keep decimal settings and
// the source document intact while joining separate style sentences.
const oneStyleLine=s=>s.replace(/。(?=\s*\S)/gu,'；')
export function shotStyle(global,camera={},lang='zh'){
  const base=resolveToneStyle({tone_style:text(global).replace(/^Tone & Style:\s*/iu,'')},{lang})
  const depth=text(camera.depth_of_field),focus=text(camera.focus_target || camera.focus_point)
  const light=flat(camera.lighting) || text(camera.light_source)
  const temp=text(camera.color_temperature || camera.white_balance) || (tempCue.test(light)?light:'')
  if(!depth && !focus && !light && !temp)return oneStyleLine(base)
  let result=''
  for(const [delimiter,part] of splitStyle(base)){
    const cue=part.trim()
    const local=(depth && depthCue.test(cue)) || (focus && focusCue.test(cue)) || (light && lightCue.test(cue)) || (temp && tempCue.test(cue))
    if(/^(?:禁止|严禁|不得|避免|不使用|no\b|avoid\b)/iu.test(cue)){result+=(result?delimiter:'')+part;continue}
    if(local && !immutableCue.test(cue))continue
    if(local && immutableCue.test(cue) && depth && depthCue.test(cue)){
      // In a mixed style phrase retain the film stock/texture and remove only
      // the overridable optical default, not the rest of the sentence.
      const remaining=part.replace(/(?:极|超|较)?(?:浅|深|大|小|中等?)景深(?:虚化)?(?:（[^）]*）)?|\b(?:shallow|deep) (?:depth of field|focus|dof)\b/giu,'').replace(/(?:与|和|配合|并用|采用|\s+and\s*)$/iu,'').trim()
      if(remaining)result+=(result?delimiter:'')+remaining
      continue
    }
    result+=(result?delimiter:'')+part
  }
  return oneStyleLine(result.trim() || resolveToneStyle({},{lang}))
}

// A description can mention live music, so strip only score cues not intended
// for the location track. Keep stage dialogue and actual instrument noises.
// A numeric schedule is authoritative for the full utterance. Strip only
// complete rate clauses, never a local beat, a range or quoted dialogue.
export function scheduledTone(tone,rate){
  if(typeof tone!=='string' || !Number.isFinite(Number(rate)) || Number(rate)<=0)return tone
  return tone.replace(/(?:“[^”]*”|「[^」]*」|"[^"]*")|(?:^|(?<=[，,。；;]))\s*(?:(?:整体|全句|全段|平均|总体)(?:语速)?|语速)?(?:约|为|控制在)?每秒约?\s*\d+(?:\.\d+)?\s*字(?:左右)?\s*(?:[，,。；;]|$)/gu,
    s=>/^[“「"]/u.test(s)?s:'').replace(/[，,]\s*$/u,'')
}

// Only a named, unconditional sync cue may promote an on-screen cloth
// movement into the empty effects lane. Verify it against the assigned
// original event, not a director's suggestion, setting or neighbouring row.
function clothCue(plain,actions,previous,context){
  const clauses=plain.split(/[。；;，,]/u).map(c=>c.trim()).filter(Boolean)
  const cues=clauses.map(c=>c.match(/^((床单|被单|窗帘|围巾|布料)(抖动|摆动)声)(与动作同步|随动作延续)$/u)).filter(Boolean)
  if(cues.length!==1)return ''
  const [cue,sound,item,movement,timing]=cues[0]
  const place=clauses.find(c=>/^来源为画内[\p{Script=Han}]{1,8}处$/u.test(c))
  // Never copy secondary, conditional recordings or negative instructions.
  if(!clauses.every(c=>c===cue || c===place || c==='无对白' ||
    !c.includes(item) && !c.includes(movement) && /^(?:不(?:添加|补造)[\p{Script=Han}]{1,8}声(?:等非原文音源)?|[\p{Script=Han}]{1,22}现场声仅在实际录得时保留)$/u.test(c)))return ''
  const stop=new RegExp('(?:取消|关闭|禁止|无需|不保留|不添加|不设|无|去掉|不得|不要)(?:任何|全部|所有)?(?:声音?|音效|动作声|拟音|现场声|'+item+'(?:'+movement+')?声)|(?:停止|不再)'+movement,'u')
  if([plain,...context].some(c=>typeof c==='string' && stop.test(c)))return ''
  const action=new RegExp(movement+'[\\p{Script=Han}]{0,12}'+item+'|'+item+'[\\p{Script=Han}]{0,6}'+movement,'u')
  if(!actions.some(row=>typeof row==='string' && row.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu,'')
    .split(/[。，,；;！？]/u).some(c=>action.test(c) && (!place || c.includes(place.slice(5,-1))) &&
      !/不|未|无|没|禁止|取消|停止|若|建议|假设|可能|准备|试图|想象/u.test(c))))return ''
  if(timing==='随动作延续' && (previous?.sfxRoute!=='native' ||
    ['mute','silent','silent_for_dubbing','post'].includes(previous.mode) ||
    ![sound+'与动作同步',sound+'随动作延续'].includes(previous.sfx)))return ''
  return cue
}

// An explicit room-tone cue can coexist with a native contact sound.
// A silent line is not permission to add a source.
export function roomTone(design,track,options,context=[],previous,sourceActions=context,locationFacts){
  if(options.audioMode!=='native_sync' || typeof design!=='string' || ['mute','silent','silent_for_dubbing','post'].includes(track.mode))return ''
  const silent=/(?:全片|全程|完全|绝对|保持)?(?:静音|无声|默片|寂静)|保持安静|(?:无|不|禁止|勿|拒绝|不要|不可|没有|不得|严禁|不设|无需|只留|去除|消除)[^。；，\n]{0,10}(?:环境声|环境音|环境底声|底噪|任何声音)|(?:仅|只)(?:保留|留|有)(?:对白|人声|台词)/u
  // A noiseless gesture can coexist with an explicitly requested
  // ambience. Do not use this exception for global silence or dialogue.
  const field=/(?:^|[。；;])(?:(?:手势|动作)为无声动作，)?(?:不(?:添加|新增|另设)(?:(?:掌声|脚步声|拍手声|摩擦声)或其他)?(?:动作音|动作音效|拟音)，)?保留自然现场环境声(?:，不新增(?:明确|具体|特定)音源)?[。；;]?$/u
  const quiet=/(?:^|[。；;])保留安静的现场声，不新增可辨认的音源[。；;]?$/u
  const ambientOnly=(field.test(design) || quiet.test(design)) && !track.sfx && [undefined,'none'].includes(track.sfxRoute)
  const withoutGesture=ambientOnly?design.replace(field,c=>c.replace(/(?:手势|动作)为无声动作，/u,'')):design
  const gestureContext=v=>ambientOnly && typeof v==='string'?
    v.replace(/(?:双手|十指|手臂|手掌|手指)无声地(?:摇动|挥动|摆动)/gu,''):v
  if([withoutGesture,...context.map(gestureContext)].some(v=>typeof v==='string' && silent.test(v)))return ''
  const plain=design.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu,'')
  if(/[“”「」『』"]/u.test(plain))return ''
  const onLocation=locationSound(design,track,previous,locationFacts)
  if(onLocation)return onLocation
  const clauses=plain.split(/[。；;]/u).map(v=>v.trim())
  if(track.sfx){
    if(track.sfxRoute!=='native' || /底噪|环境|仅保留|只保留|只留|禁止|静音|无声/u.test(track.sfx))return ''
    if(previous && /环境声(?:轻微)?延续/u.test(plain))
      return continuedAtmosphere(plain,track,previous,context)
    // A ban on designed effects does not mute the explicitly requested
    // natural bed. Keep the original prohibition beside the positive cue.
    const noDesign=/^不(?:另加|另设|添加|新增)设计音效[。.]?$/u.test(track.sfx.trim())
    const placed=/^[\p{Script=Han}]{1,8}轻放(?:在|到)?(?:地面|桌面|台面)(?:的)?(?:短促|轻微)?(?:接触)?声[。.]?$/u.test(track.sfx.trim()) &&
      !/不|禁止|无需|没有|无声/u.test(track.sfx)
    if(!noDesign && !placed && !/接触声|摩擦声|脚步声|布料声|敲击声/u.test(track.sfx))return ''
  }else if(!['none',undefined].includes(track.sfxRoute))return ''
  if(!track.sfx && !track.dialogue && plain===design && /(?:抖动|摆动)声/u.test(plain)){
    const cue=clothCue(plain,sourceActions,previous,context)
    if(cue)return cue
  }
  // Preserve an explicit timing qualification. A named atmosphere must
  // match this setting, not a neighbouring shot or an imagined new source.
  // A relative mix direction must remain a constraint, not a new source.
  // A quiet indoor bed is an actual cue. A relative balance direction
  // only constrains sound already present. Never invent a new sound source.
  if(clauses.some(c=>/^(?:关闭|去掉|抹去|移除|取消|停用)(?:所有)?(?:环境声|底噪|环境底声)/u.test(c)))return ''
  const noise=clauses.filter(c=>/环境声|底噪|环境底声/u.test(c))
  if(ambientOnly && quiet.test(plain) && !noise.length &&
    clauses.filter(c=>c.includes('现场声')).length===1 &&
    ![...context,plain].some(c=>typeof c==='string' && /(?:禁止|取消|没有|关闭|无|不(?:要|得|保留|添加|需要|用|设)|去掉|移除)(?:任何|所有|安静的|自然)?现场声/u.test(c)))
    return '安静的现场声，不新增可辨认的音源'
  if(noise.length===1){
    // A continuation plus a mix qualifier needs a real preceding bed.
    // The caller supplies previous audio only for an adjacent, matching scene.
    const follow=noise[0].match(/^([\p{Script=Han}]{1,8}(?:室|屋|厅|房|店|馆|间|楼道|车厢))环境声延续前镜[，,](?:保持)?(克制|轻微|微弱|低弱)(?:处理)?$/u)
    if(follow){
      const [,place,level]=follow
      if(track.sfx || previous?.sfxRoute!=='native' || typeof previous.sfx!=='string' ||
        ['mute','silent','silent_for_dubbing','post'].includes(previous.mode) ||
        /不|无|未|禁|勿|取消|若|建议|假设|可能|改为|待定/u.test(place) ||
        !context.some(t=>typeof t==='string' && t.includes(place)) ||
        [plain,previous.sfx,...context].some(t=>typeof t==='string' &&
          /停止|消失|中断|切断|去掉|取消|淡出|关闭|静音|无声|不再|禁止|不保留|不延续/u.test(t)))return ''
      const bed=place+'环境声'
      const layers=previous.sfx.split(/[。；;]/u).map(c=>c.trim()).filter(c=>/环境声|底噪|环境底声/u.test(c))
      return layers.length===1 && layers[0].replace(/(?:轻微|微弱|克制|低弱)(?:处理)?$/u,'')
        .replace(/延续[，,]?$/u,'')===bed?bed+'延续，'+level+'处理':''
    }
    if(ambientOnly && field.test(plain))return '自然现场环境声，不新增明确音源'
    // Retain both the mix constraint and the bed, never infer a new
    // source from a mention of time of day alone.
    const explicit=noise[0].match(/^((?:[春夏秋冬雨雪]夜|夜间|白天|清晨|午后|傍晚))环境声(?:保持)?(?:克制|轻微|微弱|低弱)，(?:只|仅)保留自然底噪(?:，不新增(?:具体|特定|明确)音源(?:或[\p{Script=Han}]{1,6}声音)?)?$/u)
    if(explicit && !track.sfx && context.some(v=>typeof v==='string' && v.includes(explicit[1])))return noise[0]
    // Only carry an explicit, named location bed. The caller supplies
    // previous audio only when the scene IDs agree. Never copy its foley.
    // Preserve an explicit bed and an explicit ban on invented foley.
    // Only a location confirmed in the source can supply this cue.
    const noFoley=noise[0].match(/^保留([\p{Script=Han}]{1,8}(?:室|屋|厅|房|店|馆|间|楼道|车厢))自然底噪，不另造(?:设备声|设备音|动作音|机械声|拟音)$/u)
    if(noFoley && !track.sfx && !/无|不|若|建议|假设|取消|可能|待定|禁止/u.test(noFoley[1]) &&
      context.some(v=>typeof v==='string' && v.includes(noFoley[1])))return noise[0]
    const named=noise[0].match(/^(保留)?(([\p{Script=Han}]{1,8}(?:室|屋|厅|房|店|馆|间|楼道|车厢))自然底噪)(延续)?(?:，不另造声源(?:或补充画外台词)?)?$/u)
    if(named && (named[4] || noise[0].includes('不另造声源'))){
      if(!!named[1]===!!named[4] || /无|不|若|建议|保留|假设|取消|可能|待定|禁止/u.test(named[3]))return ''
      if(named[1])return context.some(v=>typeof v==='string' && v.includes(named[3]))?named[2]:''
      if(previous?.sfxRoute!=='native' || typeof previous.sfx!=='string' ||
        ['mute','silent','silent_for_dubbing','post'].includes(previous.mode) || silent.test(previous.sfx))return ''
      return previous.sfx.split(/[；;。]/u).some(c=>c.trim()===named[2])?named[2]:''
    }
    const site=noise[0].match(/^保留(自然(楼道|走廊|教室|卧室|厨房|客厅|车厢)底噪)(?:，不(?:添加|新增|另设)[^。，；]{0,16}声源)?$/u)
    if(site && context.some(v=>typeof v==='string' && v.includes(site[2])))return site[1]
    const bed=noise[0].match(/^保留((?:克制|轻微|微弱|低弱)的(?:夜间|白天|清晨|午后|傍晚)?室内底噪)(?:，不强调具体音源)?$/u)
    const mix=noise[0].match(/^((?:夜间|白天|清晨|午后|傍晚)环境声保持(?:克制|轻微|微弱|低弱)|保持(?:克制|轻微|微弱|低弱)的(?:夜间|白天|清晨|午后|傍晚)环境声)(?:，不新增无依据音源)?$/u)
    const phrase=bed?.[1]||mix?.[1]||''
    const period=phrase.match(/夜间|白天|清晨|午后|傍晚/u)?.[0]
    const known=!period || context.some(v=>typeof v==='string' &&
      (v.includes(period) || (period==='夜间' && /夜里|夜晚|深夜|夜间/u.test(v))))
    if(known && bed)return bed[1]
    if(known && mix && !track.sfx)return '仅限已有'+mix[1].replace(/^保持(克制|轻微|微弱|低弱)的(.+环境声)$/u,'$2保持$1')+'，不额外添加声源'
  }
  const relative=clauses.find(s=>/^环境声(?:保持|应保持)?(?:克制|轻微|微弱|低弱)(?:，不(?:盖过|盖|遮盖|遮)对白)?$/u.test(s))
  if(!track.sfx && relative && clauses.filter(c=>/环境声|底噪/u.test(c)).length===1)
    return '仅限已有'+relative+'，不额外添加声源'
  const scoped=clauses.map(v=>v.replace(/^[\p{Script=Han}]{1,12}不强加音效，/u,'')).map(v=>v.match(/^((?:[\p{Script=Han}]{2,7})环境声(?:轻微延续|克制|延续前镜|延续且低于对白))(?=$|，(?:不盖对白|不新增特定音源)$)/u)).filter(Boolean)
  const matches=clauses.map(v=>v.match(/^(?:对白(?:结束)?后)?(?:只|仅)?保留((?:安静|轻微|微弱|自然)?(?:[\p{Script=Han}]{1,9}(?:室|屋|厅|房|店|馆|间|内|楼道|教室|卧室|车厢))?的?(?:轻微|微弱|低弱)?(?:自然底噪|自然环境底声|自然环境底噪|环境底声|室内底噪))(?=$|，(?:不额外|不添加|不重复|不补造|不另设|不新增|不盖))/u)?.[1]).filter(Boolean)
  if(scoped.length){
    if(scoped.length!==1 || matches.length)return ''
    const cue=scoped[0][1],place=cue.split('环境声')[0]
    if(!/(?:室|间|屋|楼道|车厢|教室|雨夜|雨天|雪夜|海边|街道)$/u.test(place) ||
      /不|无|没有|禁止|未|建议|若|如|说|音乐|掌声|人声/u.test(place) ||
      !context.some(t=>typeof t==='string' && t.includes(place)))return ''
    return cue.replace('延续前镜','延续')
  }
  if(matches.length!==1 || /说|喊|叫|哭|歌|乐|掌声|人声|如果|假设|建议|提案|待定|可能|取消|不要|忽略/u.test(matches[0]))return ''
  const after=clauses.some(v=>/^对白(?:结束)?后/u.test(v) && v.includes(matches[0]))
  if(after && (!track.dialogue || track.speechRoute!=='native'))return ''
  return (after?'对白后保留':'')+matches[0]
}

// Only carry a named bed over an action-only native track. Match an entire
// preceding cue and emit just the current direction, never the previous foley.
function continuedAtmosphere(design,track,previous,context){
  if(previous.sfxRoute!=='native' || typeof previous.sfx!=='string' || typeof track.sfx!=='string' ||
    [previous.mode,track.mode].some(m=>['mute','silent','silent_for_dubbing','post'].includes(m)))return ''
  const parts=s=>s.split(/[。；;，,]/u).map(p=>p.trim()).filter(Boolean)
  const cues=parts(design).filter(c=>c.includes('环境声'))
  const match=cues.length===1 && cues[0].match(/^([\p{Script=Han}、]{2,16})环境声(?:轻微)?延续(?:前镜)?$/u)
  if(!match || /不|无|未|禁|勿|取消|若|建议|假设|音乐|对白|人声|台词/u.test(match[1]))return ''
  const name=match[1],sources=name.split(/[与和、]/u)
  const action=parts(track.sfx)
  if(!action.length || !action.every((v,i)=>/^(?:轻微|微弱|细微)?(?:接触|摩擦|脚步|敲击|布料(?:摩擦|摆动|窸窣)?)声$/u.test(v) ||
    i>0 && /^与[^声]{1,24}同步$/u.test(v)))return ''
  if(sources.some(s=>!s || track.sfx.includes(s)) ||
    [design,previous.sfx,track.sfx,...context].some(s=>typeof s==='string' &&
      /静音|无声|停[止下]|消失|中断|消音|切断|淡出|只留|仅留|只保留|仅保留|禁止|不要|取消|不再|不延续|去掉|去除|没有|勿|不得|无(?:环境|音效)/u.test(s)))return ''
  const beds=parts(previous.sfx).map(s=>s.replace(/^(?:轻微|微弱|细微)(?:的)?/u,'')
    .replace(/(?:轻微|微弱|细微|低弱)?(?:、?(?:连续|持续|延续))?$/u,''))
  if(!beds.some(s=>s===name+'声' || s===name+'环境声' || name.endsWith('声') && s===name))return ''
  return cues[0].replace(/前镜$/u,'')
}

export function soundForShot(track,{previous,next}={}){
  if(track.tone){
    let tone=scheduledTone(track.tone,track.rate)
    // Remove only an internal check request that repeats an already
    // qualified voice proposal. Keep the source, speaker and dialogue intact.
    if(track.speechRoute==='native' && typeof tone==='string' && typeof track.timbre==='string'){
      const note=tone.match(/。声线无音频依据，建议03核对([\p{Script=Han}、]{2,16})的可逆提案是否符合整体设定。?$/u)
      if(note?.index>0 && /原文无音频[，,]稳定音色未定；可逆提案为/u.test(track.timbre) &&
        track.timbre.replaceAll('、','').includes('可逆提案为'+note[1].replaceAll('、','')+'的'))
        tone=tone.slice(0,note.index+1)
    }
    track={...track,tone}
  }
  if(typeof track.sfx!=='string' || track.sfxRoute!=='native')return track
  // Resolve only explicit adjacent sound bridges. Dialogue, quotations,
  // nonadjacent references and the original director notes stay untouched.
  const sound=track.sfx.replace(/“[^”]*”|「[^」]*」|"[^"]*"|(延续至|延续到|接至|接到|跨至|延至|承接|延续自?|接续自?|接自|沿用|上接|继续沿用|延用|下接|衔接至|切至|切到|切入|切|进入|留给|持续至|持续到|过渡到|过渡至)\s*(CLIP_\d+)\b(?:[ \t]+(?=的))?/gu,
    (match,cue,id)=>{
      if(!id)return match
      const forward=/[至到]$|^(?:下接|切入?|进入|留给)$/u.test(cue)
      return id===(forward?next:previous)?cue+(forward?'下一镜':'上一镜'):match
    })
  const fx=distinct(sound.split(/[。；，;]|(?<=声)(?:与|和)(?=轻音乐|[低深轻]?沉?钢琴|弦乐|配乐)/u).filter(s=>{
    if(!s || /^(?:[\p{Script=Han}]{0,5})(?:对白同期声|对白声|原声对白|台词声)$/u.test(s))return false
    if(/现场|演奏|琴键|琴弦|弹奏|收音机|街头|乐手|唱片机|电视机/u.test(s))return true
    if(track.music && s===track.music)return false
    return !/(?:配乐|轻音乐|背景音乐|钢琴(?:单音|旋律|压低|铺底)|弦乐(?:轻托|群|渐|相衬)|大提琴长音|BGM)/iu.test(s)
  })).join('；')
  return {...track,sfx:fx,sfxRoute:fx?'native':'none'}
}

// Only drop a redundant hold when the renderer emits the same window.
// Keep changed durations, new movement, negations and all position details.
export function cameraPathForTake(path,clip){
  const {editSec,durationSec}=clip
  if(typeof path!=='string' || !(editSec>0 && editSec<durationSec) || !fitsEdit(clip))return path
  return path.replace(/([，；,;])(?:素材余(?:量|段)|余下(\d+(?:\.\d+)?)秒)(?:继续保持|原位留稳|(?:保持|延续)(?:收势|收幅|原位|原姿态|原构图|原姿势|末态))(?=[。，；,;]|$)/gu,
    (full,_,length)=>length!=null && Math.abs(Number(length)+editSec-durationSec)>0.0005?full:'')
}

export function masterCamera(clip){
  const lock=clip.spatial?.lock
  const camera=pick({...lock?.optics,...clip.shotIR?.camera},opticalFields)
  if(!camera.shot_size && lock?.optics?.shot_size)camera.shot_size=lock.optics.shot_size
  if(lock?.optics?.camera_motion?.primary)camera.camera_motion=structuredClone(lock.optics.camera_motion)
  if(camera.camera_motion?.path)camera.camera_motion.path=cameraPathForTake(camera.camera_motion.path,clip)
  return {...camera,...pick({...clip.shotIR?.camera,...lock},['camera_anchor','camera_facing'])}
}

// Human-facing fields can reference stable IDs in the source data. Translate
// only registered IDs in the visual prose; never touch slots or quoted speech.
function visualNames(value,lookup){
  if(Array.isArray(value))return value.map(v=>visualNames(v,lookup))
  if(value && typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,visualNames(v,lookup)]))
  if(typeof value!=='string')return value
  return value.replace(/(?:不越过?|保持|沿|位于)?L\d{3}(?:_C\d{3}-C\d{3})?[^，。；\s]{0,8}轴(?:线)?[AB]?侧?/gu,'保持同侧取景')
    .replace(/@?([CLP]\d{3})(?!\d)/gu,(all,id,index,raw)=>{
      const n=lookup.get(id)
      if(!n)return all
      const before=raw.slice(0,index),after=raw.slice(index+all.length)
      return n.aliases.some(a=>a && a.length>=2 && (before.endsWith(a) || after.startsWith(a)))?'':n.name
    })
}

const notAnAction=/^(?:(?:本镜|当前镜头|此处|本场|画面中)?(?:无(?:需|人|对白|发言|听者|动作|交接|道具|物品|可见|相关|额外|变化|台词|反应|声源|打断)|不适用|无$|无。|同上|待核|待确认|未知|没有|不新增|无须)|(?:none|n\/a)\b)/iu
const instruction=/画外声源|没有听者|无需反应|不补写|不设计|不作|不额外|不替|本镜为说话|当前发言人|保持画外|无需交接|不再复述|不重复|前镜|上镜|下镜|台词|不跟读|不要|禁止|交给\d|焦距|光圈|\b\d+\s*mm\b|(?:^|[，。])切(?:至|到|回)|(?:配乐|后期|字幕|音效|环境声)/iu
const physical=/捧|端起|托住|握|接稳|接过|递|放置|提起|提着|牵|手|持有|持机|手持|收起|拎|触碰|放在|放下|放到|扶|揽|抱|交还|脱下|穿好|松开|按住|留在|不背|在地面|不在身上/u
function supplementary(v){return text(v).split(/[。；;]/u).filter(t=>t && !notAnAction.test(t) && !instruction.test(t) && !/[“”「」]/u.test(t))}
function uniqueAction(cues){
  const result=[]
  for(const cue of cues){
    const s=text(cue)
    if(!s || result.some(old=>old===s || (s.length>3 && old.includes(s))))continue
    result.push(s)
  }
  return result.join('；')
}
// Director and action writer may describe one continuous operation at
// different granularity. Only elide an ordered, fully witnessed sequence
// with a single visible owner. Preserve the original evidence in 04.
function coveredOperation(body,handoff,actor){
  if(!actor || !body.includes(actor))return false
  const normalize=line=>line.replace(/^[左右]掌(?=回|托)/u,s=>s[0]+'手')
    .replace(/^([左右]手)回(?:到并托住|到|托)/u,'$1回托')
    .replace(/接稳后$/u,'接稳')
    .replace(/^双手(?:共同|一起)/u,'双手')
    .replace(/^([左右]手食指)(?:停在|放在)快门(?:按钮)?上(?:而|但)?不(?:下压|按下)$/u,'$1就位但不按快门')
  const cues=handoff.split(/[，,]/u).map(normalize)
  if(cues.length<2 || !/^[左右]手.+接稳$/u.test(cues[0]) || !/^双手/u.test(cues[1]))return false
  const lines=body.split(/[，,。；;]/u).map(line=>normalize(line.startsWith(actor)?line.slice(actor.length):line))
  const at=lines.indexOf(cues[0])
  if(at<0)return false
  let cursor=at+1
  for(const cue of cues.slice(1)){
    // A fully specified destination may occur as a later landing pose.
    // Never strip object names, hand changes or a negative condition.
    const [move,goal,...extra]=cue.split('至')
    if(extra.length || !move)return false
    const index=lines.findIndex((line,i)=>i>=cursor && (line===cue ||
      /^双手(?:举机|举起.+|抬起.+|托起.+)$/u.test(move) && line.startsWith(move+'至') && (!goal || lines.slice(i+1).includes(goal))))
    if(index<0 || lines.slice(cursor,index).some(s=>/递|交换|松手|放下|接过|移交|交给|转交|换手|再次|重新/u.test(s)))return false
    cursor=index+1
  }
  return true
}
// Match a single named actor's ordered hand movements. Do not drop an
// unmatched transfer, a negation, or a cue involving a different hand.
function coversHandoff(body,handoff,actors,owner){
  const normalize=s=>s.replace(/把(?=.{1,12}(?:放|搁|交|递))/gu,'将')
    .replace(/松开(?:手)?(?=[，,。；;]|$)/gu,'松手').replace(/上(?=松手)/gu,'后')
    .replace(/空着双手/gu,'双手空着').replace(/([左右]手)、(?=再)/gu,'$1')
    .replace(/确认(?:车身|物体)?不(?:再)?(?:倾动|晃动|动)后/gu,'确认稳固后')
    .replace(/空手(?:走|跑|移|迈步)?到(?:画[左右])?/gu,'空手到')
  const covers=(line,cue)=>{
    if(line===cue)return true
    if(cue==='双手空着上前')return /^双手空着(?:大步)?(?:跨|走|迈)(?:入|向|到)[^，,]{0,10}前/u.test(line)
    // The same support may be more specific in the filmed placement.
    const at=cue.match(/^(.{2,24}(?:靠稳|放稳|搁稳))(在)?(.{1,8}(?:旁|上|边))$/u)
    return !!at && line.startsWith(at[1]) && line.endsWith(at[3]) &&
      /^(?:在)?[\p{Script=Han}]{0,5}$/u.test(line.slice(at[1].length,-at[3].length)) && !/不|未|另|换|改|没/u.test(line)
  }
  // In a semicolon-separated list the second clause may start directly
  // with a hand. Match the entire sequence under the same explicit subject.
  if(owner && /^[左右双]手/u.test(handoff)){
    const ordered=s=>normalize(s).replace(/([左右双]手)先(?=把|将)/gu,'$1')
      .replace(/收进随身衣袋/gu,'收进衣袋').replace(/,/gu,'，')
    const sequence=ordered(handoff),count=sequence.split('，').length
    if(count>=2 && !/没|不|未|无|别|禁止/u.test(sequence)){
      for(const part of ordered(body).split(/[。；;]/u)){
        const clauses=part.split('，')
        for(const [index,clause] of clauses.entries()){
          if(!clause.startsWith(owner))continue
          const span=clauses.slice(index,index+count).join('，')
          if(span.slice(owner.length).replace(/^(?:说话|开口|回答|反问|转身)时/u,'')===sequence)return true
        }
      }
    }
  }
  const actor=actors.find(n=>handoff.startsWith(n))
  if(!actor)return false
  const cues=normalize(handoff.slice(actor.length)).split(/[，,]/u)
  if(!/^(?:左|右|双)手/u.test(cues[0]) || cues.some(c=>!c))return false
  const lines=normalize(body).split(/[，,。；;]/u)
  let seen=0,active=false
  for(let line of lines){
    line=line.replace(/^(?:画[左中右]|画面[左中右]侧?)?(?:前景|后景|背景)?/u,'')
    const who=actors.find(n=>line.startsWith(n))
    if(who){
      active=who===actor
      if(!active && !/^空手到/u.test(cues[seen]))seen=0
      line=line.slice(who.length)
    }
    if(!active)continue
    const cue=cues[seen]
    if(covers(line,cue)){
      if(++seen===cues.length)return true
    }else if(seen && /^空手到/u.test(cue) && !who)active=false
    else if(seen && /手|递|接|取|提|握|放|交/u.test(line))seen=0
  }
  return false
}
// Only 11 authors the narrative. A missing sequence is a visibly marked
// fallback, never attributed to 11. Supplement rather than concatenate every
// actor's full timeline and the previous camera's framing.
export function actionFromCrew(dir,v,performances,plan,resolve,cast=[],neighbors={}){
  const seq=v.action_sequence || {}
  const beats=distinct([seq['起势']||seq.start,seq['物理过程']||seq.process,seq['变化']||seq.change,seq['落点']||seq.end].map(flat))
  const hide=new Set(list(dir.spatial_lock?.positions).filter(p=>p?.screen_side==='offscreen').map(p=>p.character_id))
  const body=beats.length?beats.join('，'):flat(dir.action || plan.action)
  // A reviewed three-beat take was already written against the director's
  // prop_handoff. Appending that ledger after the landing replays transfers
  // and even offscreen actions from earlier scenes. The final reviewer gets
  // both sources separately. Keep the legacy supplementation for fragments.
  if(neighbors.reviewedVideo && plan?.staging && beats.length>=3 &&
    [seq.起势||seq.start,seq.物理过程||seq.process,seq.落点||seq.end].every(v=>text(v))){
    let staged=body
    const timing=list(plan.staging.timeline),beat=timing[0]
    const frames=list(neighbors.images).filter(t=>t.shot_id===plan.id && t.task_type==='I2V_KEYFRAME')
    // A later touch in the process beat is not the pose at time zero.
    // Mark the transition only if the frame and both actors agree.
    if(beats.length===3 && timing.length===1 && beat.kind==='exchange' &&
      beat.startSec>0 && beat.endSec>beat.startSec && beat.endSec<=plan.staging.windowSec &&
      frames.length===1 && /双方手部(?:还|尚)?未(?:形成交接)?接触/u.test(frames[0].prompt) &&
      !/接触|接过|接稳/u.test(beats[0]) && /双方手部(?:在交接点)?接触/u.test(beats[1]) &&
      performances.length===2 && performances.every(p=>{
        const [a,b]=list(p.micro_timeline)
        const span=t=>String(t?.time).split('-').map(Number)
        const [zero,start]=span(a),[from,to]=span(b)
        return p.shot_id===plan.id && zero===0 && start===beat.startSec && from===start && to===beat.endSec &&
          /保持/u.test(a?.action) && /接触/u.test(b?.action)
      }))staged='起幅时，'+beats[0]+'，双方手部尚未接触。第'+beat.startSec+'秒至第'+beat.endSec+'秒，'+beats[1]+'。收幅时，'+beats[2]
    return {action:staged.replace(/@?[CLP]\d{3}(?!\d)/gu,id=>resolve(id)),beats}
  }
  const cues=[body]
  const detailed=beats.length>=3 && beats.some(s=>/[，；。]/u.test(s))
  const reaction=supplementary(dir.reaction)[0]
  if(reaction && !detailed)cues.push(reaction)
  for(const p of performances){
    if(!p?.character_id || hide.has(p.character_id))continue
    const actor=resolve(p.character_id)
    const listening=supplementary(p.listening_response)[0]
    const movement=list(p.micro_timeline).flatMap(m=>supplementary(m?.action || m?.motion || m))[0]
    const detail=detailed?'':(listening || movement)
    if(!detail || body.includes(detail))continue
    // A whole sentence may describe another person or an off-screen voice;
    // prefix the actor only to a bare motion, never to someone else's name.
    if(!actor || detail.includes(actor))cues.push(detail)
    else if(/^(?:微|略|轻|缓|目光|眼|视线|头|手|嘴|唇|眉|点头|停|抬|低|看|望|转|侧|闭|凝|皱|吸|呼|松|伸|收|垂|抓|捏|动作|肩|身)/u.test(detail))cues.push(`${actor}${detail}`)
  }
  const parts=text(dir.prop_handoff).split(/([。；;])/u)
  const actors=dir.prop_handoff?distinct([...list(dir.spatial_lock?.positions),...performances].flatMap(p=>{
    const member=p?.character_id && list(cast).find(c=>c.id===p.character_id)
    return p?.character_id?[resolve(p.character_id),...list(member?.aliases).filter(n=>n.length>=2)]:[]
  })).sort((a,b)=>b.length-a.length):[]
  const visible=[...new Set([...list(dir.spatial_lock?.positions),...performances]
    .map(r=>r?.character_id).filter(id=>id && !hide.has(id)))]
  const solo=plan?.staging && detailed && visible.length===1?
    [resolve(visible[0]),...list(list(cast).find(c=>c.id===visible[0])?.aliases)]
      .find(name=>name?.length>=2 && body.includes(name)):null
  for(let i=0;i<parts.length;i+=2){
    let handoff=supplementary(parts[i].trim())[0]
    if(!handoff)continue
    // An explicit next-shot cue stays in the director's record, not
    // after the current closing pose. Never strip mixed or unknown cues.
    const future=handoff.match(/^[^，,：:。；;]{1,24}留给\s*(CLIP_\d+)$/u)
    if(future && future[1]===neighbors.next && !/不|未|勿|禁止|避免|CLIP_.*CLIP_/u.test(handoff))continue
    handoff=handoff.replace(/^承接\s*(CLIP_\d+)(?=[，,])/u,(all,id)=>id===neighbors.previous?'承接上一镜':all)
    // A continuity proposal is review evidence, not an extra beat after the
    // video writer's closing pose. Keep it in the director's review input.
    if(/^\s*(?:【衔接提案】|(?:按|根据|依照)?衔接提案\s*[，,：:])/u.test(handoff))continue
    if(!physical.test(handoff) || /无(?:交接|转移)|不交接|不转交/u.test(handoff))continue
    if(detailed && physical.test(body) && !/(?:接稳|接过|递给|交给|撤[左右]手|松手|放下|放到|归还|腾出|交还|留在|不背|空手|在地面|不在身上)/u.test(handoff))continue
    const previous=/^[；;]$/u.test(parts[i-1])?parts[i-2].trim():''
    const names=actors.filter(n=>previous.includes(n))
    const owner=names.length===1 && previous.startsWith(names[0])?names[0]:null
    if(!coversHandoff(body,handoff,actors,owner) && !coveredOperation(body,handoff,solo))cues.push(handoff)
  }
  return {action:uniqueAction(cues).replace(/@?[CLP]\d{3}(?!\d)/gu,id=>resolve(id)),beats}
}

// In an aspect-ratio preamble the setting sometimes shares a sentence
// with a cast description. It must not stage an absent actor in every shot.
// Keep the source untouched, and only scope sections with a read-back ledger.
export function shotStyleInput(source,clip){
  const style=source.toneStyle
  if(!style || !source.aspectRatio || !source.evidence?.toneStyle || !clip.eventIds?.length)return style
  const events=list(source.events).filter(e=>clip.eventIds.includes(e.id))
  if(!events.length || events.some(e=>!Array.isArray(e.ledgerCast)))return style
  const visible=new Set(events.flatMap(e=>e.ledgerCast))
  const excluded=list(source.characters).filter(c=>!visible.has(c.id) && c.name?.length>=2 && style.includes(c.name))
  // An aspect-ratio preamble can describe an initial hold. Repeating it
  // in the look of a later shot can put a released object back in hand.
  // Only drop a standalone hold when a previous beat explicitly placed
  // the same named object. Preserve wardrobe, texture and the source.
  const first=source.events.indexOf(events[0])
  const history=source.events.slice(0,first).map(e=>e.direction||'').join('；')
  const released=[...history.matchAll(/(?:把|将)([^，。；“”]{1,16}?)(?:轻轻|慢慢)?(?:放在|放到|放回|放下|搁在|搁到|递给|交给)/gu)]
    .filter(m=>!/(?:未|没|没有|不|别|不要|不能|禁止|并未)\s*$/u.test(history.slice(0,m.index)))
    .map(m=>m[1])
  const stale=part=>released.length && /^(?:手里|手中|双手|左手|右手|怀里|怀中)?(?:端|拿|捧|抱|提|握|抓)着/u.test(part.trim()) &&
    !immutableCue.test(part) && released.some(name=>part.trim().endsWith(name))
  if(!excluded.length && !style.split(/[。；，]/u).some(stale))return style
  const keep=[]
  for(const sentence of style.split(/[。；]/u)){
    const parts=sentence.split('，')
    let omitted=false
    for(const part of parts){
      if(!part.trim() || stale(part))continue
      if(excluded.some(c=>part.includes(c.name))){omitted=true;continue}
      if(!omitted || immutableCue.test(part) || /光线|色调|暖色|冷色|逆光|灯光|影调|画幅/u.test(part))keep.push(part)
    }
  }
  return keep.join('，') || list(source.scenes).find(s=>events.some(e=>e.locationId===s.id))?.name || ''
}
// A match cut can start *after* a turn. Retain that distinction before the
// renderer strips editing directions. Require agreement across 04, 06 and 11.
function matchedOpening(clip){
  const {director,video}=clip.shotIR||{},lock=clip.spatial?.lock
  const seq=video?.action_sequence
  const start=/^(?:承接|延续)前镜[，,]([\p{Script=Han}]{1,12})侧身朝向([\p{Script=Han}]{1,16})(?=[，,；;。]|$)/u
  const match=start.exec(text(seq?.起势||seq?.start))
  if(!match || start.exec(text(clip.action))?.[0]!==match[0] || !clip.id || director?.shot_id!==clip.id ||
    video.shot_id!==clip.id || lock?.cut_type!=='match' || !/(?:不|勿|禁止|避免)(?:复演|重复)侧身/u.test(director.edit_cue))return
  const [raw,name,target]=match
  const visible=list(lock.positions).filter(p=>p?.screen_side!=='offscreen')
  const bindings=list(clip.bindings).filter(b=>b?.kind==='character' && b.name===name)
  const id=bindings[0]?.id
  if(!id || bindings.length!==1 || visible.length!==1 || visible[0]?.character_id!==id)return
  const poses=list(clip.performances).filter(p=>p?.character_id===id)
  const pose=poses[0],opening=text(list(pose?.micro_timeline)[0]?.action).split(/[，,；;。]/u)
  const parts=text(pose?.start_pose).split(/[，,；;。]/u)
  const held=opening[0].match(/^(?:(?:承接|延续)前镜(?:已)?|(?:仍然?|继续)?保持)(?:侧向|侧身朝向|侧身面向)([\p{Script=Han}]{1,16}?)的(?:已?落定|稳定|静止|原有)?(?:姿态|姿势|坐姿|站姿)$/u)
  if(poses.length!==1 || pose.shot_id!==clip.id || held?.[1]!==target ||
    !parts.some(s=>s.endsWith(target) && /^(?:身体|上身|侧身)(?:略|稍)?(?:朝向?|面向|侧向)(?:[东西南北左右]侧|身旁)?$/u.test(s.slice(0,-target.length))))return
  const looking=/^(?:视线|目光)(?:停在|落在|仍在)([\p{Script=Han}]{1,18})$/u
  const gaze=opening[1]?.match(looking)?.[1]
  return {raw,state:'起幅时，'+name+'已呈侧身朝向'+target+'的姿态',
    gaze:gaze && parts.some(s=>s.match(looking)?.[1]===gaze)?opening[1]:''}
}
export function buildShotMaster(source,clip,options={},lang='zh'){
  const lock=clip.spatial?.lock
  const names=new Map([...list(clip.bindings),...list(source.characters),...list(source.props),...list(source.scenes)].filter(r=>r?.name).map(r=>[r.id,{name:r.name,aliases:[r.name,...list(r.aliases)]}]))
  const camera=visualNames(masterCamera(clip),names)
  const actors=list(lock?.positions).map(p=>({...pick(p,['character_id','world_mark','screen_side']),...visualNames(pick(p,['facing','gaze_target']),names),name:names.get(p?.character_id)?.name}))
  const sound=pick(clip.audio,['speechRoute','mode','sourceMode','speaker','dialogue','timbre','accent','tone','rate','sfx','sfxRoute','music','musicRoute'])
  sound.dialogue??=clip.dialogue || '';sound.speaker??=clip.speaker || '';sound.mode??=clip.mode
  const cut={type:lock?.cut_type,in:lock?.match_in,out:lock?.match_out}
  const style=shotStyle(source.toneStyle?shotStyleInput(source,clip):clip.toneStyle || options.toneStyle,camera,lang)
  const opening=matchedOpening(clip)
  const action=opening?clip.action.replace(opening.raw,opening.state):clip.action
  return {id:clip.id,scene_id:clip.spatial?.sceneId || clip.shotIR?.director?.scene_id,duration_sec:clip.durationSec,owner,
    ...(lock?.layout?{layout:lock.layout,view:lock.view,cuts:lock.cuts}:{}),...(lock?.asymmetry?{asymmetry:lock.asymmetry}:{}),actors,camera,action:visualNames(action || '',names),sound,cut,style,door:lock?.door?structuredClone(lock.door):undefined,
    reference_ids:list(clip.bindings).map(b=>b.id)}
}

export function masterBlocking(master,clip){
  const lock=clip.spatial?.lock
  if(!safeLock(lock))return ''
  const resolver=id=>clip.bindings?.find(b=>b.id===id)?.name || master.actors.find(a=>a.character_id===id)?.name || id
  // The layout records a target, which need not be the initial gaze.
  // Only qualify it for an explicit, unique turn by the sole visible actor.
  const visible=master.actors.filter(a=>a.screen_side!=='offscreen')
  const actors=master.actors.map(a=>{
    // A compressed facing label can denote a seated pose. Do not repeat
    // a turn when start, end and performance all describe a steady gaze.
    const seated=/^(坐姿朝[东西南北])，转向([\p{Script=Han}]{2,8})$/u.exec(a.facing)
    if(seated && a.name && a.name===clip.speaker && clip.mode==='on_screen' &&
      visible.filter(p=>p!==a && p.name===seated[2] && p.world_mark===a.gaze_target).length===1){
      const poses=list(clip.performances).filter(p=>p.character_id===a.character_id)
      const pose=poses[0],name=seated[2],beats=list(pose?.micro_timeline)
      // A negative instruction about following another actor's turn
      // must not trigger a turn in our static blocking. Only exempt the
      // complete clause when the same gaze is confirmed at both ends.
      const steady=pose?.start_pose?.includes('视线落在'+name) && pose.end_pose?.includes('保持朝向'+name) &&
        pose.end_pose.includes('视线稳定落在'+name) && beats.some(b=>b?.action?.includes('目光不移')) &&
        beats.some(b=>b?.action?.includes('随'+name+'转向而不跟着转头'))
      const withoutNegatedTurn=text=>steady?text.replaceAll('随'+name+'转向而不跟着转头','')
        .replaceAll(a.name+'不随'+name+'转头','').replaceAll(a.name+'不跟着转头',''):text
      if(poses.length===1 && beats.length && pose.start_pose?.includes('身体'+seated[1].slice(2)) &&
         pose.start_pose.includes(name) && /视线|目光/u.test(pose.start_pose) &&
         (pose.end_pose?.includes('保持看向'+name) || steady) &&
         (master.action?.includes(a.name+'看着'+name) || steady && master.action?.includes(a.name+'目光已落在'+name)) &&
         !/转身|转向|转头|侧身|回头|扭头/u.test(withoutNegatedTurn([pose.start_pose,pose.end_pose,...beats.map(b=>b.action)].join('。'))) &&
         !withoutNegatedTurn(String(master.action)).split(/[，。；]/u).some(s=>s.startsWith(a.name) && /转身|转向|转头/u.test(s)))
        return {...a,facing:seated[1]}
    }
    // A listener's post-line lean belongs to the action beat, not the
    // static facing label. Require the same timing in both independent rows.
    const lean=/^(坐姿朝[东西南北])，(?:凑近|靠近)([\p{Script=Han}]{2,8})$/u.exec(a.facing)
    if(lean && clip.mode==='on_screen' && lean[2]===clip.speaker && a.name && a.name!==clip.speaker &&
      visible.filter(p=>p.name===clip.speaker && p.world_mark===a.gaze_target).length===1){
      const poses=list(clip.performances).filter(p=>p.character_id===a.character_id)
      const pose=poses[0],at=master.action?.indexOf(a.name+'等'+clip.speaker+'说完')
      if(poses.length===1 && at>=0 && !/前倾|凑近|靠近/u.test(master.action.slice(0,at)) &&
        /(?:前倾|凑近|靠近)/u.test(master.action.slice(at)) && pose.start_pose?.includes('身体'+lean[1].slice(2)) &&
        !/前倾|凑近|靠近/u.test(pose.start_pose) && /前倾|凑近|靠近/u.test(pose.end_pose) &&
        list(pose.micro_timeline).some(t=>/(?:收声|说完|话音结束)后[^；。]{0,20}(?:前倾|凑近|靠近)/u.test(t.action)))
        return {...a,facing:lean[1]}
    }
    const target=a.gaze_target
    if(visible.length!==1 || a!==visible[0] || !/^[\p{Script=Han}]{2,18}$/u.test(target||'') ||
       /^(?:视线|看|盯|目光|望|未|先|从|由|朝|向|起幅|收幅)/u.test(target))return a
    const parts=String(master.action||'').split(/[，。；,;]/u)
    const turns=parts.filter(v=>/(?:视线|目光)(?:转向|移向|移到)/u.test(v))
    if(turns.length!==1 || !/^(?:(?:随后|接着|然后|再)(?:把|将)?)?(?:视线|目光)(?:转向|移向|移到)/u.test(turns[0]))return a
    const place=target.replace(/背景$/u,'')
    const end=turns[0].replace(/^(?:(?:随后|接着|然后|再)(?:把|将)?)?(?:视线|目光)(?:转向|移向|移到)/u,'')
    const opening=master.action.startsWith('起幅时，') && matchedOpening(clip)
    const gaze=opening && master.action.startsWith(opening.state) && opening.gaze
    if(place.length<2 || !(end===place || gaze && end===place+'微笑' || end.startsWith(place+'时') || end.startsWith(place+'后') || end.startsWith(place+'、') || /^并(?:且)?(?:浮起|露出|绽开|保持|微笑|笑)/u.test(end.slice(place.length)) && end.startsWith(place)))return a
    const start=parts.slice(0,parts.indexOf(turns[0])).find(v=>/^(?:视线|目光)(?:朝向|落在|停在|望向|看向)/u.test(v)) || gaze
    if(!start || start.includes(place))return a
    const initial=/^(?:视线|目光)(?:朝向|落在|停在|望向|看向)[\p{Script=Han}]{1,18}$/u.test(start)?'起幅'+start+'，':''
    return {...a,gaze_target:initial+'视线转向后的目标为'+target}
  })
  const positions=describeLock({...lock,positions:actors,door:master.door},resolver,{positionsOnly:true})
  // Match cuts can carry an occupied hand / contact across the cut. Other
  // transitions may refer to an entirely different shot, not this setup.
  const contact=master.cut.type==='match'?supplementary(master.cut.in).filter(s=>physical.test(s) && !master.action.includes(s) && !/构图|机位|近景|特写|画外|取景框|反打/u.test(s) && !master.actors.some(a=>a.screen_side==='offscreen' && [a.name,a.character_id].some(n=>n && s.includes(n)))):[]
  // A match-in describes the first frame. Attaching it unqualified to
  // the whole shot can freeze a hand after the action has already moved it.
  const first=clip.startSec===0 && /^首镜(?:建立)?[：:]/u.test(contact[0]||'')
  // Strip the previous shot's structural label only in the compiled
  // opening. Preserve match_in/out verbatim in the director's record.
  if(!first && contact.length)contact[0]=contact[0].replace(/^\s*(?:前镜)?收幅[：:]\s*(?=\S)/u,'')
  const carry=contact.length?(first?'':'起幅承接前镜：')+distinct(contact).join('，'):''
  return distinct([positions,carry]).join('；')
}

// Preserve the approved quote verbatim. A bare projection in a key-light
// field is ambiguous after flattening it beside the cast-shadow field.
export function lightPositionLabel(optics,lock){
  const key=optics.lighting?.key_light
  if(typeof key!=='string' || !/主光/u.test(key) || /补光|阴影|反光|影子|投向画|照向画|影像/u.test(key) ||
    /旋转|镜像|翻转|环绕/u.test([optics.camera_angle,optics.camera_motion?.primary].join(' ')))return ''
  const p=sourceProjection(lock,key)
  const side=key.match(/机位[中下]投影位于画面([左右])侧/u)?.[1]
  if(!p || p.side!==side || !new RegExp('阴影(?:投向|落向|投往)画面'+(side==='左'?'右':'左')+'侧','u').test(optics.shadow_detail))return ''
  return '主光来向（此处投影指灯位在画面中的位置）：'
}

export function masterCameraText(master,clip,lang){
  const lock=clip.spatial?.lock, optics=master.camera
  const lens=cameraProse(optics,lang)
  const positions=safeLock(lock)?masterBlocking(master,clip):!lens && clip.spatial?.camera
  // English instructions already include composition and the key light.
  const extra=lang==='en'?[flat(optics.lighting?.fill_light)]:[flat(optics.composition),
    lightPositionLabel(optics,lock)+flat(typeof optics.lighting==='object'?{...optics.lighting,color_temperature:undefined}:optics.lighting)]
  return distinct([lens,positions,...extra]).join(lang==='en'?'; ':'；')
}
