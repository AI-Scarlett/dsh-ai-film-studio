import {banknoteMention,castCandidates,groupName,trimName,speechFields} from './oii-evidence.mjs'
// Column-labelled shot sheets (RTF/plain text). Source locations are physical
// lines, not normalized rows: quoted examples before/after the script stay inert.
const numberId=(p,n)=>p+String(n).padStart(3,'0')
const uniq=a=>[...new Set(a.filter(Boolean))]
const tag=/^(?:镜头|分镜|SHOT)\s*([A-Z]?\d+|[一二三四五六七八九十]+)\s*(?:[：:｜|、.·-]\s*(.*))?$/iu
const asset=/^【?(角色|人物|道具|场景|空景|物品)\s*([A-Za-z]?\d+[A-Za-z]?|[A-Za-z]|[一二三四五六七八九十]+)\s*[：:]\s*(.+)$/u
const groups={角色:'characters',人物:'characters',场景:'scenes',空景:'scenes',道具:'props',物品:'props'}
const prefixes={characters:'C',scenes:'L',props:'P'}
const names={时间:'timing',画面描述:'action',画面描述与人物动作:'action',画面与动作:'action',场景:'scene',角色:'cast',人物:'cast',台词对白:'dialogue',对白:'dialogue',台词:'dialogue',人物表情与微动作:'expression',人物表情:'expression',景别:'size',构图:'composition',镜头类型:'angle',机位:'angle',运镜方法:'movement',运镜:'movement',焦距与景深:'lens',焦段与景深:'lens',光影与色调:'lighting',光影:'lighting',剪辑:'editing',字幕:'subtitles',音乐与音效:'sound',音效:'sfx',配乐:'music',分镜功能:'function',镜头叙事功能:'purpose',叙事功能:'purpose',参考资产:'references'}
const beforeParen=s=>s.split(/[（(]/u)[0].trim()
const plain=s=>s.replace(/[\s\p{Punctuation}]/gu,'')
const grams=s=>[...new Set([...s.matchAll(/(?=([\p{Script=Han}]{2}))/gu)].map(m=>m[1]))]
const timing=s=>s.split(/[：:]/u).reduce((t,v)=>t*60+Number(v),0)
const visible=s=>!/(?:照片|画中|画像|遗照|海报|雕像|插画|镜框|合影|画外|旁白|心声|回忆中的|简笔画)/u.test(s)
const extra=/(?:路人|群众|顾客|行人|群演)(?:手部|背影|剪影)?$/u
const quoted=/“([^”]+)”|「([^」]+)」|『([^』]+)』|"([^"\n]+)"/gu
const noLine=/^(?:无(?:对白|台词|对话)?|静默|静音|无声|无人说话|none)(?:$|[（(，,。；;\s])/iu
const partition=(s,re)=>s.split(/[，,；;、。]/u).map(x=>x.trim()).filter(x=>x && re.test(x)).join('；')
// A foreground occluder may only be named in the composition notes.
// Match a full inventory name or its unique colour-free noun. Do not
// infer a binding from a pronoun, negation, quotation or common suffix.
export function foregroundProps(inventory,composition){
  if(typeof composition!=='string' || !composition.includes('前景'))return []
  const terms=new Map()
  for(const p of inventory){
    const name=beforeParen(p.name)
    const noun=name.replace(/^(?:(?:浅|深|暗|亮)?[白黑红橙黄绿蓝紫灰棕粉米青]色|半?透明)+/u,'')
    for(const word of new Set([name,noun])){
      if(word.length<3 || /[和与及、]/u.test(word))continue
      terms.set(word,terms.has(word)?null:p.id)
    }
  }
  const ids=new Set()
  for(const clause of composition.replace(quoted,'').split(/[。；;！!？?]/u)){
    if(!/^(?:[^，,]{1,12}[，,])?\s*前景/u.test(clause) || /不|未|无|没|禁|去掉|移除|避免|画外|以外|示例|如同|像是|可选|或|替换/u.test(clause))continue
    for(const [word,id] of terms){
      if(!id)continue
      const i=clause.indexOf(word,clause.indexOf('前景'))
      if(i>=0 && /[白黑红橙黄绿蓝紫灰棕粉米青]色(?:半?透明)?$/u.test(clause.slice(0,i)))continue
      if(i>=0 && /^(?:[，,、 ]|形成|呈现|虚化|遮挡|入画|可见|保持|清晰|模糊|$)/u.test(clause.slice(i+word.length)))ids.add(id)
    }
  }
  return [...ids]
}
function addAsset(doc,type,n,name,text,line){
  const collection=doc[type]
  const item={id:numberId(prefixes[type],collection.length+1),line,name,text,sourceLabel:n,aliases:uniq([name,n,beforeParen(name)])}
  if(n && collection.some(x=>x.sourceLabel===n))doc.issues.push({severity:'error',message:`重复资产编号：${n}`,line})
  collection.push(item);return item
}
function inventory(doc,entries){
  let profile=null,mode=''
  const music=[]
  for(const {value:v,line,bullet} of entries){
    const numbered=v.match(/^(\d+)[.、]\s*(.+)$/u)
    const section=v.match(/^(?:\d+[.、]\s*)?(?:核心|主要|关键)?(角色|人物|场景|空景|道具|物品)(?:清单|白底|多视图|空景|参考图|资产|列表|设定|卡片)/u)
    if(section){profile=null;mode=groups[section[1]];continue}
    if(/^(?:原片)?(?:避坑|穿帮|连续性|注意事项)/u.test(v)){
      profile=null;mode='notes'
      if(/[：:]\s*\S/u.test(v)){doc.continuityNotes.push(v);doc.evidence.continuityNotes.push(line)}
      continue
    }
    if(mode==='notes' && numbered && !/^(?:音频|后期|音乐|配音|音色|场景|角色|附录|制作流程)/u.test(numbered[2])){
      doc.continuityNotes.push(v);doc.evidence.continuityNotes.push(line);continue
    }
    // Accept bare list entries only within a recognized asset inventory.
    // Neither a profile subfield nor an analysis paragraph declares a person.
    const plainItem=Object.hasOwn(prefixes,mode) && !numbered && !asset.test(v) &&
      !/^(?:每(?:位|个|名|一位)(?:人物|角色)|所有(?:人物|角色)|各(?:角色|人物)均|规定|标准|统一|要求|注意|参考图|说明|示例|备注|分析|发型|标志特征|神态基调|外貌|服装[：:]|穿着|造型|特征|身份|年龄|性格|材质|描述|细节|音色|配音|后期|音乐|模块|第.{1,4}章)/u.test(v) &&
      v.match(/^([^：:，。！？；]{1,48})[：:]\s*(.+)$/u)
    if(plainItem && (bullet || !/[\s]/u.test(plainItem[1]))){
      const name=plainItem[1].trim(),base=beforeParen(name)
      if(mode==='characters' && /(?:母子|母女|父女|父子|夫妻|夫妇|一家人)$/u.test(base)){
        (doc.castGroups??=[]).push({name,text:plainItem[2],line})
        profile=null
      }else if(base)profile=addAsset(doc,mode,'',mode==='props'?base:name,plainItem[2],line)
      continue
    }
    const item=(mode==='props' || mode==='scenes') && numbered && /^.{1,48}[：:]/u.test(numbered[2])
    const m=item?[v,mode==='scenes'?'场景':'道具',numbered[1],numbered[2]]:v.match(asset)
    if(m){
      const type=groups[m[1]],label=m[1]+m[2],raw=m[3].replace(/】$/u,'')
      const head=raw.split(/[：:]/u)[0]
      const name=(type==='characters'?head.replace(/[（(](?:约)?\s*\d[^）)]*岁[）)]$/u,''):type==='props'?beforeParen(head):head).replace(/[。.]+$/u,'').trim()
      if(!name)continue
      profile=addAsset(doc,type,label,name,type==='characters'?raw:raw.slice(head.length+1)||raw,line);mode=item?mode:'';continue
    }

    if(/^(?:\d+[.、]|模块|第.{1,4}章)/u.test(v)){profile=null;mode='';continue}
    if(profile && /^(?:发型|标志特征|神态基调|外貌|服装|穿着|造型|特征|身份|年龄|性格|材质|描述|细节)/u.test(v))profile.text+='；'+v
    if(mode==='notes' || /穿帮[：:]|连戏[：:]/u.test(v)){doc.continuityNotes.push(v);doc.evidence.continuityNotes.push(line);continue}
    if(/^(?:音色[/／])?配音要求[：:]/u.test(v)){mode='voice';continue}
    if(/^配乐.*规划|^音乐设计|^BGM[：:]/iu.test(v)){mode='music';continue}
    if(mode==='voice' || /^人声特征[：:]/u.test(v))doc.voiceBrief=[doc.voiceBrief,v].filter(Boolean).join('；')
    if(mode==='music' && /^\d+[:：]/u.test(v))music.push(v)
    if(/^(?:必写\s*)?(?:Foley\s*)?(?:环境音|音效|环境与动作音效（Foley）清单)[：:]/iu.test(v))doc.sfxBrief=v.replace(/^[^：:]+[：:]\s*/u,'')
    if(/^(?:通用画风后缀|影调风格|正向词|统一画风)[：:]/u.test(v) && !doc.toneStyle)doc.toneStyle=v.replace(/^[^：:]+[：:]\s*/u,'')
  }
  doc.musicBrief=music.join(' → ')
}
function actorFor(doc,name,line,visibleOnly=false){
  const candidates=castCandidates(doc,name)
  if(candidates.length===1){
    return candidates[0]
  }
  if(candidates.length>1){doc.issues.push({severity:'error',line,code:'ambiguous_cast',message:'人物别名不唯一：'+name});return null}
  if(visibleOnly && doc.characters.length && doc.characters.every(a=>a.sourceLabel)){
    doc.issues.push({severity:'warning',line,message:'人物未匹配资产：'+name});return null
  }
  return addAsset(doc,'characters','',name,'',line)
}
function sceneFor(doc,fields){
  const location=plain(beforeParen(fields.scene||'')),context=plain([fields.scene,fields.angle,fields.composition,fields.action].join(' '))
  const prev=doc.shots.at(-1),last=doc.scenes.find(s=>s.id===prev?.oii.sceneId)
  const approach=/通往|前往|去往|途中|取道|正向.+走去/u.test(location)
  const inside=/(?:园|院|馆|屋|房|厅|场|室|库|楼|门|店|车|站)内|内部|里间|室内/u.test(location)
  const entry=/入口|大门|铁门|门外|门前|门口|正门/u
  const rows=doc.scenes.map(s=>{
    if(s.sourceLabel && fields.references?.replace(/\s/gu,'').includes(s.sourceLabel))return {s,score:1000}
    if((inside || /（内景/u.test(fields.scene)) && /^外景/u.test(s.name) ||
       /（外景/u.test(fields.scene) && /^内景/u.test(s.name))return {s,score:-1}
    const title=plain(beforeParen(s.name)),base=grams(title).filter(x=>location.includes(x)).length
    const view=grams(plain(s.name.slice(beforeParen(s.name).length))).filter(x=>context.includes(x)).length
    const details=grams(title).filter(x=>context.includes(x)).length
    const evidence=grams(s.text).filter(x=>context.includes(x)).length
    const overhead=/俯拍|顶拍|鸟瞰|上帝视角|垂直/u
    const geometry=overhead.test(s.name)?(overhead.test([fields.scene,fields.angle,fields.composition].join(' ')) && (base>0||details>=2)?22:-16):0
    const subject=title.length>=2 && context.includes(title.slice(-2))?3:0
    const isEntry=entry.test(title)
    // An approach shot is not proof that the destination has been revealed.
    const transition=(inside && isEntry && !entry.test(location)?-22:0)+(approach && last===s?12:0)+(last===s && !isEntry && inside && title!==location?3:0)
    const core=grams(title).filter(x=>location.includes(x) && !/^(冬日|夏日|春日|秋日|白天|夜间|室内|室外|外景|内景)$/u.test(x)).length
    // A room name distinguishes sites with a shared building prefix.
    const room=location.match(/玄关|餐厅|厨房|卧室|客厅|走廊|阳台|楼梯间|卫生间|书房/u)?.[0]
    const space=room && title.includes(room)?16:0
    return {s,score:space+(location && title===location?24:0)+core*5+view*2+details+Math.min(evidence,5)+geometry+subject+transition}
  }).sort((a,b)=>b.score-a.score)
  return rows[0]?.score>=2?rows[0].s:null
}
// An insert may contain only the continuing voices. Require the same
// unambiguous full name on BOTH sides before using it for a short VO label.
function adjacentVoice(doc,block,next,name){
  const prev=doc.shots.at(-1)
  if(!prev || !next || !block.fields.cast?.includes(name))return
  const candidates=castCandidates(doc,name)
  const names=(next.fields.cast||'').replace(/[（(][^）)]*[）)]/gu,'').split(/[、,，/／；;]/u).map(trimName)
  const left=candidates.filter(c=>prev.oii.castIds.includes(c.id))
  const right=candidates.filter(c=>names.includes(beforeParen(c.name)))
  if(left.length===1 && right.length===1 && left[0]===right[0])return left[0]
}
function addShot(doc,block,speech,corrections,next){
  const {num,line,fields:f,fieldLines:at,turns}=block
  const id=numberId('S',doc.shots.length+1),problem=(message,n=line)=>doc.issues.push({severity:'error',line:n,message:`${id} ${message}`})
  const times=[...(f.timing||'').matchAll(/\d{1,3}[:：]\d{2}(?:[:：]\d{2})?(?:\.\d+)?/gu)].map(m=>timing(m[0]))
  const [startSec,endSec]=times
  if(!Number.isFinite(endSec) || endSec<=startSec)problem('镜头时码缺失或倒置',at.timing)
  const prev=doc.shots.at(-1)
  if(prev && Number.isFinite(startSec) && Math.abs(prev.endSec-startSec)>0.05)doc.issues.push({severity:'warning',line:at.timing,message:`${id} 与前镜时码不连续`})
  if(doc.shots.some(s=>s.number===num))problem('重复原镜号 '+num)
  if(!f.action)problem('缺画面描述')
  if(!turns.length)problem('未提供对白栏，无法判定是否无声')
  const empty=[f.action,f.expression,f.cast].some(v=>/^(?:本镜头?|画面中?)?(?:无人物(?:出镜|入画|出现)?|无人(?:出镜|入画)|空镜(?:头)?)[。！.，,；;\s]*$/u.test(v||''))
  const rawCast=empty?'':(f.cast||'').replace(/[（(][^）)]*[）)]/gu,note=>visible(note)?'':'画外')
  const cast=rawCast.split(/[、,，；;]/u).flatMap(field=>{
    // A slash can join two descriptions of the same anonymous extra.
    const pieces=field.split(/[/／]/u)
    if(extra.test(field) && !pieces.some(p=>castCandidates(doc,trimName(p)).length))return [field]
    return pieces
  }).map(trimName).filter(visible)
    .flatMap(s=>doc.characters.some(a=>a.aliases.includes(s))?[s]:s.split(/[和与]/u)).map(trimName).filter(x=>x && !noLine.test(x))
  const people=[],background=[],unmatchedCast=[]
  for(const name of cast){
    if((groupName(name) || extra.test(name)) && !castCandidates(doc,name).length && !turns.some(t=>t.value.includes(name+'：'))){background.push(name);continue}
    const fix=corrections.find(c=>c.kind==='cast' && c.line===line && c.raw===name)
    const actor=(fix && doc.characters.find(c=>c.id===fix.id)) || actorFor(doc,name,at.cast,true)
    if(actor)people.push(actor)
    else unmatchedCast.push(name)
  }
  const local={characters:uniq(people)}
  if(background.length)f.background=uniq(background)
  if(unmatchedCast.length)f.unmatchedCast=uniq(unmatchedCast)
  const scene=sceneFor(doc,f)
  // Only an opening cut is an instruction about the preceding shot. Leave
  // internal cuts intact for the split/audit path; keep the raw OII as proof.
  const raw=f.action || ''
  const opening=raw.match(/^(?:镜头)?(?:硬切回|切回|切至|切到)(?=[^，。；：]{0,16}(?:特写|近景|中景|半身|全景|远景))/u)
  const action=opening?raw.slice(opening[0].length):raw,marks=action.replace(quoted,'')
  const props=doc.props.filter(p=>{
    if(p.sourceLabel && f.references?.replace(/\s/gu,'').includes(p.sourceLabel))return true
    const money=banknoteMention(p.name,marks)
    if(money!==null)return money
    if(p.aliases.some(a=>a.length>=2 && marks.includes(a)))return true
    const tail=beforeParen(p.name).slice(-2)
    return tail.length===2 && !doc.props.some(q=>q!==p && beforeParen(q.name).endsWith(tail)) && marks.includes(tail) && !(tail==='相机' && !marks.replace(/相机包|相机取景框/gu,'').includes(tail)) && !(tail==='粉笔' && !marks.replace(/粉笔画|粉笔线条|粉笔妈妈/gu,'').includes(tail))
  })
  const foreground=foregroundProps(doc.props,f.composition).filter(id=>!props.some(p=>p.id===id))
  if(foreground.length){
    f.foregroundPropIds=foreground
    props.push(...doc.props.filter(p=>foreground.includes(p.id)))
  }
  const event={id:numberId('E',doc.events.length+1),shotId:id,title:block.title||f.function||`镜头${num}`,line:at.action||line,act:null,text:action,direction:f.expression||'',dialogueIds:[],dependsOn:prev?[prev.eventIds[0]]:[]}
  for(const t of turns){
    const caption=t.value.match(/^无(?:台词|对白)?[（(]((?:全片)?(?:收尾|结尾|片尾)?字幕(?:卡)?[：:].+)[）)]。?$/u)
    if(caption){
      f.subtitles=[f.subtitles,caption[1]].filter(Boolean).join('；')
      at.subtitles??=t.line
      continue
    }
    if(noLine.test(t.value) && !/[）)。;；]\s*[^（）。“”]{1,32}[：:｜]\s*[“「『"]/u.test(t.value))continue
    const recovered=corrections.find(c=>c.kind==='dialogue' && c.line===t.line)
    const parsed=speechFields(t.value,speech) || (recovered && {lines:recovered.turns,captions:[]})
    if(!parsed){
      doc.issues.push({severity:'error',code:'unparsed_turn',line:t.line,value:t.value,message:id+' 说话人或多句归属不明，需语义核对：'+t.value})
      continue
    }
    if(parsed.captions.length){
      f.subtitles=[f.subtitles,...parsed.captions].filter(Boolean).join('；')
      at.subtitles??=t.line
    }
    for(const entry of parsed.lines){
      const castVoice=(f.cast||'').split(/[、；;]/u).some(field=>{
        const m=field.trim().match(/^([^（(]+)[（(]([^）)]+)[）)]$/u)
        return m && m[1].trim()===entry.speaker && /画外音|旁白|独白/u.test(m[2])
      })
      const say=castVoice && !/画内|同步口型/u.test(entry.direction)?{...entry,mode:'voice_over'}:entry
      const stated=castCandidates(local,say.speaker)
      const continuing=empty && say.mode==='voice_over' && adjacentVoice(doc,block,next,say.speaker)
      const who=/^(旁白|画外音|心声|独白)$/u.test(say.speaker)?null:
        stated.length===1?stated[0]:continuing||actorFor(doc,say.speaker,t.line)
      if(empty && say.mode==='on_screen')problem('画面明确无人出镜，与画内发言冲突',t.line)
      const d={id:numberId('D',doc.dialogues.length+1),...say,line:t.line,eventId:event.id,shotId:id,act:null,characterId:who?.id}
      if(say.mode==='on_screen' && who && !people.includes(who))people.push(who)
      doc.dialogues.push(d);event.dialogueIds.push(d.id)
    }
  }
  const sound=f.sound||''
  const sfx=f.sfx || partition(sound,/(?:环境|底噪|风声|风雪声|呼啸声|脚步|笑声|踩雪|咯吱|拉链|摩擦|窸窣|机械|快门|取出声|提示音|咔嚓|敲|沙沙|静默|抽泣)/u).replace(/(?:与|和)?带哭腔的“[^”]+”/gu,'').replace(/[“”]/gu,'')
  const music=f.music || partition(sound,/音乐|配乐|吉他|钢琴|弦乐|提琴|旋律|BGM/iu)
  // A continuous push is legitimate only when explicitly supported by the
  // action. Do not turn an arbitrary hard cut into an invented camera move.
  const push=/镜头(?:缓缓|逐渐)?推近至[^。；，]{0,16}特写/u.test(action) && /切入\s*[^，。；]{0,10}特写/u.test(f.size || '')
  const size=push?f.size.replace(/切入\s*/u,'起幅，连续推近至'):f.size
  const movement=push && /^固定镜头/u.test(f.movement || '')?'落幅后'+f.movement:f.movement
  const camera=[size,f.composition,f.angle,movement,f.lens].filter(Boolean).join('；')
  const editNotes=[opening && raw.split(/[，。；]/u)[0],push && f.size].filter(Boolean)
  const refs=uniq([...people.map(x=>x.id),scene?.id,...props.map(x=>x.id)])
  const shot={id,line,number:num,title:event.title,act:null,text:action,action,camera,sfx,music,prompt:'',startSec,endSec,refs,dialogueIds:event.dialogueIds,eventIds:[event.id],oii:{...f,fieldLines:at,castIds:uniq(people.map(x=>x.id)),sceneId:scene?.id,propIds:props.map(x=>x.id)}}
  if(editNotes.length)shot.editNotes=editNotes
  doc.events.push(event);doc.shots.push(shot)
}
export function parseOii(doc,lines,{clean,speech,corrections=[]}){
  const entries=lines.flatMap((raw,i)=>raw.split(/[\u2028\u2029]/u).map(part=>({value:clean(part),line:i+1,bullet:/^\s*[⚬●○•△▲◆►>*-]/u.test(part)})))
  const headers=entries.filter(e=>tag.test(e.value))
  if(!headers.length || !entries.some(e=>/^台词对白[：:]|^焦距与景深[：:]/u.test(e.value)) || !entries.some(e=>/^画面描述(?:与人物动作)?[：:]/u.test(e.value)))return null
  const first=headers[0].line
  doc.oii=true;doc.type='composite';doc.continuityNotes=[];doc.evidence.continuityNotes=[]
  const pre=entries.filter(e=>e.line<first && e.value)
  const title=pre.find(e=>/^(?:片名|标题|剧名)[：:]/u.test(e.value))
  doc.title ||= title?.value.replace(/^[^：:]+[：:]\s*/u,'') || '未命名项目'
  inventory(doc,pre)
  if(first>1)doc.sections.push({type:'notes',title:'创作分析及参考资料',startLine:1,line:1,endLine:first-1})
  const blocks=[]
  let block,endLine=lines.length,continuing
  for(const {line,value} of entries.filter(e=>e.line>=first)){
    if(!value)continue
    if(/^(?:结尾延展动作|后续落地建议|后续建议|附录|制作备注|片尾说明|实操指南|模块[一二三四五六七八九十\d]+[：:])/u.test(value)){endLine=line-1;break}
    const m=value.match(tag)
    if(m){if(block)blocks.push(block);block={num:m[1],title:m[2],line,fields:{},fieldLines:{},turns:[]};continuing='';continue}
    if(!block)continue
    const pair=value.match(/^([^：:]{1,20})[：:]\s*(.*)$/u),key=pair && Object.hasOwn(names,pair[1]) && names[pair[1]]
    if(key){
      const v=pair[2];continuing=key
      block.fieldLines[key]??=line
      block.fields[key]=[block.fields[key],v].filter(Boolean).join('；')
      if(key==='dialogue' && v)block.turns.push({line,value:v})
    }else if(/^(?:镜头语言|影像处理|声音|叙事要素)[：:]$/u.test(value))continuing=''
    else if(continuing==='expression')block.fields.expression=[block.fields.expression,value].filter(Boolean).join('；')
    else if(continuing==='dialogue' && speech(value))block.turns.push({line,value})
  }
  if(block)blocks.push(block)
  blocks.forEach((b,i)=>addShot(doc,b,speech,corrections,blocks[i+1]))
  doc.sections.push({type:'screenplay',title:'逐镜脚本',line:first,startLine:first,endLine})
  if(endLine<lines.length)doc.sections.push({type:'notes',title:'后续资料',startLine:endLine+1,line:endLine+1,endLine:lines.length})
  doc.targetSec=doc.shots.at(-1)?.endSec || null
  const claimed=pre.map(e=>e.value.match(/共(?:拆解为|计|有)?\s*(\d+)\s*个?镜头/u)).find(Boolean)
  if(claimed && Number(claimed[1])!==doc.shots.length)doc.issues.push({severity:'error',message:`声明${claimed[1]}镜，实际读取${doc.shots.length}镜`,line:first})
  const summary=pre.find(e=>/共(?:拆解为|计|有)?\s*\d+\s*个?\s*核心叙事(?:段落(?:[/／]镜头组)?|镜头组?)/u.test(e.value))
  const count=summary?.value.match(/(\d+)\s*个?\s*核心叙事(?:段落(?:[/／]镜头组)?|镜头组?)/u)?.[1]
  if(count && Number(count)!==doc.shots.length)doc.issues.push({severity:'warning',code:'summary_count',line:summary.line,
    message:'摘要称 '+count+' 个核心叙事镜头，正文实际 '+doc.shots.length+' 段，按逐镜时码预排，未补造缺段。'})
  return doc
}
