import {assetAlias,aliasErrors} from '../exporters/copy-prompt.mjs'

const valid=v=>typeof v==='string' && !!v.trim()
const exact=(a,b)=>Array.isArray(a) && a.length===b.length && a.every((id,i)=>id===b[i])
// The planner appends a plate after the direct slots. A reused plate keeps
// its original contributor order even when later direct slots are reordered.
export function ensembleLayout(plate,direct,master){
  const parts=plate?.componentIds
  if(!/^layout:[1-9]\d*$/u.test(plate?.id) || !Array.isArray(parts) || parts.length<3 ||
    !parts.every(valid) || new Set(parts).size!==parts.length || new Set(direct).size!==direct.length ||
    plate.name!==parts.length+'人站位合成图' || master(plate.id))return
  const actors=[],aliases=[]
  for(const id of direct){
    const a=master(id)
    if(!valid(id) || /^layout:/iu.test(id) || !valid(a?.name) || a.id!==id || a.name===id ||
       !['character','scene','prop'].includes(a.kind) || a.parentId || a.componentIds?.length)return
    if(a.kind==='character')actors.push(id)
    aliases.push(assetAlias(a))
  }
  if(actors.length!==parts.length || !actors.every(k=>parts.includes(k)))return
  const alias=assetAlias({...plate,kind:'layout'})
  return {actors,alias,aliases:[...aliases,alias]}
}
export function ensembleProof(plate,direct,master,prompt,shot){
  const group=ensembleLayout(plate,direct,master),proof=shot?.ensemble
  return !!group && group.alias===plate.alias && !aliasErrors(prompt,group.aliases.map(alias=>({alias}))).length &&
    proof?.id===plate.id && exact(proof.componentIds,plate.componentIds) && valid(proof.basis)
}
