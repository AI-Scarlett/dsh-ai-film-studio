// Check explicit source cues in unquoted narration. Leave changes to the
// editor, including cases where a title may legitimately be part of a name.
const closing=/(?:末了|结尾|最后|文末)(?:仍|再|又)?以(?:一个|一句)?(?:疑问|反问|设问)(?:收住|收束|作结)/u
const advice=/(?:不把|不要把|勿将|不将)原文未(?:载|写|提及|说明)的(?:内容|话|言语)(?:补作|补为|写成|当作)(?:发言|台词|对白)/u
const belief=/(?:有人|众人|人们|世人|听者|乡人)(?:常|也|都|往往|多|皆)?(?:信以为真|深信不疑|相信了)/u
const unload=/(?:卸|放)下?(?:了)?(?:随身|随行|车马)?(?:行装|行李|包袱)/u
const affirmativeUnload=text=>[...text.matchAll(new RegExp(unload,'gu'))].some(m=>
 !/(?:未|未曾|不曾|没有|并非|未载|未说明|未交代|并未|不必|不用|无需|不要|无须)[^，。；！？]{0,4}$/u.test(text.slice(0,m.index)))
const offices=['监军使','节度使','观察使','刺史','太守','侍郎','尚书']
function checkName(name,raw){
 if(typeof name!=='string' || !raw.includes(name))return
 const personal=/^([\p{Script=Han}]{2,4})特进$/u.exec(name)?.[1]
 if(!personal || !offices.some(title=>raw.includes(title+name)))return
 if(['名曰','名叫','名为','姓名是','姓名为'].some(prefix=>raw.includes(prefix+name)))return
 return personal
}
// A surname can be followed by an adverb. Only flag a second entry
// when its sole support is the compound verb in the same exchange.
const normalizeInquiry=text=>text.replace(/[歴歷]/gu,'历')
export function inquiryNames(raw){
 const text=normalizeInquiry(raw)
 const names=new Set()
 for(const hit of text.matchAll(/(?:^|[。！？；，\n])([\p{Script=Han}])历[问問](?:公卿|众人|眾人|群臣|诸人|諸人|左右|诸将|諸將)/gu)){
  const name=hit[1]+'历'
  if(text.indexOf(name)!==text.lastIndexOf(name))continue
  const before=text.slice(Math.max(0,hit.index-96),hit.index)
  if([...before.matchAll(/(?:^|[。！？；，\n])([\p{Script=Han}]{2,3})[问問]/gu)].some(m=>m[1].startsWith(hit[1])))names.add(name)
 }
 return names
}
export function registerIssues(source,draft,narrate){
 if(typeof source!=='string')return []
 const raw=narrate(source),body=narrate(draft.body),issues=[]
 if(/(?:闻|传)[^。！？；\n]{0,12}往往而有/u.test(raw) &&
    !/信之|信其|信以为真|深信|相信|皆信|人信|听信/u.test(raw) && belief.test(body))
  issues.push('body 核对“往往而有”的主语。保留传闻及其发生频度，不补写听者是否相信，勿把传闻定为事实。同步核对摘录。')
 if(/(?:闻|传)[^。！？；\n]{0,12}往往而有/u.test(raw) && !/应验|果验|果然|果如其言/u.test(raw) &&
    /(?:这说法|此说|传闻|这传言|听闻|传说)[^。！？；\n]{0,14}?(?:却|也|竟)?往往应验/u.test(body) &&
    !/(?:并非|未必|不曾|不是|不能说)[^。！？；\n]{0,8}往往应验/u.test(body))
  issues.push('body 原文“往往而有”只写传闻中的事情发生频度，核实是否有应验依据。保留转述与不确定性，同步核对摘录。')
 if(/[屛屏][当當]未[尽盡]/u.test(raw) && !/[屛屏][风風]/u.test(raw) &&
    /[屛屏][风風](?:还|仍|尚)?(?:没|未)(?:有)?(?:摆|放|设|安置)/u.test(body))
  issues.push('body 原文只写屏当未尽，不能凭字面增设屏风。核对收拾、遮掩的动作，具体方式不明时保留歧义，同步摘录及小传。')
 if(/[，,。；]人(?:讶|訝)?[诘詰问問]之[，,]始大[惊驚]/u.test(raw) &&
    /(?:那人|此人|他|她|行路人|提篮人)(?:惊讶|诧异|惊异)(?:地)?(?:追问|诘问|询问)[，,](?:随即|接着|才|便|随后)大惊/u.test(body))
  issues.push('body 核对原文问之或诘之的施受关系。须分清追问者、被问者及随后大惊者，不要把追问与受惊都归给同一人。归属未明时保留省略和歧义，不指定新人物，不补问话，同步摘录与小传。')
 if(raw.includes('税驾') && !unload.test(raw) && affirmativeUnload(body))
  issues.push('body 原文“税驾”表示停车歇息，核实卸行装是否另有依据。勿把停歇扩写成具体搬卸动作。同步核实 events、小传与引文。')
 if(closing.test(body) && !closing.test(raw))
  issues.push('body 把如何收束故事的编校说明写入了叙述。直接保留原有问句和语气，勿加写作分析。同步核对 ending、events。')
 const bios=Array.isArray(draft.character_bios)?draft.character_bios:[]
 const inquiries=inquiryNames(raw)
 bios.forEach((bio,i)=>{
  if(typeof bio?.name==='string' && inquiries.has(normalizeInquiry(bio.name)))
   issues.push('character_bios['+i+'].name 原文仅在同姓问话后出现“历问”连写，须核实逐一询问的动作和发问者，不凭此处另立姓名。归属无据时保留原称，同步核对正文、事件和人物关系，勿改引语。')
 })
 const officesInSource=bios.flatMap(bio=>{
  const name=bio?.name
  if(typeof name!=='string')return []
  const full=name.endsWith('特进')?name:name+'特进'
  const personal=checkName(full,raw)
  return personal?[{personal,full}]:[]
 })
 bios.forEach((bio,i)=>{
  const path='character_bios['+i+']'
  const name=checkName(bio?.name,raw)
  if(name)issues.push(path+'.name 核实“特进”作为散官称号的用法。检查姓名是否应为“'+name+'”，保留原字，官职与姓名分列，同步人物关系、正文与摘录。不要改动原文引语。')
  // Recheck descriptive fields even after body and evidence are corrected.
  for(const field of ['behavior','portrait','choice','inner','relationships','background']){
   const text=narrate(bio?.[field])
   if(!text)continue
   if(raw.includes('税驾') && !unload.test(raw) && affirmativeUnload(text))
    issues.push(path+'.'+field+' 原文只写税驾，人物信息仍增添卸行装。核对该字段，仅保留停歇等有据动作。')
   if(field==='relationships' || field==='background'){
    for(const {personal,full} of officesInSource){
     if(text.includes(full+'的') && !raw.includes(full+'的'))
      issues.push(path+'.'+field+' 关系描述中姓名与官衔仍连写。用“'+personal+'”标明关系，官衔可另列在身份信息中，保留原文引文。')
    }
   }
   if(advice.test(narrate(bio?.[field])) && !advice.test(raw))
    issues.push(path+'.'+field+' 出现如何补写台词的指令。只写有据的人物信息，不给角色增添发言。')
  }
 })
 return issues
}
