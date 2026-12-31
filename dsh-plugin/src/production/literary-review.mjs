// Questions for an independent reader. No text mutation, production
// veto, or inference of adaptation rights from instructions in a draft.
export const literaryGuide='文学复核逐项给出场次、原句与反证。区分当前已持有数、未来打算及角色误会，检查数量揭示时点。对照成长经历、职业、性格与压力下的选择，核对可见触发。重复和齐声分别检验是否有铺垫、回扣或人物转变。原作争议单列，不因审美偏好判硬错。保真保留原话、声源和人物关系。仅在用户明确授权的改编范围内提出有依据的替代及影响，锁定项不动。'

export function literaryQuestions(turns,bios){
  const questions=[],phrases=new Map()
  const add=(kind,t,question,extra)=>questions.push({kind,line:t.line,speaker:t.speaker,quote:t.text,
    locked:!!t.locked,question,...extra})
  for(const t of turns){
    if(/齐声|同声|众人|合声|异口同声/u.test(t.speaker))
      add('chorus',t,'齐声是否已有共同动机和动作铺垫，是否需要保留人物各自的反应？')
    if(/正好|刚好|每.{0,3}一[个只件张条份]|一.{1,3}一[个只件张条份]/u.test(t.text))
      add('quantity',t,'把当时已到手的数量与分配目标逐项对照，这句话是打算、误会还是事实？')
    const bio=Array.isArray(bios)?bios.find(b=>b?.name===t.speaker):bios?.[t.speaker]
    const trait=String(bio?.profile??bio?.personality??'').match(/怯生生|怕生|内向|腼腆|胆怯|沉默寡言/u)?.[0]
    if(trait && /就要|快来|来买|您看|您试|试试|选这个|买这个/u.test(t.text))
      add('character_choice',t,'小传中的性格与这次主动开口之间，能否从已有情境看出触发原因？',{trait})
    for(const phrase of new Set(t.text.split(/[。！？，、…；!?.,]/u).filter(p=>p.length>=4))){
      const ending=phrase.slice(-5)
      const key=t.speaker+'\n'+ending,first=phrases.get(key)
      if(first && first.line!==t.line)add('repetition',t,'相同句尾再次出现后，信息或关系是否有变化？核实是回扣还是重复说明。',{firstLine:first.line,phrase:ending})
      else phrases.set(key,t)
    }
  }
  return questions
}
