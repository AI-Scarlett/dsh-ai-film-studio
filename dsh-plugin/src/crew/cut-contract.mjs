import {actionDemand} from '../storyboard/staging.mjs'
import {viewChanged,views,validView} from '../production/scene-space.mjs'
import {actorClauses,exitSupported} from '../production/blocking-evidence.mjs'
import {digest} from './workflow.mjs'
const locked=r=>!r || r.locked || r.approved || r.human_decision || r.field_decisions ||
  r.status && !['DRAFT','REVIEW'].includes(r.status)
const text=v=>typeof v==='string' && v.trim() && v.length<=1200

// The same source facts go to the director and to the reviewer. A gap
// supplies no evidence of sustained posture. Keep the marker and both
// excerpts separate, including when either side is unknown.
const gap=/(?:过了约?|相隔)?(?:些|一段)时日|数日后|多年后|次日|翌日|几天后/u
export function elapsedEndpoints(action){
  if(!text(action))return
  const hits=[...action.matchAll(new RegExp(gap,'gu'))]
  if(hits.length!==1 || /[「」“”『』"‘’]|如果|假如|也许|可能|说起|计划|尚未|未过|没过/u.test(action))return
  const [{0:marker,index}]=hits
  const a=action.slice(0,index),b=action.slice(index+marker.length)
  if(a && !/[。；;，,\s]$/u.test(a))return
  return {before:a||null,marker,after:b||null,interval:'unknown'}
}

export function cutFacts(batch){
  const facts=[]
  for(const s of batch){
    if(!s?.shot_id || !text(s.action) || batch.filter(b=>b?.shot_id===s.shot_id).length!==1)continue
    const ends=elapsedEndpoints(s.action)
    const beats=s.staging?.timeline
    const exact=Array.isArray(beats) && beats.length && beats.every(b=>text(b?.cue) &&
      s.action.includes(b.cue) && Number.isFinite(b.startSec) && b.endSec>b.startSec && Number.isFinite(b.endSec))
    const door=exact && beats.filter(b=>/^(?:开门|打开|推开|拉开)(?:房门|门扇|门)?$/u.test(b.cue)).length===1 &&
      beats.some(b=>/^(?:扶|扶住)(?:房门|门扇|门)$/u.test(b.cue)) &&
      /(?:打开|推开|拉开|开)(?:房门|门扇|门)/u.test(s.action) &&
      !/关门|重新|又开|再次|另[一扇]|两扇|换手|不曾|没有|尚未/u.test(s.action)
    const object=exact && !beats.some(b=>b.kind==='travel') &&
      beats.some(b=>['prop','precision'].includes(b.kind) && /延长|转动轮圈|留下.{0,8}(?:线|痕)/u.test(b.cue))
    if(!ends && !door && !object)continue
    facts.push({id:s.shot_id,...(ends?{time:ends}:{}),...(door?{opening_and_hold:true}:{}),
      ...(object?{object_change:true}:{}),...(exact?{beats:beats.map(b=>[b.kind,b.cue,b.startSec,b.endSec])}:{}),
      ...(door || object?{original_action:s.action}:{})})
  }
  return facts
}
// A first visible result following an unshown handoff needs a cut,
// not an invented in-shot transfer. Reopen only a dependent match.
function firstHeld(a,b){
  if(!a?.scene_id || a.scene_id!==b?.scene_id || a.dialogue || b.dialogue ||
     !text(a.action) || !text(b.action) || /未|没有|并非|假如|如果|可能|[“「『]/u.test(b.action))return
  if(!Array.isArray(b.visual_specs) || !Array.isArray(b.prop_ids) || !Array.isArray(a.prop_ids))return
  return b.visual_specs.find(p=>p?.kind==='prop' && text(p.name) && b.prop_ids.includes(p.id) &&
    !a.prop_ids?.includes(p.id) && !a.action.includes(p.name) &&
    ['手中已有','手里已有'].some(t=>b.action.includes(t+p.name)))?.name
}
function hiddenAtEdge(name,edge){
  return !!name && typeof edge==='string' && edge.split(/[；;，,。]/u).some(t=>
    ['未入画','不入画','在画外','尚未入画','未在本镜呈现','本镜不入画','尚未呈现'].some(end=>t.trim()===name+end))
}
export function revealConflicts(plan,rows){
  const issues=[]
  for(const row of rows){
    const i=plan.findIndex(s=>s?.shot_id===row?.shot_id)
    if(i<1 || !row?.shot_id || !['match','reframe'].includes(row.spatial_lock?.cut_type))continue
    const reframe=row.spatial_lock.cut_type==='reframe'
    if(reframe && !/(?:起幅|切入)(?:时)?已(?:经)?(?:可见|持有|手持|在手)/u.test(row.edit_cue))continue
    const name=firstHeld(plan[i-1],plan[i])
    if(hiddenAtEdge(name,row.spatial_lock.match_in))
      issues.push(row.shot_id+' 的 match_in 把首次持物「'+name+'」写成未入画。按本镜已有持物结果核实切点与构图，若需省略时间用 reframe，禁止补演交接。')
  }
  return issues
}
export function revealRetake(plan,prior,task){
  if(!task?.size || task.has('*') || !Array.isArray(prior))return task
  const out=new Map(task)
  for(const [i,b] of plan.entries()){
    if(!task.has(b.shot_id))continue
    const name=firstHeld(plan[i-1],b)
    if(!name)continue
    const shot=prior.find(r=>r.shot_id===b.shot_id),lock=shot?.spatial_lock
    if(locked(shot)||locked(lock)||lock.cut_type!=='match'||
      !hiddenAtEdge(name,lock.match_in))continue
    out.set(b.shot_id,task.get(b.shot_id)+'。前镜收幅只读。本镜应按已有持物结果设计切入后的新构图，说明时间省略，起幅已可见，禁止补授予动作。')
    const c=plan[i+1],next=prior.find(r=>r.shot_id===c?.shot_id),edge=next?.spatial_lock
    if(c?.scene_id!==b.scene_id || locked(next)||locked(edge)||edge.cut_type!=='match'||
       !text(lock.match_out)||edge.match_in!==lock.match_out)continue
    out.set(c.shot_id,[out.get(c.shot_id),'本镜与前镜原为同机位 match，联动核对新构图与切点；镜内固定不禁止镜间 reframe。保留本镜原动作及声源。'].filter(Boolean).join('。'))
  }
  return out
}

// Only consecutive cuts in the full plan establish an onset. A partial
// retake can contain two non-neighbouring rows of the same scene.
export function onsetBrief(batch,plan){
  if(!Array.isArray(plan)||!Array.isArray(batch))return ''
  const scope=new Set(batch.map(s=>s?.shot_id)),edges=[]
  for(const [i,b] of plan.entries()){
    const a=plan[i-1]
    if(!a?.scene_id || a.scene_id!==b?.scene_id || !a.shot_id || !b.shot_id || a.shot_id===b.shot_id ||
       !scope.has(a.shot_id) || !scope.has(b.shot_id) || !text(a.action) || !text(b.action) ||
       [a,b].some(s=>s.dialogue || /[“”「」『』"]|如果|假如|可能/u.test(s.action)))continue
    const answer=/覆上|搭在|握住|牵住|伸出/u.test(a.action) && !/回握|回应|抽手/u.test(a.action) &&
      /回握|没有抽手|轻轻握回|点头回应/u.test(b.action)
    const sound=/起立鼓掌|响起掌声|掌声响起|开始鼓掌/u.test(b.action) &&
      !/掌声|鼓掌/u.test([a.action,a.sfx,a.sound_design].join(' ')) && !/并未|没有|未曾|不曾|不要/u.test(b.action)
    const stop=/走上|走向|走到|前行|行进/u.test(a.action) && !/停住|停下|停稳/u.test(a.action) &&
      /停住|停下脚步/u.test(b.action) && !/不停|未停|没有停/u.test(b.action)
    if(firstHeld(a,b))edges.push([a.shot_id,b.shot_id,'核对首次持物切入',a.action,b.action])
    if(stop)edges.push([a.shot_id,b.shot_id,'核对停步时点',a.action,b.action])
    if(answer || sound)edges.push([a.shot_id,b.shot_id,sound?'核对声源起点':'核对接触与回应',a.action,b.action])
  }
  return edges.length?'\n【跨镜动作与声音边界】[前镜,后镜,核对点,前镜动作,后镜动作] '+JSON.stringify(edges)+
    '。按实值分别核对。若原文切入时手中已有物件，前镜未入画，后镜起幅即拍持有结果。可用 reframe 交代省略与构图变化，镜内固定不等于禁止镜间改构图。不得用 match 照搬未入画状态或补交接过程。若后镜才停步，前镜只收在抵达或行进中的位置，区分相机停稳与人物停住，不能让人停两次。若后镜才有声源且未指定声先入，前镜 sound_design 和 sfx 不引入该声。若后镜才回应，前镜只写已发生的接触、持物等可见状态，用手与手背的接触位置表示状态，不写回应、没有抽手、尚未回握或尚未回应等评价。仅04的 match 切法要求后镜 match_in 逐字继承前镜 match_out，后镜 action 才保留完整回应。仅说明后镜任务的剪辑提示不等于已经发生。若前镜写早，联动修正前镜及对应 match 接点，不删后镜动作。':''
}

export function cutBrief(batch,shots){
  const facts=cutFacts(batch)
  if(!facts.length)return ''
  // Show the reviewer's actual count for this revision, not a count
  // inferred from the source phrasing or from a previous proposal.
  if(Array.isArray(shots))for(const fact of facts){
    if(!fact.opening_and_hold)continue
    const matches=shots.filter(s=>s?.shot_id===fact.id)
    const stage=batch.find(s=>s?.shot_id===fact.id).staging
    if(matches.length!==1 || !text(matches[0].action))continue
    const {beats}=actionDemand(stage,matches[0].action)
    fact.draft_beats=beats.map(b=>b.verb)
  }
  return '\n【原镜逐项依据，只读】'+JSON.stringify(facts)+
    (facts.some(f=>f.time)?' time 两侧分开取证。match_in 只写起幅瞬间，match_out 只写收幅瞬间。interval 未知，除非另有明文，人物姿势不得外推至间隔全程。':'')+
    (facts.some(f=>f.opening_and_hold)?' opening_and_hold 按原时窗区分一次开门与扶门。draft_beats 如有，列出本稿程序识别的动作，另行核实漏项。描述同一次开启的结果不等于再开一次，另一次操作、换人、换手不能合并。':'')+
    (facts.some(f=>f.object_change)?' object_change 只说明物件动作。不可单凭痕迹延长或转轮新增人物位移。查本人原句，原地可完成且无走位依据时保留原站位，确有走位则逐字列证。':'')+
    (facts.some(f=>f.original_action)?' beats 为类别、原词和起止秒。优先逐字沿用本人本镜 original_action，画面调度另填。动作与预算冲突仍须退修。':'')
}

// Classify the director's proposed camera change before independent
// review. Keep both visible edges and the raw proposal for adjudication.
export function classifyReframes(draft,batch,shots,previous,targets){
  const receipts=[]
  if(locked(draft) || !Array.isArray(draft.shots) || !Array.isArray(batch) || !Array.isArray(shots) ||
     draft.shots.length!==batch.length || draft.shots.some((r,i)=>!r?.shot_id || r.shot_id!==batch[i]?.shot_id) ||
     new Set(shots.map(s=>s?.shot_id)).size!==shots.length)return receipts
  for(const [i,row] of draft.shots.entries()){
    const prev=i?draft.shots[i-1]:previous,a=prev?.spatial_lock,b=row.spatial_lock
    const k=shots.findIndex(r=>r?.shot_id===row.shot_id),source=shots[k]
    if(k<=0 || targets && !targets.includes(row.shot_id) || shots[k-1]?.shot_id!==prev?.shot_id ||
       !row.scene_id || [prev,source,shots[k-1]].some(r=>!r || r.scene_id!==row.scene_id) ||
       [row,b,source,shots[k-1],prev,a].some(locked) || !a.axis_id || a.axis_id!==b.axis_id ||
       !['A','B','neutral'].includes(a.camera_side) || a.camera_side!==b.camera_side ||
       b.cut_type!=='match' || !text(a.match_out) || !text(b.match_in) || !text(b.match_out) ||
       source.cut_type || source.spatial_lock?.cut_type || source.spatial_lock?.locked ||
       source.spatial_lock?.view || source.source_camera_note || source.discontinuity_reason ||
       /同机位|不换机|匹配切|匹配剪辑|保持构图|同一构图|不切镜|一镜到底|match|闪回|次日/iu.test([source.camera,source.action,source.edit_cue].join(' ')))continue
    const last=views(a).at(-1)
    if(!validView(last) || !validView(b.view) || locked(b.view) || !viewChanged(a,b) ||
       b.transition_reason!=null && typeof b.transition_reason!=='string')continue
    const fields=['eye','target','hfov'].filter(key=>JSON.stringify(last[key])!==JSON.stringify(b.view[key]))
    const original=b.transition_reason??null
    if(!text(original)){
      const describe=[last.hfov!==b.view.hfov?(last.hfov>b.view.hfov?'收窄视角':'放宽视角'):'',
        fields.includes('target')?'调整取景中心':'',fields.includes('eye')?'移换机位':''].filter(Boolean).join('、')
      const reason='同轴同侧，'+describe+'，从「'+a.match_out+'」衔接到「'+b.match_in+'」。'
      if(reason.length>240)continue
      b.transition_reason=reason
    }
    b.cut_type='reframe'
    receipts.push({shot:row.shot_id,from:prev.shot_id,fields,original,proposed:b.transition_reason})
  }
  return receipts
}

// Only pre-review drafts. A cut shares one literal edge. Preserve both
// submissions for independent review; never silently fix a new action,
// a changed axis, or an unapproved cut type.
export function inheritEdges(draft,batch,shots,previous,targets){
  const changes=[]
  if(locked(draft)||!Array.isArray(draft.shots)||!Array.isArray(shots)||!Array.isArray(batch)||!batch.length||shots.some(s=>!s?.shot_id)||
    batch.length!==draft.shots.length || new Set(shots.map(s=>s.shot_id)).size!==shots.length ||
    draft.shots.some((r,i)=>!r?.shot_id || r.shot_id!==batch[i]?.shot_id))return changes
  const entries=new Map(shots.map((s,i)=>[s.shot_id,i]))
  for(const [i,row] of draft.shots.entries()){
    const prior=i?draft.shots[i-1]:previous,pos=entries.get(row.shot_id)
    const a=prior?.spatial_lock,b=row.spatial_lock
    if(targets && !targets.includes(row.shot_id))continue
    if(elapsedEndpoints(shots[pos]?.action)?.before===null)continue
    if(!pos || shots[pos-1].shot_id!==prior?.shot_id || !a || locked(row)||locked(b) ||
       b.cut_type!=='match' || viewChanged(a,b) || !row.scene_id || prior.scene_id!==row.scene_id ||
       [pos-1,pos].some(k=>shots[k].scene_id!==row.scene_id || locked(shots[k]) || shots[k].spatial_lock?.locked) ||
       !a.axis_id || a.axis_id!==b.axis_id || !a.camera_side || a.camera_side!==b.camera_side ||
       !text(a.match_out) || b.match_in===a.match_out ||
       b.match_in!=null && typeof b.match_in!=='string')continue
    if(hiddenAtEdge(firstHeld(shots[pos-1],shots[pos]),a.match_out))continue
    changes.push({shot:row.shot_id,from:prior.shot_id,field:'spatial_lock.match_in',
      supplied:b.match_in??null,inherited:a.match_out,version:digest([prior.shot_id,a.match_out])})
    b.match_in=a.match_out
  }
  return changes
}

// Attach production provenance without editing dialogue, blocking or sound.
// A missing sound rationale remains a defect even if the shot is silent.
export function elapsedBrief(batch,shots){
  if(!Array.isArray(batch)||!Array.isArray(shots))return ''
  const rows=[]
  for(const fact of batch){
    if(!fact?.shot_id || !gap.test(fact.action))continue
    const match=shots.filter(s=>s?.shot_id===fact.shot_id)
    if(match.length!==1)continue
    const row=match[0],lock=row.spatial_lock
    const marks=Array.isArray(lock?.layout?.landmarks)?lock.layout.landmarks:[]
    const listed=marks.filter(m=>Object.hasOwn(lock?.layout?.points||{},m))
    const staging=/创作调度|导演拟定|调度提案|创作提案/u.test(row.action||'')
    const points=Object.keys(lock?.layout?.points||{}).filter(k=>/摄影机位|相机位置|摄像机位|^机位|^camera(?:_|$)/iu.test(k))
    const held=/全程不动|一直站|始终站|原地不动|保持原位|全程静止/u.test([row.action,lock?.match_in,lock?.match_out].join(' '))
    rows.push({id:fact.shot_id,source_action:fact.action,staging,review_camera_points:points,
      check_elapsed_hold:held,
      positions:staging && !fact.spatial_lock?.positions?'导演提案，非原文断言':'逐项核实',
      fixed_landmarks:listed,sound:row.sound_design})
  }
  return rows.length?'\n【时间省略的原文与提案】'+JSON.stringify(rows)+'。核对仅在调度提案中出现的站位和姿势与原文兼容，已整体注明的提案不要求逐词重复标记。明确指定的地标仍须核对坐标。review_camera_points 需区分拍摄机位和布景实体。check_elapsed_hold 为真时核实是否误把时段两端站位相同写成中间持续站立。静默须有声画目的，缺失时只修 sound_design，不补音源。':''
}

// A change of coordinates is the director's proposal, never proof that
// an action occurred. Expose the exact pair, source clauses, and write path.
export function movementReview(batch,shots,cast,history=[]){
  if(![batch,shots,cast,history].every(Array.isArray))return ''
  const last=new Map(),rows=[]
  for(const s of [...history,...shots]){
    const lock=s?.spatial_lock,scene=s?.scene_id
    if(!scene || !Array.isArray(lock?.positions))continue
    const index=shots.indexOf(s)
    const match=batch.filter(b=>b?.shot_id===s.shot_id)
    const source=match.length===1 && match[0]?.scene_id===scene?match[0]:null
    for(const [i,pos] of lock.positions.entries()){
      const id=pos?.character_id,mark=pos?.world_mark
      if(!id||!mark)continue
      const key=JSON.stringify([scene,id]),prior=last.get(key)
      if(exitSupported(s,pos,cast)){last.delete(key);continue}
      last.set(key,{id:s.shot_id,mark})
      if(index<0 || !source || !prior || prior.mark===mark || !Array.isArray(source.character_ids) || !source.character_ids.includes(id))continue
      const points=lock.layout?.points
      const a=points?.[prior.mark],b=points?.[mark]
      if(![a,b].every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)))continue
      const people=cast.filter(c=>(c?.id||c?.character_id)===id)
      const name=people.length===1?people[0].name:null
      if(!name || cast.filter(c=>c?.name===name).length!==1)continue
      const clauses=actorClauses(source,pos,cast,{review:true})
      const vector=b.map((v,j)=>Number((v-a[j]).toFixed(4)))
      rows.push({id:s.shot_id,actor:id,from:[prior.id,prior.mark,a],to:[mark,b],vector,clauses,
        ...(cutFacts([source])[0]?.object_change?{prior_mark_path:['shots',index,'spatial_lock','positions',i,'world_mark'],
          prior_mark:prior.mark,condition:'仅物件变化且人物未换位时可沿用，仍须核对可达性和画面投影'}:{}),
        cue:pos.move_evidence||null,path:['shots',index,'spatial_lock','positions',i,'move_evidence']})
    }
  }
  return rows.length?'\n【站位差异】'+JSON.stringify(rows)+'。坐标差仅为导演提案，clauses 为原镜同名句候选。核实哪个人实际移动，原动作有据时写清起点、方向和落点，move_evidence 从 action 逐字引用完整走位。只改手势、轮圈、视线或只有比喻时不能推定人物换位。不能核实时退修，保留其他角色站位。':''
}
