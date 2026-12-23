import {contentHash} from '../production-spec.mjs'

// Offline only. Keep timestamps in edit time, never infer a rendered defect
// from an issue in the text plan. Do not count two versions as independent cases.
export function compareEvidence(a,b){
  if([a,b].some(v=>v?.schema!==1||!v.snapshot?.sourceSha256||!Array.isArray(v.shots)))
    throw new Error('缺少可核验的原稿或制作依据')
  const sameSource=a.snapshot.sourceSha256===b.snapshot.sourceSha256
  const dims=v=>({...v.snapshot.settings,writer:v.snapshot.selection,methods:v.snapshot.edition,
    profile:v.snapshot.profile?.hash,story:v.story?.version,script:v.story?.script})
  const left=dims(a),right=dims(b)
  const changes=Object.keys(left).filter(k=>contentHash(left[k])!==contentHash(right[k]))
  if(!changes.length && a.snapshot.settingsHash!==b.snapshot.settingsHash)changes.push('otherSettings')
  const index=new Map(b.shots.map(r=>[r.id,r]))
  const rows=a.shots.map(x=>{
    const y=index.get(x.id)
    index.delete(x.id)
    if(!y)return {id:x.id,status:'removed'}
    const different=['scene','edit','generationSec','mode','anchors','eventIds','dialogueIds','compiledVideoSlots','composites','audio','screenText','promptHash']
      .filter(k=>contentHash(x[k])!==contentHash(y[k]))
    return {id:x.id,status:different.length?'changed':'same',before:x.edit,after:y.edit,different}
  })
  for(const id of index.keys())rows.push({id,status:'added'})
  const sameTask=sameSource && a.snapshot.settings.targetSec===b.snapshot.settings.targetSec && a.snapshot.settings.mode===b.snapshot.settings.mode
  const fixed=sameTask && !!rows.length && a.shots.every((x,i)=>x.id===b.shots[i]?.id && x.anchors && x.anchors===b.shots[i].anchors) &&
    rows.every(row=>row.different && !row.different.some(k=>['scene','eventIds','dialogueIds','edit'].includes(k)))
  return {sameSource,sameTask,fixed,changes,rows,metrics:[a,b].map(v=>({status:v.status,shots:v.shots.length,...v.metrics}))}
}

export function blindRound(a,b,clipsA,clipsB,round){
  if(!compareEvidence(a,b).sameTask||![1,2].includes(round))throw new Error('盲评须使用同一任务，两轮交换顺序')
  const read=(v,clips)=>{
    if(!v.shots.length||v.shots.length!==clips?.length)throw new Error('盲评镜头数量不符')
    return v.shots.map(({id,promptHash,edit},i)=>{
      const c=clips[i]
      if(c?.id!==id||!c.prompt?.trim()||contentHash(c.prompt)!==promptHash)throw new Error('提示词与本版依据不符')
      return {edit,prompt:c.prompt}
    })
  }
  const x=read(a,clipsA),y=read(b,clipsB)
  return round===1?{A:x,B:y}:{A:y,B:x}
}
export function swappedVotes(first,second){
  if(![first,second].every(v=>['A','B','tie'].includes(v)))throw new Error('需要两次有效判票')
  if(first==='tie'||second==='tie')return first===second?'tie':'inconclusive'
  return first===second?'reversal':first==='A'?'stable_first':'stable_second'
}
export function checkHypothesis(observations){
  const sources=new Set(),support=new Set(),counterexamples=new Set()
  for(const o of observations){
    const hit=o.evidence?.shots?.find(s=>s.id===o.id)
    const hash=o.evidence?.snapshot?.sourceSha256
    if(!hit||!hash||!o.prediction?.trim()||!o.observed?.trim()||!o.failureCondition?.trim()||
      !Number.isFinite(o.at)||!Number.isFinite(hit.edit?.[0])||!Number.isFinite(hit.edit[1])||
      o.at<hit.edit[0]||o.at>=hit.edit[1]||typeof o.matches!=='boolean')throw new Error('缺少预测、观察、失效条件或镜内时码')
    sources.add(hash)
    ;(o.matches?support:counterexamples).add(hash)
  }
  return {sources:sources.size,support:support.size,counterexamples:counterexamples.size,
    independent:sources.size>1,conflicted:[...counterexamples].some(k=>support.has(k))}
}
