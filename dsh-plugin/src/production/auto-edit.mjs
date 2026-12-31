import {stagePerformance} from '../storyboard/staging.mjs'
// Changes to the draft edit never change the source timeline or a vendor take.
const ms=n=>Math.round(n*1000)
const sum=ns=>ns.reduce((a,b)=>a+b,0)
export function canAdapt(source,options={}){
  return !(options.lockedDuration || options.strictDuration || ['timed','strict_time'].includes(options.mode) ||
    options.locks?.shotDuration || source.intent?.locks?.shotDuration || source.episodes?.length || options.preserveSourceTiming ||
    options.durationBudget && options.durationBudget!=='auto')
}

// Distribute the available handles proportionally in integer milliseconds.
// If the target is infeasible the draft grows and the ordinary duration audit
// must report the difference. Never turn a timing estimate into an approval.
export function adaptEdit(source,clips,options,issues){
  if(!canAdapt(source,options) || !clips.length || issues.some(x=>x.severity==='error'))return
  const target=ms(options.targetSec??source.targetSec)
  if(!source.oii && (!(target>0) || clips.some(c=>c.editSec!=null)))return
  const before=clips.map(c=>ms(c.editSec??c.durationSec))
  const floors=clips.map(c=>Math.ceil(c.minSec*1000-1e-6))
  if(clips.some((c,i)=>!Number.isFinite(before[i]) || !Number.isFinite(ms(c.durationSec)) || !Number.isFinite(floors[i]) || floors[i]<=0 || Math.max(before[i],floors[i])>ms(c.durationSec)))return
  const lengths=before.map((t,i)=>Math.max(t,floors[i]))
  const ids=new Map((source.shots||[]).map(s=>[s.id,s.oii?.sceneId]))
  const trim=(start,end,wanted,minimum)=>{
    let spare=sum(lengths.slice(start,end))-sum(minimum.slice(start,end))
    const need=Math.min(spare,Math.max(0,sum(lengths.slice(start,end))-wanted))
    let cut=need
    for(let j=start;j<end && cut>0;j++){
      const room=lengths[j]-minimum[j],remove=Math.round(room*cut/spare)
      lengths[j]-=remove;cut-=remove;spare-=room
    }
    return need-cut
  }
  // Use local handles first. Without a trusted film clock, keep every
  // adjustment within one contiguous scene.
  for(let i=0;i<clips.length;){
    const start=i++,scene=ids.get(clips[start].sourceShotId)
    if(!source.oii)i=clips.length
    else while(scene && i<clips.length && scene===ids.get(clips[i].sourceShotId))i++
    trim(start,i,source.oii?sum(before.slice(start,i)):target,floors)
  }
  let moved=0
  if(source.oii && target>0 && sum(lengths)>target && sum(before)===ms(source.targetSec)
    && ![options.locks,source.intent?.locks].some(l=>l?.camera || l?.shotCount)
    && source.shots?.length && source.shots.every((s,i)=>ms(s.startSec)===(i?ms(source.shots[i-1].endSec):0) && s.endSec>s.startSec)
    && ms(source.shots.at(-1).endSec)===sum(before)){
    // Only release unused dialogue handles in identified locations.
    // Silence, transitions, the closing card and unbound inserts stay intact.
    const protectedFloors=clips.map((c,i)=>c.dialogue && ids.get(c.sourceShotId)?floors[i]:lengths[i])
    moved=trim(0,clips.length,target,protectedFloors)
  }
  const changed=lengths.filter((n,i)=>n!==before[i]).length
  if(!changed)return
  let cursor=0
  for(const [i,c] of clips.entries()){
    c.priorCut={startSec:c.startSec,endSec:c.endSec,editSec:before[i]/1000}
    c.startSec=cursor/1000;c.endSec=(cursor+=lengths[i])/1000;c.editSec=lengths[i]/1000
  }
  issues.push({severity:'warning',code:'auto_retime',...(moved?{redistributedSec:moved/1000}:{}),message:(moved?'全片调剂对白余量 '+moved/1000+' 秒。':'')+'按对白、动作与机位估时调整 '+changed+' 片的取用窗口，成片 '+sum(before)/1000+' → '+cursor/1000+' 秒。保留原始时码，待实拍或试读核验。'})
  return cursor/1000
}

// Vendor take handles must not become a multi-second silence in the
// middle of a sentence. Use only free tail time, never trim an action.
export function trimSpeechGaps(clips,schedules,budgets,issues,readOnly=false){
  if(issues.some(i=>i.severity==='error'))return
  const cuts=new Map()
  for(let i=0;i+1<clips.length;i++){
    const c=clips[i],next=clips[i+1]
    if(!c.dialogue || !next.dialogue || !c.dialogueIds?.[0] || c.dialogueIds[0]!==next.dialogueIds?.[0] || c.speaker!==next.speaker || c.mode!==next.mode ||
      c.sceneLine!==next.sceneLine || c.masterId!==next.masterId)continue
    const span=c.editSec??c.durationSec
    const start=stagePerformance({...schedules.get(next.id),windowSec:next.editSec??next.durationSec}).speech?.startSec
    const end=stagePerformance({...schedules.get(c.id),windowSec:span}).speech?.endSec
    if(start==null || end==null)continue
    const pause=/[…？！!?。]$/u.test(c.dialogue.trim())?0.8:0.5
    const edit=Math.max(c.minSec,Math.round((end+pause-start)*1000)/1000)
    if(!readOnly && edit<span && stagePerformance({...schedules.get(c.id),windowSec:edit}).minimumSec<=edit)cuts.set(c.id,edit)
    const gap=Math.round(((cuts.get(c.id)??span)-end+start)*1000)/1000
    if(gap>pause+0.5)issues.push({severity:'warning',code:'speech_gap',clipId:c.id,message:'同句跨镜预计停顿 '+gap+' 秒，须保留动作与口型，请联镜试读。'})
  }
  if(cuts.size){
    let cursor=0
    for(const c of clips){
      c.priorCut??={startSec:c.startSec,endSec:c.endSec,editSec:c.editSec??c.durationSec}
      c.editSec=cuts.get(c.id)??c.editSec??c.durationSec
      c.startSec=cursor/1000
      c.endSec=(cursor+=ms(c.editSec))/1000
    }
    for(const scene of budgets.sceneBudgets||[]){
      scene.plannedSec=clips.filter(c=>c.sceneLine===scene.line).reduce((n,c)=>n+ms(c.editSec),0)/1000
    }
    return cursor/1000
  }
}

// An explicit insert in the reference camera notes can describe an action
// within a single prose event. Only split when a unique final clause supplies
// both the named object and the movement. No invented dialogue or events.
export function insertCut(shot,ref,locks){
  if(!ref?.camera || shot.dialogueIds?.length || shot.parts || shot.sceneLine ||
    locks?.camera || locks?.shotCount || locks?.shotDuration)return
  const match=ref.camera.match(/^([^，。；切]{0,30}(?:全景|中景|远景)[^，。；切]{0,16})[，,]?(?:再)?切(?:换至|至|到)?([^，,。；切]{2,20})特写/u)
  if(!match)return
  const [,wide,insert]=match
  const beat=insert.match(/^(?:双手|手部|手|左手|右手)?(拍|按|握|拿|推|递|取|拉|拧|提|放|捡|摸)([\p{Script=Han}]{2,8})$/u)
  const parts=shot.action.split(/[，,；;]/u)
  if(!beat || parts.length<2 || !parts.every(Boolean))return
  const [,verb,object]=beat
  const tail=parts.pop(),first=parts.join('，')
  if(!tail.includes(object) || !tail.slice(0,tail.indexOf(object)).includes(verb) ||
    first.includes(object) || /没有|不曾|没能|未|不要|不能|不许|拒绝|想象|准备/u.test(tail))return
  return [{action:first,camera:wide},{action:tail,camera:insert+'特写'}]
}

// Fit a requested running time before laying out actions and captions. Prefer
// extra room in the shortest takes. A soft target never justifies arbitrary
// padding: at most two seconds and half a take of additional breathing room.
// Suffix bitsets keep discontinuous vendor menus exact without partial edits.
export function fitSilentTakes(clips,allowed,target,captionMs){
  const before=clips.map(c=>c.durationSec)
  const gap=target-sum(before)
  if(!Number.isSafeInteger(target) || gap<=0 || gap>clips.length*2 || target*1000<captionMs ||
    clips.some(c=>c.dialogue || c.dialogueIds?.length || c.editSec!=null || c.sourceShotId ||
      !allowed.includes(c.durationSec) || c.durationSec<c.minSec))return
  const order=before.map((n,i)=>({n,i,steps:[0,1,2].filter(k=>k<=n/2 && allowed.includes(n+k))}))
    .sort((a,b)=>a.n-b.n || a.i-b.i)
  const reachable=[1n]
  for(let i=order.length-1;i>=0;i--){
    const suffix=reachable.at(-1)
    reachable.push(order[i].steps.reduce((mask,k)=>mask|(suffix<<BigInt(k)),0n))
  }
  const has=(mask,n)=>n>=0 && !!(mask & (1n<<BigInt(n)))
  if(!has(reachable.pop(),gap))return
  let left=gap
  for(const {i,n,steps} of order){
    const rest=reachable.pop()
    const step=steps.filter(k=>has(rest,left-k)).sort((a,b)=>{
      const delta=target/clips.length-n
      return Math.abs(a-delta)-Math.abs(b-delta) || b-a
    })[0]
    before[i]=n+step
    left-=step
  }
  return before
}
