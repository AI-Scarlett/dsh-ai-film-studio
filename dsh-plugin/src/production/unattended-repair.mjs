import {checkTickets} from '../review-policy.mjs'
import {freshRepairs} from '../crew/first-pass.mjs'
import {shotLists} from '../crew/workflow.mjs'
import {invalidateForRepair,queueRoutes} from './dispatch.mjs'

// A verdict can only request a change to a field the reader actually saw.
// Never let a rejected audit become a second vote on an unchanged draft.
const owners=['04','05','06','10','11']
const valid=v=>typeof v==='string' && !!v.trim()
const strings=v=>valid(v)?[v]:v && typeof v==='object'?Object.values(v).flatMap(strings):[]
const normalize=v=>v.replace(/\s+/gu,'')
function present(s,{owner,shot,quote}){
  return s.outputs[owner].data[shotLists[owner]].some(r=>r.shot_id===shot &&
    strings(r).some(v=>normalize(v).includes(normalize(quote))))
}

export function pendingDenials(s){
  const history=s.auditHistory||[]
  for(const {evidence,version} of history){
    if(!(s.outputs['12'].version>version) || evidence.some(t=>present(s,t)))
      throw Object.assign(new Error('独立场记退回的原句尚未修正或未重新终审，禁止原样重审'),{code:'AUDIT_UNCHANGED'})
  }
  return history.flatMap(h=>h.evidence)
}

export function routeDenial(s,project){
  const audit=s.independentReview,review=audit?.attempts.at(-1)
  const qc=review?.result?.coverage_qc,issues=qc?.missing_entities,tickets=review?.result?.tickets
  if(qc?.passed!==false || !Array.isArray(issues) || !issues.length ||
     s.tickets.length>=s.options.maxRepairPasses || s.usage.requests>=s.options.maxRequests ||
     s.unattended.uncertain || s.usage.requests!==s.trace.filter(t=>t.kind==='request').length ||
     Object.keys(s.pendingRepair||{}).length || !Array.isArray(tickets))return false
  const clips=project.shots,ids=clips.map(c=>c.shot_id)
  const checked=checkTickets({decision:'route',tickets,issues,patches:[]},
    {role_id:'12',scope:{owners,ids,clips}})
  if(!checked.tickets)return false
  const evidence=[]
  for(const [i,t] of checked.tickets.entries()){
    const raw=tickets[i],shot=t.shot_ids[0],quote=raw.quote
    if(!shot || t.shot_ids.length!==1 || raw.shot_ids.length!==1 || shot!==raw.shot_ids[0] ||
      !owners.includes(t.owner) || !valid(quote) || normalize(quote).length<6 || quote.length>200 ||
      !t.message.includes(quote) || !t.message.includes(shot))return false
    const item={owner:t.owner,shot,quote,issue:t.message}
    if(!present(s,item))return false
    evidence.push(item)
  }
  const routes=new Map(),identities=[]
  if(!queueRoutes(routes,'12',checked.tickets,project,s.outputs,identities))return false
  const {fresh,skipped}=freshRepairs(routes,s.tickets,identities)
  if(!fresh.size || skipped.length)return false
  const invalidated=invalidateForRepair(s,fresh)
  const targets=Object.fromEntries([...fresh].map(([id,rows])=>[id,[...rows]]))
  const pass=(s.pass||0)+1
  ;(s.auditHistory??=[]).push({pass,version:s.outputs['12'].version,evidence,audit})
  s.tickets.push({pass,stage:'audit_dispatch',identities,invalidated,targets})
  s.pass=pass
  s.pendingRepair=structuredClone(targets)
  delete s.independentReview
  Object.assign(s.unattended,{passed:false,phase:'production'})
  return true
}
