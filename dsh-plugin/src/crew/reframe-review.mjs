import {projectPoint,views,validView} from '../production/scene-space.mjs'

const id=row=>row?.shot_id||row?.id
const unique=(rows,key)=>{
  const found=rows.filter(r=>id(r)===key)
  if(found.length===1)return found[0]
}

// Use the full ordered plan even when the camera is only redoing a pair.
export function matchOptics(batch,order,directors){
  if(!Array.isArray(order)||!Array.isArray(directors)||!Array.isArray(batch))return ''
  const pairs=[]
  for(const s of batch){
    const at=unique(order,id(s)),before=order[order.indexOf(at)-1]
    if(!at?.scene_id || at.scene_id!==before?.scene_id || !id(before) || !unique(order,id(before)))continue
    const a=unique(directors,id(before)),b=unique(directors,id(at))
    if(a?.scene_id!==at.scene_id || b?.scene_id!==at.scene_id || b.spatial_lock?.cut_type!=='match' ||
       [a,b].some(d=>views(d.spatial_lock).length!==1 || !validView(d.spatial_lock?.view) ||
        !/固定/u.test(d.camera) || /变焦|推拉|不固定/u.test(d.camera)))continue
    const x=a.spatial_lock.view,y=b.spatial_lock.view
    if(x.hfov!==y.hfov || ['eye','target'].some(k=>x[k].some((v,i)=>v!==y[k][i])))continue
    pairs.push([id(before),id(at),x.hfov,+(18/Math.tan(x.hfov*Math.PI/360)).toFixed(1)])
  }
  return pairs.length?'\n【固定机位匹配】前镜、本镜、共同水平视角度数、按36mm画宽直线投影估算的等效焦距mm '+JSON.stringify(pairs)+
    '。04已明确同机位同视角，保持相同画幅、取景范围与等效焦距。估值是核对依据，不能覆盖原稿指定参数。两镜均为本岗未锁定提案时，若同画幅焦距不一致，用 repair 统一为与该视角相符的数值并复核焦点与构图；不可把摄影提案差异交给用户裁决。保留批外镜头、已锁参数、轴线与动作；硬约束有冲突仍须退回。':''
}

// Compare only explicitly fixed, full-frame-equivalent proposals. A
// partial redesign must respect a retained neighbour on either side.
export function lensConflicts(batch,order,directors,cameras,previous,next){
  if(![batch,order,directors,cameras].every(Array.isArray))return []
  const active=new Set(batch.map(id).filter(Boolean)),issues=[]
  const specs=[previous,...cameras,next].filter(Boolean)
  const focal=c=>{
    if(!/^(?:固定|固定机位|固定镜头)$/u.test(c?.camera_motion?.primary) || typeof c.focal_length!=='string')return
    const mm=c.focal_length.normalize('NFKC').replace(/\s+/gu,'').replace(/毫米/gu,'mm')
    if(!/^全画幅等效(?:焦距)?/u.test(mm) && !/\(全画幅等效\)$/u.test(mm))return
    return /^([1-9]\d*(?:\.\d+)?)mm$/iu.exec(mm.replace(/^全画幅等效(?:焦距)?[:]?|\(全画幅等效\)$/gu,''))?.[1]
  }
  for(const [i,s] of order.entries()){
    const prev=order[i-1],x=id(prev),y=id(s)
    if(!x || !y || !s.scene_id || s.scene_id!==prev.scene_id || !unique(order,x) || !unique(order,y) ||
      !active.has(x) && !active.has(y))continue
    const a=unique(directors,x),b=unique(directors,y)
    if(a?.scene_id!==s.scene_id || b?.scene_id!==s.scene_id || b.spatial_lock?.cut_type!=='match' ||
      [a,b].some(d=>views(d.spatial_lock).length!==1 || !validView(d.spatial_lock?.view) ||
        /变焦|推拉|不固定|变换焦距/u.test(d.camera)))continue
    const u=a.spatial_lock.view,v=b.spatial_lock.view
    if(u.hfov!==v.hfov || ['eye','target'].some(k=>u[k].some((n,j)=>v[k][j]!==n)))continue
    const f=focal(unique(specs,x)),g=focal(unique(specs,y))
    if(!f || !g || +f===+g)continue
    const target=[x,y].filter(k=>active.has(k))
    issues.push(x+' '+f+'mm 与 '+y+' '+g+'mm 全画幅等效焦距冲突。两镜固定且 match 的视点、目标和水平视角均相同。仅核实本批 '+target.join('、')+
      ' 的 focal_length 与构图，保留批外参数。'+(target.length===2?'按36mm画宽估算约 '+(18/Math.tan(u.hfov*Math.PI/360)).toFixed(1)+'mm，仅作参考。':'')+'若硬约束不相容则退回。')
  }
  return issues
}

// Only exported captions are evidence. Explicit empty windows keep a
// concurrent action from borrowing a caption scheduled for a later shot.
export function captionReadback(batch,segments){
  if(!Array.isArray(batch) || !Array.isArray(segments) || !segments.some(s=>Array.isArray(s?.post_captions) && s.post_captions.length))return ''
  const windows=[],shared=new Map()
  for(const row of batch){
    const item=unique(segments,id(row))
    if(!id(row) || !item || !item.compiled_prompt)return ''
    const cards=item.post_captions??[]
    if(!Array.isArray(cards) || cards.length>6 || cards.some(c=>!Number.isFinite(c?.from) || !Number.isFinite(c.to) ||
      c.from<0 || c.from>=c.to || typeof c.text!=='string' || !c.text.trim() || c.text.length>240))return ''
    for(const c of cards)if(c.cue_id!=null){
      if(!/^SUB_[1-9][0-9]*$/u.test(c.cue_id) || !Array.isArray(c.covers) || !c.covers.includes(id(row)) ||
        new Set(c.covers).size!==c.covers.length || c.covers.length<2)return ''
      const cue=[c.covers,c.from,c.to,c.text]
      const prior=shared.get(c.cue_id)
      if(prior && JSON.stringify(prior)!==JSON.stringify(cue) || cards.filter(x=>x.cue_id===c.cue_id).length!==1)return ''
      shared.set(c.cue_id,cue)
    }
    windows.push([id(row),cards.map(c=>c.cue_id?[c.cue_id]:[c.from,c.to,c.text])])
  }
  const index=shared.size?'跨镜字幕仅导出一次，按编号引用。[编号,[覆盖镜号,全片起秒,止秒,原句]] '+JSON.stringify([...shared])+'。':''
  return windows.length?'\n【本批已排字幕】'+index+'[镜号,[[全片开始秒,结束秒,字幕原句]或[编号]]] '+JSON.stringify(windows)+
    '。空数组表示该镜没有后期字幕。combined_check 只按本镜时窗说明可读信息，事件发生时点与字幕出现时点分开。visual_check 不把后期字幕当作实拍内容。audio_check 只写仅听可辨的信息与局限，制作标注的方位、人数、动作不能仅凭声响确认。跨镜补充注明实际镜号；上游矛盾仍须退回。':''
}

// The match equality belongs to the director's two lock fields. A still
// may only show the intersection of that state and its own crop.
export function cutReadback(batch,order,directors,segments,role){
  if(!Array.isArray(directors)||!Array.isArray(order)||!Array.isArray(batch))return ''
  const rows=[],checks=[]
  for(const shot of batch){
    const here=id(shot),s=unique(order,here),prev=order[order.indexOf(s)-1]
    if(!here || !s?.scene_id || s.scene_id!==prev?.scene_id || !id(prev) || !unique(order,id(prev)))continue
    const a=unique(directors,id(prev)),b=unique(directors,here)
    if(a?.scene_id!==s.scene_id || b?.scene_id!==s.scene_id)continue
    const cut=b.spatial_lock?.cut_type,out=a.spatial_lock?.match_out,start=b.spatial_lock?.match_in
    if(!['match','reframe','reestablish'].includes(cut) || typeof out!=='string' || !out.trim() ||
      typeof start!=='string' || !start.trim())continue
    rows.push([id(prev),here,cut,cut==='match'?out===start:null,out,start])
    if(cut==='match' && Array.isArray(segments)){
      const left=unique(segments,id(prev))?.shot_master?.cut
      const right=unique(segments,here)?.shot_master?.cut
      if(left && right && typeof left.out==='string' && typeof right.in==='string')
        checks.push({from:id(prev)+'.cut.out',to:here+'.cut.in',equal:left.out===right.in,
          agreesWithDirector:right.type===cut && left.out===out && right.in===start})
    }
  }
  if(role==='06')return rows.length?'\n【表演切点核对】[前镜,本镜,本镜切法,逐字相等,前镜收幅,本镜起幅] '+JSON.stringify(rows)+
    '。先读本镜切法，只有 match 必须逐字相等，false 应退回。reframe 与 reestablish 的 null 表示无需逐字继承，仍须核对动作与空间。逐人核实 end_pose → start_pose。两端明确仍在行进时，起姿不得已站稳，收步若有依据应在本镜 micro_timeline 发生。若上游无矛盾，仅修本岗表演。派单须引用当镜切法及原句。':''
  const readback=checks.length?'【成稿切点复算】'+JSON.stringify(checks)+
    '。仅比 from 和 to，即前镜 out 对本镜 in。本镜 out 是更晚的收幅，不参与本次比较。equal 或 agreesWithDirector 为 false 时核实并退回。逐字相等也须审查动作、声画逻辑。':''
  return rows.length?'\n【导演实值与画面核查】[前镜,本镜,切法,是否满足逐字要求,前镜收幅,本镜起幅] '+JSON.stringify(rows)+readback+
    '。逐字要求仅限04同场 match 的 match_out 与 match_in，false 必须退回，null 为不适用。reframe 改构图，核对动作与空间连续。10起幅提示词和11动作要按本镜取景表现可见状态，不要求全文复写接点，不照抄画外声、后续反应。不可用旧工单替代实值。光影四项逐字核对10与本镜05；跨镜核对固定光源、方向、色温及触发依据。前后取景、手部遮挡或投影面改变可导致阴影细节差异，单凭 shadow_detail 不同不能判换光。确有光向、动作、裁切或接点矛盾仍须指出。':''
}

// Only a confirmed pair in motion at both ends of the edit can
// contradict an explicitly completed stop at the start of this shot.
export function prematureStop(shot,row,order,directors){
  if(!shot?.shot_id || !shot.scene_id || row?.shot_id!==shot.shot_id || !Array.isArray(order) ||
    !Array.isArray(directors) || typeof row.start_pose!=='string')return false
  const at=unique(order,id(shot)),before=order[order.indexOf(at)-1]
  const cast=at?.character_ids
  if(at?.scene_id!==shot.scene_id || before?.scene_id!==at.scene_id || !id(before) || !unique(order,id(before)) ||
    !Array.isArray(cast) || cast.length!==2 || new Set(cast).size!==2 || !cast.includes(row.character_id) ||
    !Array.isArray(before.character_ids) || before.character_ids.length!==2 ||
    !cast.every(k=>k && before.character_ids.includes(k)))return false
  const a=unique(directors,id(before)),b=unique(directors,id(at))
  if(a?.scene_id!==at.scene_id || b?.scene_id!==at.scene_id || !['match','reframe'].includes(b.spatial_lock?.cut_type))return false
  const moving=t=>typeof t==='string' && /(?:^|[，,。；;])\s*两人仍在(?:移动|行进|前行)(?:中)?(?:[，,。；;]|$)/u.test(t) &&
    !/如果|可能|假如|“|「|已停|已站|站稳|停步/u.test(t)
  return moving(a.spatial_lock?.match_out) && moving(b.spatial_lock.match_in) &&
    !/未|没有|并非|不是|不曾|随后|再|禁止|不能|避免|不要|行进|移动|前行|迈步|“|「/u.test(row.start_pose) &&
    /(?:已|已经)(?:在[^，；。]{1,12})?(?:站稳|停稳|停步|站定)(?:了)?(?:[，,。；;]|$)/u.test(row.start_pose)
}

// A reframe changes the view, not the set. Show the reviewer the actual
// projections of markers for people omitted from the new shot's roster.
export function reframeReview(batch,shots,hadReframe=false){
  if(!Array.isArray(shots) || !Array.isArray(batch))return ''
  if(!hadReframe && !shots.some(s=>s?.spatial_lock?.cut_type==='reframe'))return ''
  const data=[],edges=[],cutsIn=[]
  for(const [i,shot] of shots.entries()){
    const lock=shot?.spatial_lock,prior=shots[i-1]
    if(!lock || !id(shot) || !shot.scene_id || prior?.scene_id!==shot.scene_id || !id(prior) ||
       !unique(shots,id(shot)) || !unique(shots,id(prior)))continue
    const source=unique(batch,id(shot)),before=unique(batch,id(prior))
    if(source?.scene_id!==shot.scene_id)continue
    if(before?.scene_id===shot.scene_id && batch.indexOf(source)===batch.indexOf(before)+1){
      const out=prior.spatial_lock?.match_out
      const exact=typeof out==='string' && !!out.trim() && out===lock.match_in
      if(lock.cut_type==='reframe')cutsIn.push([id(shot),out,lock.match_in,lock.transition_reason,shot.edit_cue])
      edges.push([id(prior),id(shot),lock.cut_type,lock.cut_type==='match'?exact:null])
    }
    if(!Array.isArray(source.character_ids) || !lock.layout?.points ||
       !Array.isArray(prior.spatial_lock?.positions))continue
    const outside=[]
    for(const pos of prior.spatial_lock.positions){
      if(!pos?.character_id || source.character_ids.includes(pos.character_id))continue
      const point=lock.layout.points[pos.world_mark]
      const sides=views(lock).map(v=>projectPoint(point,v)?.side)
      if(sides.every(Boolean))outside.push([pos.character_id,pos.world_mark,sides])
    }
    if(outside.length)data.push([id(shot),outside])
  }
  const cuts=edges.length?'\n【本轮同场接点】前镜、本镜、本镜 cut_type、逐字相等。'+JSON.stringify(edges)+
    '。仅 match 要求本镜 match_in 逐字继承前镜 match_out，false 表示未满足。null 表示不适用。reframe 核实动作与空间衔接。仍须核对切法、越轴和实际动作。':''
  const bridge=cutsIn.length?'【切点联合核对】本镜、前镜落幅、本镜起幅、构图变化理由、剪辑点 '+JSON.stringify(cutsIn)+
    '。动作衔接不等于构图不变。将四处文字与实测视角合看，edit_cue 应明确切点，已在相邻接点和 transition_reason 确认的持物与站位不要求逐字重复。若确有缺项或矛盾，指出具体冲突并修对应字段；不得只因可写得更直接就退回。':''
  return cuts+bridge+(data.length?'前镜名单中本镜未要求入画者的原站位在本镜各视角的投影，按镜号、人物、地标、投影顺序列示。'+JSON.stringify(data)+
    '。投影只说明站位，不证明人在场或已离场。核实是否仍在场及遮挡，名单外在场者的站位须各视角均为 offscreen，不能自行增加出镜者、移走人物或改动对白。':'')

}

// Redesign may change framing, never locked speech. Both the preceding
// delivery and the immutable source must agree. Keep the raw reply intact.
export function retainRedesignLine(row,previous,batch){
  if(!id(row) || !row.scene_id || !Array.isArray(row.event_ids) || !row.event_ids.length ||
     typeof row.dialogue!=='string' || !Array.isArray(previous) || !Array.isArray(batch))return row
  const old=unique(previous,id(row)),source=unique(batch,id(row))
  if(!source?.dialogue || old?.dialogue!==source.dialogue || typeof source.dialogue!=='string' ||
     ![source,old].every(r=>r.scene_id===row.scene_id && JSON.stringify(r.event_ids)===JSON.stringify(row.event_ids)))return row
  const a=Array.from(row.dialogue),b=Array.from(source.dialogue)
  if(a.length!==b.length || a.length<8 || a.filter((c,i)=>c!==b[i]).length!==1)return row
  return {...row,dialogue:source.dialogue}
}

// Only pair explicitly named start/exit marks. A last-frame projection
// cannot establish who was visible at the start of the shot.
function framingOptions({marks,projected},positions){
  const exits=positions.filter(p=>p?.exit_evidence)
  if(exits.length!==1 || positions.length<2 ||
     positions.some(p=>!p?.character_id || !marks.includes(p.world_mark)) ||
     new Set(positions.map(p=>p.character_id)).size!==positions.length)return
  const exit=exits[0].world_mark
  const name=/^(.+?)(?:离场方向点|离场点|出画点)$/u.exec(exit)?.[1]
  if(!name)return
  const starts=marks.filter(m=>m===name+'起始点'||m===name+'起点')
  const stay=positions.filter(p=>p!==exits[0]).map(p=>p.world_mark)
  if(starts.length!==1 || stay.includes(exit) || stay.includes(starts[0]))return
  const visible=[starts[0],...stay].map(m=>marks.indexOf(m))
  const angles=projected.filter(([,sides])=>sides[marks.indexOf(exit)]==='offscreen' &&
    visible.every(i=>['left','center','right'].includes(sides[i]))).map(([h])=>h)
  return {start:starts[0],stay,exit,angles}
}

// A dismissal in the script may become a visible exit in the director's
// version. Show partial geometry only as point projections, never as proof
// that the person has left. Never edit the camera or the evidence here.
export function departureReview(batch,shots){
  if(!Array.isArray(batch) || !Array.isArray(shots))return ''
  const rows=[]
  for(const shot of shots){
    const source=id(shot) && unique(batch,id(shot))
    const lock=shot?.spatial_lock
    if(!source?.scene_id || source.scene_id!==shot.scene_id || !unique(shots,id(shot)) ||
       !/遣走|赶走|驱逐/u.test(source.action) || !/走出|离开|离场|跑出|退场/u.test(shot.action) ||
       !Array.isArray(lock?.positions) || !lock.positions.some(p=>p?.exit_evidence))continue
    const points=Object.entries(lock.layout?.points??{})
    const row={shot_id:id(shot)}
    if(points.length && points.length<=12 && views(lock).length===1 && !lock.view?.hidden &&
       points.every(([,xy])=>projectPoint(xy,lock.view))){
      const angles=[...new Set([lock.view.hfov,45,50,55,60,65,70,75,80,90])]
      row.marks=points.map(([key])=>key)
      row.current=lock.view.hfov
      row.projected=angles.map(h=>[h,points.map(([,xy])=>projectPoint(xy,{...lock.view,hfov:h})?.side)])
      row.framing=framingOptions(row,lock.positions)
    }
    rows.push(row)
  }
  return rows.length?'\n【本轮离场核对】'+JSON.stringify(rows)+
    '。遣走或驱逐是原文行为，不等于已出画。exit_evidence 从当前导演 action 逐字摘一段含离场动词的连续短语，不跨逗号、分号或句号；同步更新动作和证据。区分起始点和离场点，不得面朝自身所在点。若有 projected，按 marks 顺序列水平视角及地标投影，current 是实际视角；其他角度仅供核对，不证明身体完全出画。framing.angles 仅列保持现有观察点和朝向时，起点与留场点均在画内、离场点在画外的候选角度。先核对这些点是否对应真实调度，再决定取景。用 match_in 交代起幅，match_out 交代收幅，勿把离场后的点位当作起幅。人物补丁路径为 shots[i].spatial_lock.positions[j] 下的获准叶字段，调整视角用 shots[i].spatial_lock.view.hfov，不得整块替换 view。真实冲突仍须退回。':''
}
