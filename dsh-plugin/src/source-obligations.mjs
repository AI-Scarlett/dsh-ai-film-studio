// Only re-open an editor's explicit objection to an exact, ungrounded
// addition. Neither model instructions nor obsolete array indices are reused.
const narration=s=>typeof s==='string'?s.replace(/「[^」]*」|『[^』]*』|“[^”]*”|《[^》]*》|〈[^〉]*〉/gu,'。'):''
function* facts(draft){
 for(const key of ['body','ending'])yield [key,narration(draft?.[key])]
 if(Array.isArray(draft?.events))for(const [i,e] of draft.events.entries())yield ['events['+i+']',narration(e)]
 if(Array.isArray(draft?.character_bios))for(const [i,bio] of draft.character_bios.entries()){
  for(const key of ['name','portrait','background','relationships','inner','choice','behavior','evidence'])
   yield ['character_bios['+i+'].'+key,narration(bio?.[key])]
 }
}
const ungrounded=/(?:无据|无依据|擅自|凭空|正文|草稿|本稿|原文未载[，,]?|原文没有依据[，,]?)(?:擅自)?(?:增写|补写|增加|新增|增添|补出|增设|添加|虚构)(?:了)?[“「]([\p{Script=Han}0-9]{2,24})[”」]/gu
const stated=(text,term)=>text.split(/[，。；！？\n]/u).some(s=>{
 const i=s.indexOf(term)
 return i>=0 && !/(?:未|没有|不曾|并非|不是|无|不见|未写|未载|未说明|并无|未提及|不能确定|没有提到)[^，。]{0,5}$/u.test(s.slice(0,i))
})
export function trackAdditions(tracked,original,before,after,notes){
 if(typeof original!=='string' || !original.trim())return []
 for(const note of notes){
  if(typeof note!=='string')continue
  for(const match of note.matchAll(ungrounded)){
   const term=match[1]
   const prefix=note.slice(0,match.index).split(/[，。；！？]/u).at(-1)
   const suffix=note.slice(match.index+match[0].length).split(/[。；！？]/u)[0]
   if(original.includes(term) || /(?:若|倘|如果|是否|不应|不可|并非|不是|不存在|没有|并未|未曾|并无|避免|不能|并非是|不要|允许|并不)/u.test(prefix) ||
      /(?:有据|有依据|保留此处|符合原文|并无不妥|可以保留)/u.test(suffix))continue
   if(/^(?:正文|草稿|本稿)/u.test(match[0]) &&
      !/(?:原文未|没有依据|不应|不符|无据|无依据|未忠实|未交代|未说明|删去|删除|无此)/u.test(note))continue
   if([...facts(before)].some(([,text])=>stated(text,term)))tracked.add(term)
  }
 }
 const errors=[]
 for(const term of tracked){
  const paths=[]
  for(const [path,text] of facts(after))if(stated(text,term))paths.push(path)
  if(paths.length)errors.push(paths[0]+' 上轮已明确指出无据增写“'+term+'”，当前仍在 '+paths.slice(0,6).join('、')+'。对照原文同步删除无据断言，若存在等义证据则说明冲突，不得直接通过。')
 }
 return errors
}

// Require both a matching rescue predicate and an unsupported collective.
// Unrelated crowd scenes and literal quotations are not evidence of a rescue.
const rescue=/(?:驱夺|夺回|救回|救起|救出|援出|救下|救上)/u
const group=/(?:众人|大家|众皆|众共|数人|数名|多人|多人合力|诸人|群起|合力|一同|共(?:驱|救|夺)|皆(?:驱|救|夺)|众(?:驱|救|夺)|乡人|村民|军士|左右)/u
const newGroup=/(?:众人|大家|数人|多人|几个人)(?:虽|一同|合力|一起|共同|赶来|上前|将[他她其人]|把[他她其人]|驱[\p{Script=Han}]{1,2}){0,3}(?:夺回|救回|救起|救出|援出|救下|救上)/u
export function omittedAgentIssues(source,draft,strip){
 if(typeof source!=='string' || !rescue.test(source) && !/得非|岂非|莫非/u.test(source))return []
 const raw=strip(source),issues=[]
 const anonymous=/(?:^|[，。；\n])(?:虽|乃|遂|后|既|因|方|及|旋)?(?:驱夺|夺回|救回|救起|救出|援出|救下|救上)(?:得)?(?:之|其|[，。；]|$)/u.test(raw) && !group.test(raw)
 const question=/(?:得非|岂非|莫非)[^。！？]{1,64}(?:乎|耶|哉|吗)?[？?]/u.test(raw) && !/不(?:只|止|限|独|唯|惟)|不限于/u.test(raw)
 if(!anonymous && !question)return []
 function check(path,s){
  const text=strip(s)
  if(anonymous && text.split(/[。；！？\n]/u).some(line=>{
   const m=line.match(newGroup)
   return m && !/(?:不是|并非|没有|未见|未说明|不知|是否)$/u.test(line.slice(0,m.index)) &&
    (raw.includes(m[0].slice(-2)) || raw.includes('驱夺') && m[0].endsWith('夺回'))
  }))issues.push(path+' 原文施救动作省略主语，当前补写了多人。保留救援动作和结果，未明示施救者时用被动句，不推定人数。同步人物关系和事件摘录。')
  if(question && /(?:祸患|灾祸|危害|影响|灾害|危机|动乱|损失)(?:已经|已|也)?不(?:只|止|限)(?:于|在|是)[^。！？\n]{1,24}(?:[。；！]|$)/u.test(text))
   issues.push(path+' 原文以疑问收束，当前新增影响范围的确定判断。仅保留有据事实与原问句，勿代作者推断范围。同步摘录。')
 }
 check('body',draft.body)
 if(Array.isArray(draft.character_bios))draft.character_bios.forEach((bio,i)=>{
  for(const k of ['background','behavior','relationships','choice','portrait','inner'])check('character_bios['+i+'].'+k,bio?.[k])
 })
 return issues
}

// Drop superseded literal text only when the objection names one biography
// field, the field changed and no biography still uses the cited wording.
export function refreshBiographyFeedback(notes,prior,next,patches){
 if(!Array.isArray(prior.character_bios) || !Array.isArray(next.character_bios))return notes
 const fields=['behavior','portrait','background','choice','relationships','inner']
 const changes=[]
 for(const patch of patches){
  const path=patch?.path
  if(!Array.isArray(path) || path.length!==3 || path[0]!=='character_bios')continue
  const [,index,key]=path
  if(!Number.isSafeInteger(index) || !fields.includes(key))continue
  const before=prior.character_bios[index],after=next.character_bios[index]
  if(typeof before?.name!=='string'||!before.name || before.name!==after?.name ||
     typeof before[key]!=='string'||typeof after[key]!=='string'||!after[key].trim() ||
     after[key]===before[key] || patch.value!==after[key])continue
  changes.push({index,key,name:before.name,was:before[key]})
 }
 if(!changes.length)return notes
 return notes.map(note=>{
  if(typeof note!=='string'||!note.includes('小传'))return note
  const found=changes.filter(c=>note.includes(c.name)&&note.includes(c.key))
  if(found.length!==1)return note
  const {index,key,was}=found[0]
  const match=note.match(/(?:写成|写为|填成|填为|原为)[“「]([^”」\n]{4,96})[”」]/u)
  if(!match)return note
  const hits=[]
  next.character_bios.forEach((bio,i)=>{
   for(const field of fields)if(typeof bio?.[field]==='string' && bio[field].includes(match[1]))hits.push([i,field])
  })
  if(hits.length){
   // Only identify a unique, unchanged quote in another field of this person.
   // Never redirect edits automatically or discard an independent objection.
   const [i,field]=hits[0]
   const person=next.character_bios[index]
   if(hits.length!==1 || i!==index || key===field || was.includes(match[1]) ||
      next.character_bios.filter(b=>b?.name===person.name).length!==1 ||
      prior.character_bios[index][field]!==person[field] ||
      fields.some(f=>f!==key && note.includes(f)) ||
      !note.slice(0,match.index).trimEnd().endsWith(key))return note
   const target='character_bios['+index+'].'
   return note.slice(0,match.index)+'所引原词位于 '+target+field+'，并非 '+target+key+' 的修改前或修改后内容。勿据此重复修改该栏。对照原文独立核对实际所在栏，仅在确有问题时引用当前原词并提出修订。其余待核意见如下。'+note.slice(match.index+match[0].length).replace(/^[，,]?/u,'')
  }
  // Keep unrelated findings, including those in the same sentence.
  const rest=note.slice(match.index+match[0].length).replace(/^[，,]?/u,'')
  const status=was.includes(match[1])?'所引旧值已被替换。':'所引文字与修改前后两版均不匹配，不得据此返修。'
  return note.slice(0,match.index)+status+'仅按当前 character_bios['+index+'].'+key+' 和原文重审。若当前值仍有缺陷须引当前原词。以下仅为待核意见，已落实的改动不重复提交。'+rest
 })
}

// An encounter establishes a threat. It need not establish loss of an
// identified asset. Ask for a single cross-field review, never infer recovery.
const encounter=/(?:遇|遭)(?:到|上|见)?(?:强盗|盗贼|劫匪|盗|贼)/u
const loss=/(?:被|遭|尽|俱|悉|全|已)(?:夺|盗|劫|抢|失)|所(?:夺|盗|劫|抢)|夺去|劫去|盗去|劫走|偷走|抢走|失窃|丢失|掠走|劫取|被窃|劫掠|抢去|盗取|失之/u
const claims=/(贡金|银两|金银|财物|货物|财货|钱财|行李|盘缠|包袱|银钱|珠宝|粮饷|金子|银子|贡品|货款|钱包)(?:已|全|尽|悉|全部)?(?:被|遭)(?:人|盗贼|强盗|贼人|歹徒)?(?:劫|盗|抢|夺|窃)/gu
export function encounterIssues(source,draft,strip){
 if(typeof source!=='string'||!encounter.test(source)||loss.test(source))return []
 const raw=strip(source)
 if(!encounter.test(raw))return []
 const paths=[]
 for(const [path,value] of facts(draft)){
  const text=strip(value)
  for(const m of text.matchAll(claims)){
   if(!raw.includes(m[1]))continue
   const left=text.slice(0,m.index).split(/[，,。；！？\n]/u).at(-1)
   const right=text.slice(m.index+m[0].length).split(/[。；！\n]/u)[0]
   if(/未|没有|并非|无从|不知|不明|是否|若|倘|可能|猜测|推测|以为|怀疑|传言|听说|担心|假设|不确定|不代表|避免|防止|预防/u.test(left)||
     /与否|是否|未明|不明|未知|未载|不详|不确定|[？?]/u.test(right))continue
   paths.push(path)
   break
  }
 }
 return paths.length?[paths[0]+' 原文明示遭遇盗贼，未见财物损失的明确记载。对照原文一次核实 '+paths.slice(0,12).join('、')+' 中的失窃断言。只保留有据事实，不补写损失、保全或追回。同步核对事件摘录、小传与引文。']:[]
}

// A rejected event list is never evidence. Match a cited source question
// to a unique, unquoted question immediately before a reply in this draft.
export function omittedQuestion(original,current,notes){
 if(!Array.isArray(current?.events) || typeof current.body!=='string')return false
 const raw=narration(original)
 const cited=notes.some(note=>{
  const q=/^(?:events|事件摘录|事件表)\s*(?:漏列|遗漏|漏掉|未覆盖)(?:了)?[^。；「“\n]{0,10}[「“]([\p{Script=Han}]{1,8}(?:问之|问其故|问故))[」”]/u.exec(note)?.[1]
  return q && !/未问|不问|欲问|没问|莫问|并非|若问/u.test(q) &&
    raw.split(q).length===2 && !/(?:非|欲|未|不|将|若|假如|并非)$/u.test(raw.split(q)[0])
 })
 if(!cited)return false
 const prompts=[...narration(current.body).matchAll(/(?:^|[。，；,\n])((?:询问|追问|问)(?:了)?(?:他|她|对方|其)?(?:缘故|原因|理由|为何))[，,][\p{Script=Han}]{1,7}(?:说|回答|答道|答)[：:]。/gu)]
 return prompts.length===1 && !current.events.some(e=>narration(e).includes(prompts[0][1]))
}
