import {isDeepStrictEqual} from 'node:util'
import {createHash} from 'node:crypto'
import {hasUnsettledRequest} from './unattended-restart.mjs'
import {pendingDenials} from './unattended-repair.mjs'
import {buildAuditPacket} from './unattended-packet.mjs'
import {auditSystem,layoutAuditSystem,inspectAudit} from './unattended-review.mjs'
import {appendCoverageReview} from './coverage-appendix.mjs'
import {precheckDelivery} from './delivery-precheck.mjs'
import {checkRunEvents} from './run-events.mjs'
import {snapshotChanges} from './production-evidence.mjs'

const digest=text=>createHash('sha256').update(text).digest('hex')
const stop=(code,message)=>{throw Object.assign(new Error(message),{code})}

export function unattendedSummary(s){
  const {phase,restarts,reason,passed}=s.unattended
  const sealed=passed===true && phase==='passed' && s.status==='draft' &&
    typeof s.markdown==='string' && digest(s.markdown)===s.independentReview?.finalHash
  const uncertain=s.unattended.uncertain || s.status!=='running' && hasUnsettledRequest(s)
  if(uncertain)return {phase:'stopped',restarts,passed:false,uncertain:true,reason:'存在未结算请求，无法确认是否已计费，已禁止重复提交'}
  return {phase:passed && !sealed?'stopped':phase,restarts,passed:sealed,
    reason:passed && !sealed?'验收稿摘要不符':reason}
}

// A saved negative decision is evidence, not a transport error. Never sample
// a new opinion on the same text. A positive but incomplete record may get
// one targeted correction, within both of the original run's limits.
export async function sealUnattended(s,{bridge,signal,persist}){
  const policy=s.unattended
  signal?.throwIfAborted()
  if(!s.snapshot || snapshotChanges(s).length || !s.markdown)
    stop('AUDIT_SOURCE_CHANGED','原稿、配置或导出依据已变更')
  const audit=s.independentReview??={original:s.markdown,markdownHash:digest(s.markdown),attempts:[]}
  if(s.markdown!==audit.original || audit.markdownHash!==digest(s.markdown))
    stop('AUDIT_SOURCE_CHANGED','待审导出稿已变化，不能复用场记记录')
  audit.before=precheckDelivery(s.markdown,{full:true})
  if(!audit.before.ok || audit.before.count!==s.clips?.length)
    stop('AUDIT_READBACK','原始导出稿回读失败 '+audit.before.failures.join('、'))
  // Use the same serializable representation before and after SQLite resume.
  const proof=checkRunEvents(s,s.markdown)
  if(proof.issues.length)stop('AUDIT_READBACK','剧情事件仍有阻断或待核 '+proof.issues.map(i=>i.message).join('、'))
  const packet=buildAuditPacket(JSON.parse(JSON.stringify(s)),s.markdown)
  if(s.snapshot.settings.events)packet.eventRequirements=s.snapshot.settings.events
  const previous=pendingDenials(s)
  if(previous.length)packet.returnedIssues=previous
  const prompt=JSON.stringify(packet)
  if(audit.packetHash && audit.packetHash!==digest(prompt))
    stop('AUDIT_SOURCE_CHANGED','逐镜核对依据已变化，不能复用场记记录')
  // A checkpoint is never authority for a passed flag. Recompute the
  // verdict and all quote pointers against the same reopened source.
  if(!Array.isArray(audit.attempts) || audit.attempts.length>2 ||
    audit.attempts.some(a=>!isDeepStrictEqual(a,inspectAudit(packet,a?.result))))
    stop('AUDIT_SOURCE_CHANGED','独立回执内容或引文不符，禁止复用')
  audit.packetHash=digest(prompt)
  policy.phase='audit'
  persist()
  for(;;){
    let review=audit.attempts.at(-1)
    if(review?.passed)break
    const correction=!!review
    if(correction){
      const qc=review.result?.coverage_qc
      if(qc?.passed!==true || !Array.isArray(qc.missing_entities) || qc.missing_entities.length ||
        audit.attempts.length>=2 || (!audit.repairReserved && s.tickets.length>=s.options.maxRepairPasses))
        stop('AUDIT_REJECTED','独立场记退回 '+review.missing.join('、'))
      if(!audit.repairReserved){
        audit.repairReserved=true
        s.tickets.push({stage:'independent_review',targets:{},defects:review.missing})
        persist()
      }
    }
    signal?.throwIfAborted()
    const raw=await bridge.completeJson({system:packet.clips.some(c=>c.layout)?auditSystem+layoutAuditSystem:auditSystem,
      prompt:correction?JSON.stringify({packet,correction:review.missing,
        task:'上轮回执不完整。逐项复查原材料，补齐引文和清单，重新提交完整 JSON。确实无依据或存在冲突必须判为不通过。'}):prompt,
      role_id:'12',temperature:0,maxTokens:9200,selection:s.selection,signal,
      label:correction?'独立场记 · 证据补交':'独立场记 · 原稿与逐镜复核'})
    review=inspectAudit(packet,raw)
    audit.attempts.push(review)
    persist()
    signal?.throwIfAborted()
  }
  const review=audit.attempts.at(-1)
  if(!review.passed || review.packetHash!==audit.packetHash || review.sourceHash!==s.snapshot.sourceSha256 ||
    snapshotChanges(s).length || s.markdown!==audit.original || digest(s.markdown)!==audit.markdownHash)
    stop('AUDIT_SOURCE_CHANGED','核对结果与原稿、逐镜依据或导出稿不符')
  const copy=appendCoverageReview(s.markdown,review)
  const strict=audit.strict=precheckDelivery(copy,{full:true})
  if(!strict.ready || strict.count!==packet.clips.length || strict.failures.length || strict.warnings.length)
    stop('AUDIT_READBACK','附录稿严格回读未通过 '+[...strict.failures,...strict.warnings].join('、'))
  signal?.throwIfAborted()
  const reopened=checkRunEvents(s,copy)
  if(reopened.issues.length||!isDeepStrictEqual(proof,reopened))stop('AUDIT_READBACK','封存前剧情剪入依据发生变化')
  audit.finalHash=digest(copy)
  s.markdown=copy
  Object.assign(policy,{passed:true,phase:'passed',restartSafe:false})
  s.status='draft'
}
