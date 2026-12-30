// Check one journey only. A mention at the destination does not place
// the host on the traveller's road. Never edit the cast automatically.
const visit=/(?:前去|前往|动身|往投|投奔|拜访|探望|投靠)/u
const shared=/(?:同行|同去|一起|一同|相伴|陪同|随行|结伴|相遇|相见|会合|迎接|相迎|来迎|赶来|同路|相逢|会面|同车|同船|同往|到达|抵达|接到|接应|并肩|携手)/u
const plain=s=>typeof s==='string' && s.length<=180 && !/[「」『』“”《》"：:]/u.test(s)
// A principal mentioned only as the sender of an envoy has no
// established place on the journey. Ask for a roster review, never delete.
const envoy=/^(\p{Script=Han}{1,8}?)(?:起初|当初|曾经|曾)?(?:作为|身为|担任)(\p{Script=Han}{1,8})的(使者|信使|使臣|代表)(?:渡江|渡河|过江|出发|上路|启程)(?:而来|而去)?[。.]?$/u
function senderOnly(quote,event,world){
  const pair=plain(quote)&&envoy.exec(quote),members=world?.characters
  if(!pair || pair[1]===pair[2] || event?.speech?.length ||
     !Array.isArray(members) || !Array.isArray(event?.required_characters))return
  for(const name of pair.slice(1,3)){
    const rows=members.filter(c=>c?.name===name)
    if(rows.length!==1 || !rows[0].character_id || !event.required_characters.includes(rows[0].character_id))return
  }
  const evidence=[event.required_actions,event.required_visual_evidence]
  if(evidence.some(rows=>!Array.isArray(rows)||!rows.length||rows.some(s=>!plain(s)||shared.test(s)||
    s.replace(pair[2]+'的'+pair[3],'').includes(pair[2]))))return
  return {fields:['required_characters'],message:'原句仅交代使者与委派人的关系，未写'+pair[2]+'同行。核实本次出行的在场者，保留实际行动人、人物总表和委派关系。不得虚构送行或旅途。'}
}

// The destination of a delegated visit is not a participant in the
// instruction itself. Keep any explicit meeting or reply for review.
const delegated=/托人向(\p{Script=Han}{1,6}?)(?:表达歉意|致歉|道歉|转达歉意)[，,](?:还|又|并)?派(?:人|门生|仆人|使者)(?:前去|去)(?:探看|看望|探望)[。.]?$/u
function delegatedVisit(quote,event,world){
  if(!plain(quote) || shared.test(quote) || event?.speech?.length || !Array.isArray(world?.characters))return
  const target=delegated.exec(quote)?.[1]
  if(!target || quote.indexOf(target)!==quote.lastIndexOf(target))return
  const people=world.characters.filter(c=>c?.name===target)
  if(people.length!==1 || !Array.isArray(event.required_characters) || !event.required_characters.includes(people[0].character_id))return
  for(const rows of [event.required_actions,event.required_visual_evidence]){
    if(!Array.isArray(rows) || !rows.length || rows.some(s=>!plain(s) || shared.test(s) ||
        s.includes(target) && !/(?:托人向|派.{1,10}(?:探看|看望|探望))/u.test(s)))return
  }
  return {fields:['required_characters'],message:'只写委托转达和派人探望，未证明受访者在委托现场。核对本条 required_characters，保留托人、派人、人物总表和后续有据的见面，不补演传达或回应。'}
}

export function journeyGuide(events){
  if(Array.isArray(events)&&events.some(s=>plain(s)&&delegated.test(s)))return '托人转达或派人探望，只按本次动作核实在场人物，受访人不一定在委托现场，后续见面独立核对。'
  if(Array.isArray(events)&&events.some(s=>plain(s)&&envoy.test(s)))return '区分使者与委派人。核实本事件 required_characters，委派关系不证明同行。'

  return Array.isArray(events) && events.some(s=>plain(s) && visit.test(s) && s.includes('在'))?
    '出发、途中、抵达分别核对 required_characters。目的地的受访者仅被提及时保留在 description，不登记为途中在场人物，不安排沿路站位。反向核实抵达前的等待场景。同行、迎接、相遇或发言有据的仍须保留。':''
}
export function remoteHost(quote,event,world){
  const sender=senderOnly(quote,event,world) || delegatedVisit(quote,event,world)
  if(sender)return sender
  const ids=event?.required_characters
  if(!plain(quote) || !visit.test(quote) || shared.test(quote) ||
     !Array.isArray(ids) || !ids.length || event.speech?.length ||
     !Array.isArray(world?.characters) || !Array.isArray(world?.core_scenes))return
  if(Array.isArray(event.required_actions) && event.required_actions.some(s=>typeof s==='string' && shared.test(s)))return
  const scenes=world.core_scenes.filter(s=>s?.scene_id===event.scene_id)
  if(scenes.length!==1)return
  const name=scenes[0]?.name
  if(!plain(name))return
  // Require an explicit route ending at the same place as the source.
  const route=/(?:至|前往|去往|通往|赶往)([\p{Script=Han}]{2,8}?)的?(?:途中|路上|路途)(?:（[^（）]*未载）)?$/u.exec(name)
  if(!route || /(?:及|以及|与|并列|交替|两地|切换|内外|同时|、)/u.test(name))return
  const location=route[1]
  const clauses=quote.replace(/[。.]$/u,'').split(/[，,；;。]/u)
  const present=world.characters.filter(c=>c?.name && ids.includes(c.character_id))
  for(const c of world.characters){
    if(typeof c?.name!=='string' || !c.name || !c.character_id || quote.split(c.name).length!==2)continue
    const index=clauses.findIndex(s=>s.startsWith(c.name) &&
      /^(?:当时|此时|彼时|那时|时)?(?:住|居|身)?在$/u.test(s.slice(c.name.length,-location.length)) && s.endsWith(location))
    if(index<0 || !visit.test(clauses[index+1]||'') || index+2!==clauses.length)continue
    if(!present.some(other=>other!==c && quote.includes(other.name)))continue
    const proof=event.required_visual_evidence
    const fields=[]
    if(ids.includes(c.character_id))fields.push('required_characters')
    if(Array.isArray(proof) && proof.some(t=>typeof t==='string' && t.trim().replace(/[。. ]$/u,'')===clauses[index]))
      fields.push('required_visual_evidence')
    if(fields.length)return {fields,message:c.name+'位于目的地'+location+'，仅有投奔或拜访关系不能证明途中在场。核对本场人物表，保留行路者及有据的同行人；异地人物仍保留在人物总表和原有叙述中，不把异地原句列作路上可见证据，不新增相遇或同行。'}
  }
}
