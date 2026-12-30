// Only compare named friendship claims when the same narrative identifies
// a father's friend. Never infer the father's surname or resolve a pronoun.
const friend=/(?:^|[。；，,;\n])(?:而|素|初|时)?([\p{Script=Han}]{2,3})与([\p{Script=Han}]{1,3})善(?=[。；，,;\n]|$)/gu
const said=/(?:吊客|宾客|来客)(?:至|来|既至)?[，,]?(?:多|皆|咸)(?:说|谈|言|道)(?:及|起)?先公(?:寮旧|旧僚|故旧|僚旧)/u
const identity=/(?:多|大多|皆|都|全|大都)(?:是|为)?[^，。；！？\n]{0,10}(?:先公|先父|亡父|父亲)(?:的|之)?(?:旧日僚友|旧僚|故旧|旧友|僚旧|故交|寮旧)/u
const claim=/(?:多|大多|皆|都|全|大都)(?:是|为)(?!说)(?![^，。；！？]{0,8}(?:谈|说起|说到|说及|提及|提起|议论))[^，。；！？\n]{0,10}(?:先公|先父|亡父|父亲)(?:的|之)?(?:旧日僚友|旧僚|故旧|旧友|僚旧|故交|寮旧)/u
// Only carry a named group over a semicolon followed immediately by 其中.
const guestClauses=text=>text.replace(/((?:吊客|宾客|来客)(?:到来|来访|上门|至|来|既至))[；;](?=其中)/gu,'$1，').split(/[。；！？\n]/u)
const guestNoun=/吊客|宾客|来客/u
const topic=/(?:谈及|谈起|谈论|议论|说起|多说|提及|说到|谈到|谈的是)[^。！？；，,\n]{0,14}?(?:先公|先父|亡父|父亲)[^。！？；，,\n]{0,8}?(?:旧日僚友|寮旧|旧僚|故旧|僚旧|旧友|故交|同僚)/u
const mentions=(line,subject)=>guestNoun.test(line) || guestNoun.test(subject||'')
const guestLine=text=>text.split(/[。；！？\n]/u).find(s=>guestNoun.test(s)&&topic.test(s))
function namedFather(raw,line,subject,names){
 if(!mentions(line,subject))return false
 const hit=line.match(topic)?.[0]
 if(!hit)return false
 return names.some(name=>['先父','亡父','父亲','先公'].some(role=>
   [name+role,name+'的'+role,name+'之'+role].some(form=>hit.includes(form)&&!raw.includes(form))))
}
export function classicalRelationshipIssues(source,draft,narrate){
 if(typeof source!=='string'|| !/执友|吊客|宾客|来客/u.test(source))return []
 const raw=narrate(source),issues=[]
 const names=Array.isArray(draft.character_bios)?draft.character_bios.map(b=>b?.name)
   .filter(name=>typeof name==='string' && name.length>=2):[]
 const relations=new Map()
 if(/父(?:亲)?(?:之|的)?执友/u.test(raw))for(const [,name,who] of raw.matchAll(friend)){
  if(!relations.has(name))relations.set(name,[])
  relations.get(name).push(who)
 }
 const guests=said.test(raw) && !guestClauses(raw).some(s=>
   /吊客|宾客|来客/u.test(s) && identity.test(s) && !said.test(s))
 function inspect(value,path,subject=''){
  const text=narrate(value)
  if(guests && guestClauses(text).some(line=>namedFather(raw,line,subject,names)))
   issues.push(path+' 来客谈话中的“先公”被加上人物姓名。没有明确归属时保留原称，不根据吊唁场合或交情补写亲属关系。同步正文、事件和小传。')
  for(const [name,people] of relations){
   for(const who of names){
    if(name===who || !raw.includes(who) || !raw.includes(who.slice(-1)+'常以'+name.slice(-1)+'，父之执友'))continue
    const inverse=who+'是'+name+'父亲的执友'
    if(text.includes(inverse) && !raw.includes(inverse))issues.push(path+' 复核“父之执友”的关系方向，勿交换执友与后辈。')
   }
   if(people.length!==1 || !text || (!text.includes(name) && !subject))continue
   const [person]=people
   const wrong=[...text.matchAll(/(?:与|和|同)([\p{Script=Han}]{1,4}?)(?:交好|相善|要好|为好友)/gu)].some(m=>{
     const clauses=text.slice(0,m.index).split(/[，,。；！？\n]/u)
     const prefix=clauses.at(-1)
     if(/^(?:他|她|其|之)$/u.test(m[1]) && clauses.at(-2)?.includes(person))return false
     return (prefix===name || prefix===name+'又' || (!prefix && subject===name)) &&
       !m[1].endsWith(person) && !raw.includes(name+m[0])
   })
   if(wrong)issues.push(path+' 对照“'+name+'与'+person+'善”及“父之执友”，核实交好对象。保留原称，不将父辈交情移给下一代或含混代词。同步正文、事件和小传。')
  }
  if(guests && guestClauses(text).some(s=>
      /吊客|来客|宾客/u.test(s+subject) && claim.test(s)))
    issues.push(path+' 核对来客谈论的对象与来客本人的身份。谈及先公旧僚不证明来客就是旧僚，勿擅定先公是谁的父亲。保留谈论行为，同步正文、事件和小传引文。')
 }
 if(!guests && !relations.size)return []
 inspect(draft.body,'body')
 if(Array.isArray(draft.character_bios))draft.character_bios.forEach((bio,i)=>{
  for(const field of ['background','relationships','behavior','inner','choice','portrait'])
   inspect(bio?.[field],'character_bios['+i+'].'+field,bio?.name)
 })
 return issues
}

// Only ask for named actions that are present in both the source and the
// approved narrative. An event can cover several actions in one excerpt.
const coverage=[
 [/排摈|排挤|排斥/u,/排摈|排挤|排斥/u],
 [/(?:上封|上奏|奏疏)[^。！？]{0,4}[。，；]?大陈/u,/(?:陈说|陈述|力陈|陈明|大陈)[^，。；！？\n]{1,14}/u]
]
export function classicalCoverageIssues(source,draft,narrate){
 if(typeof source!=='string')return []
 const text=narrate(draft.body),issues=[]
 if(!source.includes('原文另记') && /(?:^|[。，；！？\n])原文另记/u.test(text))
  issues.push('body 出现编校插语“原文另记”。直接叙述有据事实，勿把来源核查说明写进正文，同步修改摘录。')
 if(!/排摈|排挤|排斥|吊客|宾客|来客|上封|上奏|奏疏|才器|怒/u.test(source))return issues
 const raw=narrate(source)
 if(Array.isArray(draft.events) && draft.events.length && draft.events.every(e=>typeof e==='string')){
  const missing=[]
  // Distinguish the immediate response to the first event from a later
  // reaction. A later deadline alone does not cover the earlier escalation.
  const response=/(?:大怒|震怒|益怒|愤怒|盛怒)[，,、；]?\s*(?:反而|反倒|却|随即|立即|又|乃|遂)?(更促之|加紧(?:催办|督促|催促)|催得(?:更|越发|更加)紧|催促得(?:更|越发|更加)紧)/gu
  const escalation=s=>[...s.matchAll(response)].filter(m=>!/(?:并未|不曾|没有|并不|未|并非|若|假如|倘若)$/u.test(s.slice(0,m.index)))
  if(escalation(raw).length){
   for(const [,action] of escalation(text)){
    if(!draft.events.some(e=>narrate(e).includes(action)) && !missing.includes(action))missing.push(action)
   }
  }
  const line=said.test(raw) && guestLine(text)
  if(line){
   const phrase=line.match(topic)[0]
   if(!draft.events.some(e=>e.includes(phrase)))missing.push(phrase)
  }
  for(const [origin,action] of coverage){
   if(!origin.test(raw))continue
   const phrase=text.match(action)?.[0]
   if(phrase && !draft.events.some(e=>e.includes(phrase)))missing.push(phrase)
  }
  if(missing.length)issues.push('events 未覆盖正文中的关键行动或奏疏内容：'+missing.join('、')+'。按正文原序逐字摘录，同一事件可连同前后句整段摘取。一次同步提交完整 events，保留其他动作和结局，不得删减正文来消除缺项。')
 }
 if(!Array.isArray(draft.character_bios) || !/重其才器[，,]?(?:深加|甚)?敬慕/u.test(raw) ||
   /互相敬慕|相互敬慕|彼此敬慕|互相敬重/u.test(raw))return issues
 const cast=draft.character_bios
 for(const [i,bio] of cast.entries()){
  const a=bio?.name
  if(typeof a!=='string'|| a.length<2 || !raw.includes(a.slice(-1)+'重其才器'))continue
  for(const other of cast){
   const b=other?.name
   if(typeof b!=='string' || b===a || b.length<2 || !raw.includes(b))continue
   if(!['看重','也看重','敬慕','敬重'].some(v=>text.includes(a+v+b+'的才器')) ||
     ['看重','也看重','敬慕','敬重'].some(v=>text.includes(b+v+a+'的才器')))continue
   for(const k of ['inner','background','relationships']){
    const note=narrate(bio[k])
    if(['受到','为','也为','被'].some(v=>['敬慕','敬重','所敬重','所敬慕'].some(w=>note.includes('其才器'+v+b+w))))
     issues.push('character_bios['+i+'].'+k+' 对照正文核实敬慕方向。'+a+'看重'+b+'的才器，勿将才器归属和敬慕者互换。')
   }
  }
 }
 return issues
}
