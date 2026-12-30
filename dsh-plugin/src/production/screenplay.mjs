// Plain screenplay evidence. These cues never override explicit shot sheets.
import {scriptCounts} from '../prop-counts.mjs'
const only=rows=>rows.length===1?rows[0]:undefined
const numberPrefix=/^([零一二两三四五六七八九十\d]+)(枚|张|把|双|只|件|个|条|台|辆|本|支)/u
const compact=s=>s.replace(/\s+/gu,'')
const withoutSpeech=e=>!e.dialogueIds.length && !e.post && !/^场景[:：]/u.test(e.text)
const locationName=s=>s.replace(/^(?:内景|外景)[\s｜|·]+/u,'').trim()
const quantity=measure=>scriptCounts(measure+'物品',[{name:'物品'}]).initial.get('物品')
const faceValue=name=>name.replace(/^([一二三四五六七八九])(?=[元角分])/u,n=>'零一二三四五六七八九'.indexOf(n))

// A parenthesized alternative is only a proposal. Require a physical action
// that settles the exact quantity, unit and item before locking any refs.
function selectedProp(word,other,actions){
  const count=word.match(numberPrefix)
  if(!count)return false
  const name=word.slice(count[0].length),short=name.slice(-2),alternative=other.slice(-2)
  const n=quantity(count[0])
  if(!Number.isSafeInteger(n) || n<1 || !/^[\p{Script=Han}\d]{2,16}$/u.test(name) ||
    !/^\p{Script=Han}{2}$/u.test(short) || short===alternative)return false
  let confirmed=false
  for(const action of actions){
    if(action.includes(alternative))return false
    if(!action.includes(short))continue
    if(/画外|提及|想象|照片|字幕|打算|准备|待定|或|二选一|不|没|未|禁止|遮挡|[/／]/u.test(action))return false
    for(const clause of action.split(/[，,；;。]/u).filter(t=>t.includes(short))){
      if(!/掌心|手中|手里|拿出|拿着|攥着|举起|摊开|亮出|握着|托着|清晰可见|露出/u.test(clause))return false
      const item=clause.match(/([零一二两三四五六七八九十\d]+)(枚|张|把|双|只|件|个|条|台|辆|本|支)(?:发亮的|闪亮的|锃亮的)?(.+)$/u)
      if(!item || item[2]!==count[2] || quantity(item[1]+item[2])!==n || clause.indexOf(short)!==clause.lastIndexOf(short) ||
        faceValue(item[3].replace(/(?:清晰)?可见$/u,''))!==faceValue(name))return false
      confirmed=true
    }
  }
  return confirmed
}

export function sceneLocation(doc,register,scene,value,line){
  const name=locationName(value)
  if(!name)return
  const previous=doc.scriptScenes.at(-2)
  const side=value.match(/^(内景|外景)[\s｜|·]/u)?.[1]
  const candidates=doc.scenes.filter(r=>!side || !r.side || r.side===side)
  // Strip a surface description only when the remaining name is itself
  // attested as a location. Do not fold a corridor into a neighbouring room.
  const base=s=>s.replace(/(?:湿滑|积水的|铺着)?(?:石材|水泥|柏油|石板)(?:地面?|路面)$/u,'')
  const same=/^同一(?:路段|地点|场景|空间)$/u.test(name)
  const existing=same?candidates.find(r=>r.id===previous?.locationId):
    candidates.find(r=>r.name===name) || only(candidates.filter(r=>base(name)===r.name || base(r.name)===name))
  const row=existing || register('scenes',name,line,value)
  if(side)row.side=side
  if(existing && !same && !row.aliases.includes(name)){
    row.aliases.push(name)
    if(base(row.name)===name)row.name=name
  }
  scene.locationId=row.id
}

// Only consume labelled front matter. Matching speaker IDs are reused so the
// dialogue ledger remains stable when a biography is added to the document.
function frontMatter(doc,lines,clean,register){
  const profiles=[],objects=[],places=[],alternatives=[]
  let section='',person
  for(const [index,raw] of lines.slice(0,doc.scriptScenes[0].line-1).entries()){
    const value=clean(raw),line=index+1
    const title=value.replace(/^[一二三四五六七八九十\d]+[、.．]\s*/u,'')
    if(/^#{1,6}\s/u.test(raw.trim())){
      section=/^(?:核心)?(?:角色|人物)设定/u.test(title)?'cast':/^(?:场景与)?(?:核心)?道具/u.test(title)?'assets':''
      person=null
      continue
    }
    if(!section)continue
    const profile=section==='cast' && value.match(/^\d+[、.．]\s*([^：:（(，。]{1,16})[（(](.{1,100})[）)]$/u)
    if(profile){
      person={name:profile[1].trim(),profile:profile[2],line}
      profiles.push(person)
      continue
    }
    const place=section==='assets' && value.match(/^场景\s*\d+[（(][^）)]+[）)]\s*[:：]\s*(.+)$/u)
    if(place){places.push({line,text:place[1]});continue}
    if(section==='cast'){
      const appearance=value.match(/^(?:外表|外貌|造型|外观)[:：]\s*(.+)$/u)
      if(!person || !appearance)continue
      person.appearance=appearance[1]
    }else if(!/^\s*[-*•]\s+\*\*/u.test(raw))continue
    for(const [,label] of raw.matchAll(/\*\*([^*\n]{2,64})\*\*/gu)){
      const choice=compact(label).replace(/（/gu,'(').replace(/）/gu,')').match(/^([^()：:或/／]{2,32})\(或([^()：:或/／]{2,32})\)$/u)
      if(choice)alternatives.push({choices:choice.slice(1),line})
      if(/[（）()：:]/u.test(label))continue
      for(const word of label.split(/[/／]/u))objects.push({word:compact(word),line})
    }
  }
  const actions=doc.events.filter(withoutSpeech).map(e=>compact(e.text.replace(/“[^”]*”/gu,'')))
  if(alternatives.length){
    const physical=actions.map(t=>t.replace(/^(?:\d+[.、．])?\[[^\]]{1,40}\]/u,cue=>cue.replace(/[/／]/gu,'')).replace(/「[^」]*」|『[^』]*』|"[^"]*"/gu,''))
    for(const {choices,line} of alternatives){
      const word=only(choices.filter((w,i)=>selectedProp(w,choices[1-i],physical)))
      if(!word)continue
      const short=word.slice(-2)
      if(objects.some(r=>r.word.endsWith(short)) || doc.props.some(r=>r.name.endsWith(short)) ||
        alternatives.some(r=>r.choices!==choices && r.choices.some(w=>w.endsWith(short))))continue
      objects.push({word,line})
    }
    objects.sort((a,b)=>a.line-b.line)
  }
  for(const p of profiles){
    if(!p.appearance || profiles.filter(r=>r.name===p.name).length!==1)continue
    const matches=doc.characters.filter(c=>c.aliases.includes(p.name))
    const c=only(matches) || (!matches.length && actions.some(t=>t.includes(p.name)) && register('characters',p.name,p.line))
    if(c && !c.text)Object.assign(c,{profile:p.profile,profileLine:p.line,text:p.profile+'。'+p.appearance})
  }
  for(const r of doc.scenes){
    const label=r.name.slice(-3)
    const match=only(places.filter(p=>label.length>=2 && p.text.split(/[（(]/u)[0].includes(label) && !p.text.startsWith('紧邻'+label)))
    if(match && doc.scenes.filter(a=>a.name.endsWith(label)).length===1){
      r.text+='。'+match.text
      r.descriptionLine=match.line
    }
  }
  for(const {word,line} of objects){
    const root=word.replace(numberPrefix,'').replace(/^一叠/u,'').replace(/^.*的/u,'')
    const short=root.slice(-2)
    if(!/^[\p{Script=Han}]{2}$/u.test(short) || /外表|外观|造型|外貌|道具|场景/u.test(short))continue
    const unique=objects.every(r=>r.word===word || !r.word.endsWith(short))
    const shorter=root.match(/([\p{Script=Han}]{2})(?:保温|收纳|工具)(箱|袋|盒)$/u)
    const aliases=[short,shorter && shorter[1]+shorter[2]].filter(a=>a && unique && actions.some(t=>t.includes(a)))
    const alias=aliases.length>0
    if(!alias && !actions.some(t=>t.includes(root)))continue
    if(doc.props.some(r=>r.aliases.includes(root) || alias && r.aliases.includes(short)))continue
    // A generic label such as 一叠 is less precise than a unique, counted
    // denomination physically handled in the screenplay.
    const denomination=t=>t.replace(/一?百元/gu,'100元')
    const notes=word.startsWith('一叠')?actions.flatMap(t=>
      [...t.matchAll(/(?:抽出|取出|递出|拿出)([一二两三四五六七八九十\d]+张)([^，。；、]{1,48})/gu)]
        .filter(m=>denomination(m[2]).startsWith(denomination(root))).map(m=>m[1]+root)):[]
    const description=only(notes) || word.replace(/^一叠/u,'')
    const row=register('props',root,line,description,aliases)
    const count=description.match(numberPrefix)
    if(count){
      const n=quantity(count[0])
      if(n>0)Object.assign(row,{quantity:n,unit:count[2]})
    }
  }
}

export function plainEvidence(doc,lines,clean,register){
  if(!doc.scriptScenes?.length || doc.episodes?.length || doc.shots.length)return
  frontMatter(doc,lines,clean,register)
  const scenes=doc.scriptScenes
  if(scenes.every(r=>r.durationSec>0)){
    const total=scenes.reduce((n,r)=>n+r.durationSec,0)
    const [low,high]=doc.durationRangeSec||[]
    if(!doc.targetSec || low && total>=low && total<=high)doc.targetSec=total
  }
  for(const event of doc.events.filter(withoutSpeech)){
    const cue=event.text.match(/^(?:\d+[.、．]\s*)?\[([^\]]{1,40})\]\s*(.+)$/u)
    if(cue)Object.assign(event,{camera:cue[1],action:cue[2]})
  }
}

// Resolve only a paired form of address before a pause, against the single
// addressee of an immediately preceding, same-scene action. Units, paths,
// alternatives in dialogue and ambiguous casts stay untouched.
export function addressChoice(doc,d){
  const m=d.text.match(/^(丫头|小子|小姑娘|小伙子|小弟弟|小妹妹)\s*[/／]\s*(丫头|小子|小姑娘|小伙子|小弟弟|小妹妹)(?=[，,！!。…])/u)
  if(!m || d.shotId || d.mode!=='on_screen')return
  const at=doc.events.findIndex(e=>e.id===d.eventId)
  const prev=doc.events[at-1],current=doc.events[at]
  const female=n=>/丫头|小姑娘|小妹妹/u.test(n)
  const actions=prev?.action||prev?.text||''
  const candidates=doc.characters.filter(c=>c.id!==d.characterId && actions.includes(c.name))
  const child=only(candidates)
  const sex=child?.profile?.match(/男孩|女孩|小男生|小女生/gu)
  const speaker=doc.characters.find(c=>c.id===d.characterId)
  const contact=child && ['拉起','牵住','抱住','扶起','看向','望向','对着','转向','递给'].some(v=>actions.includes(v+child.name))
  if(!prev || !withoutSpeech(prev) || !current.sceneLine || prev.sceneLine!==current.sceneLine ||
    !speaker || !actions.includes(speaker.name) || !contact || !only(sex||[]) || female(m[1])===female(m[2]) ||
    /没有|并未|画外|拒绝|照片|离开/u.test(actions))return {unresolved:true}
  const chosen=female(m[1])===sex[0].includes('女')?m[1]:m[2]
  return {spoken:chosen+d.text.slice(m[0].length),reason:'按第'+prev.line+'行受话者'+child.name+'与第'+child.profileLine+'行角色设定，草稿只读“'+chosen+'”'}
}
