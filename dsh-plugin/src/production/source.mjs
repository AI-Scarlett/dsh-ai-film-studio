// Deterministic intake. Line numbers always refer to the original document;
// scene directions, production notes and reference prompts are not speech.
import {parseOii} from './oii-source.mjs'
import {plainEvidence,sceneLocation} from './screenplay.mjs'
import {familyEvidence} from './plain-cast.mjs'
const id = (prefix, n) => prefix + String(n).padStart(3, '0')
const uniq = a => [...new Set(a.filter(Boolean))]
const clean = value => String(value ?? '').trim().replace(/^(?:#{1,6}\s*|[⚬●○•△▲◆►>-]\s*|\*\s+)+/u,'').replace(/\*\*/gu,'').trim()
const number = value => {
  if (/^\d+$/u.test(value)) return Number(value)
  const digit = s => '零一二三四五六七八九'.indexOf(s)
  if (!value.includes('十')) return digit(value)
  const [a,b] = value.split('十')
  return (a ? digit(a) : 1)*10 + (b ? digit(b) : 0)
}
const time = str => str.split(/[:：]/u).reduce((acc,n)=>acc*60+Number(n),0)
const rangePattern = /(\d{1,3}[:：]\d{2}(?:[:：]\d{2})?)\s*[-–—至~～]\s*(\d{1,3}[:：]\d{2}(?:[:：]\d{2})?)/u
function timing(value) {
  const span = value.match(rangePattern)
  return {startSec:span ? time(span[1]) : null, endSec:span ? time(span[2]) : null}
}
function seconds(value) {
  const clock=value.match(/\d{1,3}[:：]\d{2}(?:[:：]\d{2})?/u)
  if (clock) return time(clock[0])
  const units=[...value.matchAll(/(\d+(?:\.\d+)?)\s*(小时|分钟?|秒|[hms])/giu)]
  return units.reduce((total,[,n,unit])=>total+Number(n)*(/小时|h/iu.test(unit)?3600:/分|m/iu.test(unit)?60:1),0) || null
}

function intentFor(options) {
  const input=options.intent || {}
  const raw=options.mode || input.mode
  const mode=raw==='timed' ? 'strict_time' : ['faithful','director','strict_time','free'].includes(raw) ? raw : 'faithful'
  const locks={dialogue:mode==='faithful',events:mode!=='free',identity:true,appearance:true,relationships:true,costume:true,toneStyle:true,voice:true,quantity:true,revealOrder:true,shotCount:false,shotDuration:false,camera:false}
  for (const key of Object.keys(locks)) {
    const flag=options.locks?.[key] ?? input.locks?.[key]
    if (typeof flag==='boolean') locks[key]=flag
  }
  const allow=key=> (options[key] ?? input[key] ?? (mode==='free'))===true
  return {mode,locks,allowTrim:!locks.dialogue && allow('allowTrim'),allowNewEvents:!locks.events && allow('allowNewEvents'),allowDubbing:allow('allowDubbing')}
}

const actHeading=/^第\s*([一二三四五六七八九十零\d]+)\s*幕/u
const shotHeading=/^【?(?:镜头|分镜|SHOT)\s*([A-Z]?\d+|[一二三四五六七八九十]+)(?=[】·：:｜|.、\s（(-]|$)\s*[】·：:｜|.、\s-]*([^】（(｜|]*)/iu
const shotField=/^【?\s*(人物对话|人物对白|人物台词|对话|对白|台词|人物表情与微动作|表情与微动作|人物动作|画面与动作|动作描述|表演|动作|画面|景别与运镜|景别|摄影机运动|运镜|机位|镜头语言|视频提示词|画面提示词|参考资产|挂图清单|参考素材|参考图|环境音|音效|配乐)\s*(?:】\s*[：:]?|[：:]\s*】?)\s*(.*)$/u
const fieldType=label=> /对话|对白|台词/u.test(label)?'dialogue':/参考|挂图/u.test(label)?'refs':/景别|运镜|机位|摄影机|镜头语言/u.test(label)?'camera':/提示词/u.test(label)?'prompt':/音效|环境音/u.test(label)?'sfx':label==='配乐'?'music':'action'
const assetHeading=/^【?(角色|人物|场景|道具|物品)\s*([A-Za-z]?\d+|[A-Z]|[一二三四五六七八九十]+)\s*[:：]\s*([^】]+)】?(.*)$/u
const kinds={角色:'characters',人物:'characters',场景:'scenes',道具:'props',物品:'props'}
const prefix={characters:'C',scenes:'L',props:'P'}
const nonSpeaker=/^(?:片名|标题|剧名|故事|梗概|本集|台词|对白|对话|场景|字幕|镜头|物品|道具|服装|人物|声音|音效|配乐|画面|时间|动作|特写|旁注|环境|提示词|运镜|景别|角色|地点|背景|剧情|说明|参考|风格|时长|画幅|场次|导演|编剧|转场|内景|外景|BGM|SFX|INT\.|EXT\.|https?\b|summary\b|retention_analysis|detailed_description|overall_soundscape|non_diegetic_music)/iu
const voice=/(?:旁白|画外音?|独白|心声|内心|\b(?:V\.?O|O\.?S)\b|voice[-_ ]?over)/iu
export function speech(value) {
  if(/^(?:内外景|状态锁|情绪标注|结尾钩子|环境描述|情绪提示|镜头提示|时空信息|单集时长|集数|原型|题材|叙事结构|核心叙事手法)\s*[:：]/u.test(value))return null
  value=value.replace(/^【([^】]+)】(?=[（(:：])/u,'$1').replace(/^【([^】]+)】\s+(?=\S)/u,'$1：')
  const m=value.match(/^([^：:（(，。！？“”「」]{1,32}?)\s*(?:[（(](.*?)[）)])?\s*(?:[：:]\s*|(?=[“「]))(.+)$/u)
  if (!m || nonSpeaker.test(m[1]) || /^(?:\d+|.*反应|全景收尾|.*描写|.*公式|.*说明)$/u.test(m[1].trim())) return null
  const [,raw,direct='',line]=m
  if (!value.includes('：') && !value.includes(':') && !direct && !/(?:说|道|问|答|喊|呼)$/u.test(raw)) return null
  if (!direct && /^(?:她|他|我|你)?(?:在|有|看见|听到|看到).{3,}/u.test(raw)) return null
  const before=line.match(/^[（(]([^）)]+)[）)]\s*(?=\S)/u)
  const direction=[direct,before?.[1]].filter(Boolean).join('，')
  const off=voice.test(raw+' '+direction)
  const speaker=raw.replace(/^(?:画外音|旁白|独白)\s*[/／·-]\s*/u,'').replace(/(?:惊呼|喊道|说道|问道|答道|低声说|说|画外音|旁白|[ ·/／-](?:V\.?O\.?|O\.?S\.?))$/iu,'').trim() || raw.trim()
  const text=line.slice(before?.[0].length || 0).trim().replace(/^(?:“([\s\S]+)”|「([\s\S]+)」|『([\s\S]+)』|"([\s\S]+)")[。.]?$/u,(_,a,b,c,d)=>a||b||c||d)
  if (!text || !speaker) return null
  return {speaker,text,mode:off?'voice_over':'on_screen',direction:direction || (speaker!==raw ? raw : '')}
}

function heading(value) {
  const h=value.replace(/^[一二三四五六七八九十\d]+\s*[、.．]\s*/u,'')
  if(/^场次信息$|^第[一二三四五六七八九十\d]+集(?:共|《.*》[:：])/.test(h))return 'story'
  if (actHeading.test(h) || /^(?:完整.*分场脚本|剧本正文|完整剧本|分场剧本|分场脚本|第[一二三四五六七八九十\d]+[场集]|场次\s*\d+|\d+-\d+\s|剧本$|正文$|INT\.|EXT\.)/iu.test(h)) return 'screenplay'
  if (shotHeading.test(h) || /^(?:分镜视频生成提示词|分镜脚本|导演分镜|参考分镜|完整复刻脚本.*分镜)/u.test(h)) return 'storyboard'
  if (assetHeading.test(h) || /^(?:角色资产|场景空镜资产|核心资产提示词|关键道具资产|人物小传|角色设定$|人物设定$)/u.test(h)) return 'assets'
  if (/^(?:AI\s*创作|全局视觉风格|subject_definitions:|视频提示词包)/u.test(h)) return 'prompts'
  if (/^(?:💡|实操防|避坑指南|注意事项|制作说明|附录)/u.test(h)) return 'notes'
  if (/^(?:故事类型|创作方法|故事大纲$|故事梗概$|核心素材清单|需要准备)/u.test(h)) return 'story'
  return ''
}

/** Parse source evidence without interpreting quoted examples as screenplay lines. */
export function parseSource(text,options={},corrections=[]) {
  const lines=String(text ?? '').replace(/^\uFEFF/u,'').split(/\r\n?|\n/u)
  const doc={title:clean(options.title),type:'empty',sections:[],acts:[],dialogues:[],events:[],shots:[],characters:[],scenes:[],props:[],toneStyle:'',musicBrief:'',voiceBrief:'',sfxBrief:'',targetSec:null,intent:intentFor(options),issues:[],evidence:{}}
  if(parseOii(doc,lines,{clean,speech,corrections}))return doc
  const exported=lines.slice(0,5).some(raw=>/^>\s*(?:编剧草稿 v\d+|未完成断点).*未经人工批准/u.test(raw)) && lines.some(r=>/^##\s+\S+　/u.test(r))
  const explicit=exported || lines.some(raw=>heading(clean(raw))==='screenplay')
  const promptPack=lines.some(raw=>/^\*\*(?:投喂正文|待修复草稿)/u.test(raw.trim()))
  const inlineScript=!promptPack && lines.some(raw=>heading(clean(raw))==='storyboard') && lines.some(raw=>{
    const f=clean(raw).match(shotField)
    return f && fieldType(f[1])==='dialogue' || /^主体动作\s*[/／]\s*表情[：:]/u.test(clean(raw))
  })
  const implicit=!explicit && !inlineScript && !promptPack && lines.some(raw=>!heading(clean(raw)) && speech(clean(raw)))
  const issue=(severity,message,line)=>doc.issues.push({severity,message,line})
  const field=(key,value,line)=>{
    if (doc[key] || !value) return
    doc[key]=value
    doc.evidence[key]={line,text:lines[line-1]}
  }
  let section,act=null,asset,shot,currentField,episode,scene,card
  const open=(type,line,title)=>{
    if (section) section.endLine=line-1
    section={type,title,line,startLine:line,endLine:lines.length}
    doc.sections.push(section)
    asset=null; shot=null; currentField=''
    if (type!=='screenplay') act=null
  }
  const references=[]
  const embedded=new Map()
  const registerLine=(say,line,event,shotId)=>{
    const dialogue={id:id('D',doc.dialogues.length+1),...say,line,act:event.act,eventId:event.id,...(shotId?{shotId}:{})}
    event.dialogueIds.push(dialogue.id)
    doc.dialogues.push(dialogue)
    if (/[（(]\s*[/／]|[/／]\s*[^）)]{1,24}[）)]|待定|待确认|二选一|\[待填/u.test(say.text)) issue('error',`${dialogue.id} 含备选文字或编辑标记，需确认原句：${say.text}`,line)
  }
  const register=(kind,name,line,description='',aliases=[])=>{
    const list=doc[kind]
    const item={id:id(prefix[kind],list.length+1),name,text:description,line,aliases:uniq([name,...aliases])}
    list.push(item)
    return item
  }
  for (const [index,raw] of lines.entries()) {
    const line=index+1, value=clean(raw)
    if (!value || /^```|^[-=_]{3,}$/u.test(value)) continue
    if(exported){
      if(/^#\s/u.test(raw)){field('title',value,line);continue}
      if(/^##\s+(?:衔接提案|画外道具动作)/u.test(raw))break
      const block=raw.match(/^##\s+(\S+)　(.*)$/u)
      if(block){
        open('screenplay',line,value)
        scene={number:(doc.scriptScenes?.length||0)+1,line,fields:[]}
        ;(doc.scriptScenes??=[]).push(scene)
        if(/^(?:内景|外景)[\s｜|·]/u.test(block[2]))sceneLocation(doc,register,scene,block[2],line)
        continue
      }
      if(!scene || /^>/u.test(raw) || /^音效[:：]/u.test(value))continue
    }
    const episodeTitle=value.match(/^第([一二三四五六七八九十\d]+)集(?:\s+|[：:]|(?=《))?(.*)$/u)
    if(episodeTitle && heading(value)==='screenplay'){
      episode={number:number(episodeTitle[1]),title:episodeTitle[2],line,scenes:[]};(doc.episodes??=[]).push(episode);scene=null
    }
    const sceneTitle=value.match(/^第([一二三四五六七八九十\d]+)场(?:[\s：:｜|·].*)?$/u)
    if(sceneTitle){
      scene={number:number(sceneTitle[1]),line,fields:[],episode:episode?.number};(doc.scriptScenes??=[]).push(scene);episode?.scenes.push(scene.number)
    }
    const per=value.match(/^单集时长[:：]\s*(\d+)\s*[-–—至~～]\s*(\d+)\s*(分钟|秒)/u)
    if(per && !scene)doc.episodeRangeSec=per.slice(1,3).map(v=>Number(v)*(per[3]==='分钟'?60:1))
    const aspect=value.match(/^画幅[:：]\s*(\d+[:：]\d+)/u)
    if(aspect && !scene)doc.aspectRatio=aspect[1].replace('：',':')
    const title=value.match(/^(?:片名(?:参考)?|标题|剧名|剧本名|项目名称)\s*[：:]\s*(.+)$/u)
    if (title || /^《[^》]+》$/u.test(value)) {
      const choices=[...(title?.[1] || value).matchAll(/《([^》]+)》/gu)].map(x=>x[1])
      field('title',choices[0] || title?.[1],line)
      if (choices.length>1 && !options.title) issue('warning','存在多个备选片名，请确认：'+choices.join(' / '),line)
      continue
    }
    if (/^(?:(?:目标|总|预计总?|成片|目标成片)?时长\s*[:：]|(?:原片|成片|全片)(?:全长|时长)\s*[:：]?)/u.test(value) && !shot) {
      const span=value.split(/[（(，,。；;]/u)[0].split(/[-–—至~～]/u).map(seconds)
      if(scene && /^时长/u.test(value))scene.durationSec=span[0]
      else if(span.length===2 && span[0]>0 && span[1]>=span[0]){
        doc.durationRangeSec=span
        field('targetSec',span[1],line)
      }else field('targetSec',span.at(-1),line)
      continue
    }
    const style=value.match(/^(?:通用画风后缀|影调风格|全局影调|视觉基调|全局视觉风格|画风|风格)\s*[:：]\s*(.+)$/u)
    if (style && !shot) { field('toneStyle',style[1],line);continue }
    const audio=value.match(/^音频与配音素材\s+([^；;\t]+)[；;]环境音[（(]([^；;\t]+)[）)]/u)
    if (audio) {field('voiceBrief',audio[1],line);field('sfxBrief',audio[2],line)}
    const music=value.split('\t').join('；').match(/(?:^|[；;])(?:BGM|配乐设计|背景音乐|配乐)\s*[：:（(]\s*([^；]+?)[）)]?[。.]?(?:；|$)/iu)
    if (music && !shot) { field('musicBrief',music[1],line);continue }
    const brief=value.match(/^(音色设定|配音要求|人声设定|环境音|音效)\s*[:：]\s*(.+)$/u)
    if (brief && !shot && section?.type!=='screenplay') {
      field(['环境音','音效'].includes(brief[1])?'sfxBrief':'voiceBrief',brief[2],line);continue
    }
    // A numbered note citing a shot is not a new shot. Only genuine headings
    // leave the appendix, even when it contains excerpts or quoted dialogue.
    const kind=heading(value)
    if(section?.type==='notes' && kind==='storyboard' && !rangePattern.test(value)) continue
    if (kind) {
      if (kind==='prompts' && shot && value.startsWith('subject_definitions:')) {
        shot.text=[shot.text,value].filter(Boolean).join('\n');continue
      }
      const parentAct=act
      open(kind,line,value)
      const headingBody=value.replace(/^[一二三四五六七八九十\d]+\s*[、.．]\s*/u,'')
      const a=headingBody.match(actHeading)
      if (a) {
        act=number(a[1]);doc.acts.push({id:act,title:value,line,...timing(value)})
      }
      const ref=headingBody.match(shotHeading)
      if (ref) {
        if(inlineScript) act=parentAct
        const belongs=value.match(/第([一二三四五六七八九十\d]+)幕/u)
        shot={id:id('S',doc.shots.length+1),number:ref[1],title:ref[2].trim() || ref[1],line,act:belongs?number(belongs[1]):act,text:'',refs:[],camera:'',action:'',prompt:'',dialogueIds:[],eventIds:[],...timing(value)}
        embedded.set(shot,{section,lines:[]})
        doc.shots.push(shot)
      }
      const entry=headingBody.match(assetHeading)
      if (entry) {
        const [,label,num,headingText,rest]=entry
        const name=headingText.trim().replace(/[（(](?:约)?[\d～~至–-]+\s*岁[）)]$/u,'').replace(/[（(][^）)]*(?:发髻|短发|长发|棉袄|衣服|发型|造型|服装)[^）)]*[）)]$/u,'')
        const names=[label+num,...(name.match(/(?:小女孩|小男孩|大叔|阿姨|姐姐|弟弟|母亲|父亲|哥哥|妹妹|爷爷|奶奶|女儿|儿子)/gu)||[])]
        if (doc[kinds[label]].some(item=>item.aliases.includes(label+num))) issue('error',`重复的资产编号：${label+num}`,line)
        asset=register(kinds[label],name,line,rest.trim(),names)
      }
      continue
    }
    if (!section) open(implicit?'screenplay':'story',line,'原文')
    if (implicit && section.type==='story' && speech(value)) open('screenplay',line,'对白与动作')
    if (section.type==='assets') {
      const profile=value.match(/^([^，。；：:]{1,15})[：:]\s*(.+)$/u)
      if (profile && /^(?:人物小传|角色设定|人物设定)/u.test(section.title)) asset=register('characters',profile[1],line,profile[2])
      else if (asset) asset.text=[asset.text,value].filter(Boolean).join('\n')
      continue
    }
    if (shot) {
      const spec=value.match(/^(焦段|光圈|机位|运镜|主体动作\s*[/／]\s*表情|画面风格要求)[：:]\s*(.+)$/u)
      if(spec){
        const [,label,v]=spec
        if(label==='画面风格要求'){field('toneStyle',v,line);currentField='';continue}
        if(label.startsWith('主体动作')) {
          shot.action=v;currentField='action'
          if(/[“「].+?[”」]/u.test(v)) {
            if(/短信|屏幕|邮戳|信封|画面上|字样/u.test(v)) shot.screenText=v
            else issue('error',`${shot.id} 动作栏含引语，请按说话人拆入【人物对话】并核对画外音`,line)
          }
        } else {
          shot.optics ||= {}
          if(label==='焦段') shot.optics.focal_length=v
          if(label==='光圈') shot.optics.aperture=v
          if(label==='机位'){shot.optics.camera_anchor=v;shot.camera=v;shot.optics.framing_must_include=v.match(/[（(]([^）)]+)[）)]/u)?.[1]}
          if(label==='运镜') {shot.optics.camera_motion={primary:v};shot.camera ||= v}
          currentField=''
        }
        shot.text+=[value,''].join('\n');continue
      }
      if (/^图\d+\s*[：:]?\s*是/u.test(value) || /^─+$/u.test(value)) {currentField='';continue}
      const match=value.match(shotField)
      if(match) currentField=fieldType(match[1])
      if(!inlineScript && (currentField==='dialogue' || currentField==='refs') && !match) currentField=''
      const content=match ? match[2] : value
      if (!content) continue
      if (currentField==='refs') {
        references.push([shot,content,line]);continue
      }
      if (currentField==='dialogue') {
        if(!inlineScript) continue
        const note=content.replace(/^[（(]|[）)]$/gu,'').trim()
        if (/^(?:无(?:对白|台词|对话)?|静音|无声|无人说话|none)(?:[，,。；;\s]|$)/iu.test(note)) {
          const effect=note.replace(/^[^，,。；;\s]+[，,。；;\s]*\s*(?:仅有|只有)?/u,'').replace(/[“”「」"]/gu,'')
          if(effect) shot[/^配乐/u.test(effect)?'music':'sfx']=effect
        } else {
          const say=speech(content)
          if(say) embedded.get(shot).lines.push({say,line})
          else if(!explicit) issue('error',`${shot.id} 对白缺少明确说话人，需核对`,line)
        }
        continue
      }
      if(currentField) shot[currentField]=[shot[currentField],content].filter(Boolean).join(currentField==='action'?'；':'，')
      shot.text=[shot.text,currentField==='camera'?`景别与运镜：${content}`:content].filter(Boolean).join('\n')
      continue
    }
    if (section.type!=='screenplay' || /^(?:对话与精细表情|对话|人物对白|对白|台词|动作|场景|画面)[:：]$/u.test(value)) continue
    if(scene){
      const field=value.match(/^(场景|时间|内外景|状态锁|情绪标注|音效提示|结尾钩子|场景描述|人物动作)[:：]\s*(.+)$/u)
      if(field){
        scene.fields.push({key:field[1],value:field[2],line})
        if(field[1]==='场景' && !episode && !scene.locationId){
          sceneLocation(doc,register,scene,field[2],line)
          // Preserve the original setting event and its evidence index.
        }else if(field[1]==='场景' && episode && !scene.locationId){
          const name=field[2].replace(/^(?:内景|外景)\s+/u,'')
          const previous=doc.scriptScenes.at(-2)
          const reused=/^同一(?:路段|地点|场景|空间)$/u.test(name)?doc.scenes.find(s=>s.id===previous?.locationId):doc.scenes.find(s=>s.name===name)
          scene.locationId=(reused||register('scenes',name,line,field[2])).id
        }
        if(!['场景描述','人物动作'].includes(field[1]) && !(field[1]==='场景' && !episode))continue
      }
      if(/^[（(]无(?:台词|对白).*?[）)]$/.test(value)){scene.silent=true;continue}
    }
    const cardHeader=value.match(/^(片尾[^：:]{0,24}(?:字卡|金句卡|字幕卡)|片尾字幕|画内文字)\s*[：:]\s*(.*)$/u)
    const follow=card && !card.text && card.line===line-1 && !cardHeader && (/^\s*>/u.test(raw) || !speech(value))
    const say=cardHeader || follow || exported && !/^\*\*[^*]+\*\*/u.test(raw.trim())?null:speech(value)
    const event={id:id('E',doc.events.length+1),text:value,line,act,direction:say?.direction || '',dialogueIds:[],dependsOn:doc.events.length?[doc.events.at(-1).id]:[]}
    if(scene)Object.assign(event,{scriptScene:scene.number,episode:episode?.number,locationId:scene.locationId})
    if(scene && !episode)event.sceneLine=scene.line
    if(cardHeader || follow){
      if(cardHeader){
        card={label:cardHeader[1],line,text:cardHeader[2],eventIds:[]}
        ;(doc.postTasks??=[]).push(card)
      }else card.text=value
      card.eventIds.push(event.id)
      event.post=true
    }
    doc.events.push(event)
    if (say) registerLine(say,line,event)
  }
  // The standalone script is authoritative when both representations exist.
  // In shot-first scripts use one ordered event per source shot, including
  // silent beats, and preserve every individual turn's original line number.
  if(inlineScript && !doc.dialogues.length) for(const [row,block] of embedded) {
    if(doc.shots.some(other=>other.line<row.line && other.number===row.number)) issue('error',`重复分镜编号 ${row.number}，请核对是否为重复粘贴`,row.line)
    block.section.type='screenplay'
    row.action ||= row.prompt || row.title
    const event={id:id('E',doc.events.length+1),shotId:row.id,title:row.title,line:row.line,act:row.act,text:row.action,direction:row.action,dialogueIds:row.dialogueIds,dependsOn:doc.events.length?[doc.events.at(-1).id]:[]}
    doc.events.push(event);row.eventIds.push(event.id)
    for(const {say,line} of block.lines) registerLine(say,line,event,row.id)
  }
  if(inlineScript && doc.events.some(e=>e.shotId)) {
    doc.events.sort((a,b)=>a.line-b.line)
    doc.events.forEach((e,i)=>{e.dependsOn=i?[doc.events[i-1].id]:[]})
  }
  for (const entry of [...doc.shots,...doc.acts]) {
    if (entry.startSec!=null && entry.endSec<=entry.startSec) issue('error',`时间范围无效：${entry.title}`,entry.line)
  }
  for (const [row,value,line] of references) {
    for (const m of value.matchAll(/(角色|人物|场景|物品|道具)\s*([A-Z\d]+(?:[、,，]\s*[A-Z\d]+)*)/gu)) {
      for (const num of m[2].split(/[、,，]\s*/u)) {
        const label=m[1]+num
        const match=doc[kinds[m[1]]].find(x=>x.aliases.includes(label))
        if (match) row.refs.push(match.id)
        else issue('warning',`${row.id} 参考资产未登记：${label}`,line)
      }
    }
    row.refs=uniq(row.refs)
  }
  for (const d of doc.dialogues) {
    if (/^(旁白|画外音|独白|心声)$/u.test(d.speaker)) continue
    const exact=doc.characters.filter(c=>c.name===d.speaker)
    const matches=exact.length ? exact : doc.characters.filter(c=>c.aliases.some(a=>a===d.speaker || (a.length>=2 && d.speaker.includes(a))))
    if (matches.length>1) {issue('warning',`${d.id} 说话人对应多个角色，需确认`,d.line);continue}
    const character=matches[0] || register('characters',d.speaker,d.line)
    character.aliases=uniq([...character.aliases,d.speaker]);d.characterId=character.id
  }
  for(const task of doc.postTasks||[])if(!task.text)issue('error','字卡缺少正文，请核对原稿',task.line)
  plainEvidence(doc,lines,clean,register)
  if(!doc.episodes && !doc.shots.length && doc.scriptScenes)for(const event of doc.events){
    const family=familyEvidence(doc,event)
    if(family)event.family=family
  }
  if (section && section.type==='screenplay' && !doc.events.length) issue('warning','检测到剧本标题但没有正文，请补充原稿',section.line)
  const hasScript=doc.dialogues.length || doc.acts.length || doc.events.length
  const hasAssets=doc.sections.some(s=>s.type==='assets')
  doc.type=promptPack ? 'prompts' : hasScript ? (doc.shots.length || hasAssets ? 'composite':'screenplay') : doc.shots.length ? 'storyboard' : hasAssets ? 'assets' : doc.sections.some(s=>s.type==='prompts') ? 'prompts' : String(text??'').trim() ? 'story' : 'empty'
  if (doc.type==='empty') issue('error','原稿为空，请先导入文字',1)
  if (!doc.title) doc.title='未命名项目'
  return doc
}
