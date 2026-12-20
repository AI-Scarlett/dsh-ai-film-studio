// Column-labelled shot sheets (RTF/plain text). Source locations are physical
// lines, not normalized rows: quoted examples before/after the script stay inert.
const numberId=(p,n)=>p+String(n).padStart(3,'0')
const uniq=a=>[...new Set(a.filter(Boolean))]
const tag=/^(?:镜头|分镜|SHOT)\s*([A-Z]?\d+|[一二三四五六七八九十]+)\s*(?:[：:｜|、.·-]\s*(.*))?$/iu
const asset=/^【?(角色|人物|道具|场景|物品)\s*([A-Za-z]?\d+[A-Za-z]?|[A-Za-z]|[一二三四五六七八九十]+)\s*[：:]\s*(.+)$/u
const groups={角色:'characters',人物:'characters',场景:'scenes',道具:'props',物品:'props'}
const prefixes={characters:'C',scenes:'L',props:'P'}
const names={时间:'timing',画面描述:'action',画面描述与人物动作:'action',画面与动作:'action',场景:'scene',角色:'cast',人物:'cast',台词对白:'dialogue',对白:'dialogue',台词:'dialogue',人物表情与微动作:'expression',人物表情:'expression',景别:'size',构图:'composition',镜头类型:'angle',机位:'angle',运镜方法:'movement',运镜:'movement',焦距与景深:'lens',焦段与景深:'lens',光影与色调:'lighting',光影:'lighting',剪辑:'editing',字幕:'subtitles',音乐与音效:'sound',音效:'sfx',配乐:'music',分镜功能:'function',镜头叙事功能:'purpose',叙事功能:'purpose',参考资产:'references'}
const beforeParen=s=>s.split(/[（(]/u)[0].trim()
const plain=s=>s.replace(/[\s\p{Punctuation}]/gu,'')
const grams=s=>[...new Set([...s.matchAll(/(?=([\p{Script=Han}]{2}))/gu)].map(m=>m[1]))]
const timing=s=>s.split(/[：:]/u).reduce((t,v)=>t*60+Number(v),0)
const visible=s=>!/(?:照片|画中|画像|遗照|海报|雕像|插画|镜框|合影|画外|旁白|心声|回忆中的|简笔画)/u.test(s)
const quoted=/“([^”]+)”|「([^」]+)」|『([^』]+)』|"([^"\n]+)"/gu
const noLine=/^(?:无(?:对白|台词|对话)?|静默|静音|无声|无人说话|none)(?:$|[（(，,。；;\s])/iu
const partition=(s,re)=>s.split(/[，,；;、。]/u).map(x=>x.trim()).filter(x=>x && re.test(x)).join('；')
function addAsset(doc,type,n,name,text,line){
  const collection=doc[type]
  const item={id:numberId(prefixes[type],collection.length+1),line,name,text,sourceLabel:n,aliases:uniq([name,n,beforeParen(name)])}
  if(n && collection.some(x=>x.sourceLabel===n))doc.issues.push({severity:'error',message:`重复资产编号：${n}`,line})
  collection.push(item);return item
}
function inventory(doc,entries){
  let profile=null,mode=''
  const music=[]
  for(const {value:v,line} of entries){
    const m=v.match(asset)
    if(m){
      const type=groups[m[1]],label=m[1]+m[2],raw=m[3].replace(/】$/u,'')
      const head=raw.split(/[：:]/u)[0]
      const name=(type==='characters'?head.replace(/[（(](?:约)?\s*\d[^）)]*岁[）)]$/u,''):type==='props'?beforeParen(head):head).replace(/[。.]+$/u,'').trim()
      if(!name)continue
      profile=addAsset(doc,type,label,name,type==='characters'?raw:raw.slice(head.length+1)||raw,line);mode='';continue
    }
    if(/^(?:原片)?(?:避坑|穿帮|连续性|注意事项)/u.test(v)){profile=null;mode='notes';continue}
    if(/^(?:\d+[.、]|模块|第.{1,4}章)/u.test(v)){profile=null;mode='';continue}
    if(profile && /^(?:外貌|服装|穿着|造型|特征|身份|年龄|性格|材质|描述|细节)/u.test(v))profile.text+='；'+v
    if(mode==='notes' || /穿帮[：:]|连戏[：:]/u.test(v)){doc.continuityNotes.push(v);doc.evidence.continuityNotes.push(line);continue}
    if(/^配音要求[：:]/u.test(v)){mode='voice';continue}
    if(/^配乐.*规划|^音乐设计|^BGM[：:]/iu.test(v)){mode='music';continue}
    if(mode==='voice' || /^人声特征[：:]/u.test(v))doc.voiceBrief=[doc.voiceBrief,v].filter(Boolean).join('；')
    if(mode==='music' && /^\d+[:：]/u.test(v))music.push(v)
    if(/^(?:必写\s*)?(?:Foley\s*)?(?:环境音|音效)[：:]/iu.test(v))doc.sfxBrief=v.replace(/^[^：:]+[：:]\s*/u,'')
    if(/^(?:通用画风后缀|影调风格|正向词|统一画风)[：:]/u.test(v) && !doc.toneStyle)doc.toneStyle=v.replace(/^[^：:]+[：:]\s*/u,'')
  }
  doc.musicBrief=music.join(' → ')
}
function actorFor(doc,name,line){
  const exact=doc.characters.find(a=>a.aliases.includes(name))
  if(exact)return exact
  const candidates=doc.characters.filter(a=>name.length>=2 && a.name.endsWith(name))
  if(candidates.length===1){candidates[0].aliases.push(name);return candidates[0]}
  if(candidates.length>1){doc.issues.push({severity:'error',line,message:'人物别名不唯一：'+name});return null}
  if(doc.characters.length && doc.characters.every(a=>a.sourceLabel)){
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
    return {s,score:(location && title===location?24:0)+core*5+view*2+details+Math.min(evidence,5)+geometry+subject+transition}
  }).sort((a,b)=>b.score-a.score)
  return rows[0]?.score>=2?rows[0].s:null
}
function addShot(doc,block,speech){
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
  const cast=(f.cast||'').replace(/[（(][^）)]*[）)]/gu,'').split(/[、,，/／；;]/u).filter(visible).flatMap(s=>doc.characters.some(a=>a.aliases.includes(s.trim()))?[s]:s.split(/[和与]/u)).map(x=>x.trim()).filter(x=>x && !noLine.test(x))
  const people=cast.map(name=>actorFor(doc,name,at.cast)).filter(Boolean)
  const scene=sceneFor(doc,f)
  // Only an opening cut is an instruction about the preceding shot. Leave
  // internal cuts intact for the split/audit path; keep the raw OII as proof.
  const raw=f.action || ''
  const opening=raw.match(/^(?:镜头)?(?:硬切回|切回|切至|切到)(?=[^，。；：]{0,16}(?:特写|近景|中景|半身|全景|远景))/u)
  const action=opening?raw.slice(opening[0].length):raw,marks=action.replace(quoted,'')
  const props=doc.props.filter(p=>{
    if(p.sourceLabel && f.references?.replace(/\s/gu,'').includes(p.sourceLabel))return true
    if(p.aliases.some(a=>a.length>=2 && marks.includes(a)))return true
    const tail=beforeParen(p.name).slice(-2)
    return tail.length===2 && marks.includes(tail) && !(tail==='相机' && !marks.replace(/相机包|相机取景框/gu,'').includes(tail)) && !(tail==='粉笔' && !marks.replace(/粉笔画|粉笔线条|粉笔妈妈/gu,'').includes(tail))
  })
  const event={id:numberId('E',doc.events.length+1),shotId:id,title:block.title||f.function||`镜头${num}`,line:at.action||line,act:null,text:action,direction:f.expression||'',dialogueIds:[],dependsOn:prev?[prev.eventIds[0]]:[]}
  for(const t of turns){
    if(noLine.test(t.value))continue
    const parts=t.value.split(/(?<=[”」』"])[\s/／；;、]+(?=[^“”「」:：]{1,45}[：:])/u)
    for(const chunk of parts){
      const say=speech(chunk.trim())
      if(!say || [...chunk.matchAll(quoted)].length>1){problem('说话人或多句归属不明，需语义核对：'+chunk,t.line);continue}
      const who=/^(旁白|画外音|心声|独白)$/u.test(say.speaker)?null:actorFor(doc,say.speaker,t.line)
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
export function parseOii(doc,lines,{clean,speech}){
  const entries=lines.flatMap((raw,i)=>raw.split(/[\u2028\u2029]/u).map(part=>({value:clean(part),line:i+1})))
  const headers=entries.filter(e=>tag.test(e.value))
  if(!headers.length || !entries.some(e=>/^台词对白[：:]|^焦距与景深[：:]/u.test(e.value)) || !entries.some(e=>/^画面描述(?:与人物动作)?[：:]/u.test(e.value)))return null
  const first=headers[0].line
  doc.oii=true;doc.type='composite';doc.continuityNotes=[];doc.evidence.continuityNotes=[]
  const pre=entries.filter(e=>e.line<first && e.value)
  const title=pre.find(e=>/^(?:片名|标题|剧名)[：:]/u.test(e.value))
  doc.title ||= title?.value.replace(/^[^：:]+[：:]\s*/u,'') || '未命名项目'
  inventory(doc,pre)
  if(first>1)doc.sections.push({type:'notes',title:'创作分析及参考资料',startLine:1,line:1,endLine:first-1})
  let block,endLine=lines.length,continuing
  for(const {line,value} of entries.filter(e=>e.line>=first)){
    if(!value)continue
    if(/^(?:后续落地建议|后续建议|附录|制作备注|片尾说明|实操指南|模块[一二三四五六七八九十\d]+[：:])/u.test(value)){endLine=line-1;break}
    const m=value.match(tag)
    if(m){if(block)addShot(doc,block,speech);block={num:m[1],title:m[2],line,fields:{},fieldLines:{},turns:[]};continuing='';continue}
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
  if(block)addShot(doc,block,speech)
  doc.sections.push({type:'screenplay',title:'逐镜脚本',line:first,startLine:first,endLine})
  if(endLine<lines.length)doc.sections.push({type:'notes',title:'后续资料',startLine:endLine+1,line:endLine+1,endLine:lines.length})
  doc.targetSec=doc.shots.at(-1)?.endSec || null
  const claimed=pre.map(e=>e.value.match(/共(?:拆解为|计|有)?\s*(\d+)\s*个?镜头/u)).find(Boolean)
  if(claimed && Number(claimed[1])!==doc.shots.length)doc.issues.push({severity:'error',message:`声明${claimed[1]}镜，实际读取${doc.shots.length}镜`,line:first})
  return doc
}
