// A cutaway can separate two views of one person carrying the same item.
// Use only explicit, attributed grips. Do not infer a hand from screen side.
const list=v=>Array.isArray(v)?v:[]
function grips(row,cast){
  const people=list(row.spatial_lock?.positions).filter(p=>p?.screen_side && p.screen_side!=='offscreen')
  const matches=[]
  for(const clause of String(row.prop_handoff||'').split(/[，,；;。]/u)){
    const direct=clause.match(/^([\p{Script=Han}]{2,8}?)([左右])手(始终|持续|一直|依旧|仍然|仍)?(?:拎|提|握|拿)(?:着|住)?(?:原有的?)?([\p{Script=Han}]{2,8})$/u)
    const reverse=clause.match(/^([\p{Script=Han}]{2,8}?)(仍|依旧|一直)?由([\p{Script=Han}]{2,8}?)([左右])手(?:拎|提|握|拿)(?:住|着|在.*)?$/u)
    if(!direct && !reverse)continue
    const [,name,hand,carry,item]=reverse?[null,reverse[3],reverse[4],reverse[2],reverse[1]]:direct
    if(/不|未|没|正要|准备|禁止|别|假如|可能|画外|随后|再将|才将/u.test(clause))continue
    const actors=list(cast).filter(c=>[c.name,...list(c.aliases)].some(n=>typeof n==='string' && n.endsWith(name)))
    if(actors.length!==1)continue
    const actor=actors[0].id||actors[0].character_id
    if(actor && people.some(p=>p.character_id===actor))matches.push({actor,name,hand,item,carry})
  }
  return matches
}

export function gripConflicts(shots,cast){
  const problems=[],recent=new Map()
  for(const [index,row] of list(shots).entries()){
    if(!row?.shot_id || !row.scene_id){recent.clear();continue}
    const text=[row.action,row.prop_handoff].join(' ').replace(/(?:不|未|没有|无需|避免)(?:发生)?(?:换手|交接|松手|放下)/gu,'')
    if(/另一(?:天|日)|次日|翌日|多年后|闪回/u.test(text))recent.clear()
    if(/换手|交接|(?:改用|换到|移到)(?:另一只|左|右)手|松手|放下|接过|转交|递给/u.test(text)){
      for(const [key,v] of recent)if(text.includes(v.item) || text.includes(v.name) ||
        list(row.spatial_lock?.positions).some(p=>p?.character_id===v.actor))recent.delete(key)
    }
    for(const grip of grips(row,cast)){
      const key=JSON.stringify([row.scene_id,grip.actor,grip.item])
      const prior=recent.get(key)
      if(prior && prior.index<index && index-prior.index<=8 && prior.hand!==grip.hand && grip.carry){
        const message=row.shot_id+' '+grip.name+'的'+grip.item+'写为'+grip.hand+'手持续持有，与'+prior.id+'的'+prior.hand+'手持物记录冲突。核对原文和交接，不补造换手。'
        problems.push({shotId:row.shot_id,previousId:prior.id,field:'prop_handoff',message})
      }
      recent.set(key,{...grip,index,id:row.shot_id})
    }
  }
  return problems
}
