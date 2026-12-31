// The quoted cue can omit a subject or a negation. Resolve both against
// the original clause, before a cut changes the remembered performer.
const list=v=>Array.isArray(v)?v:[]
const clean=v=>String(v??'').replace(/^@/u,'')
const personId=p=>clean(p?.character_id||p?.id||p?.asset_id)
const quotes=/“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|‘[^’]*(?:’|$)|"[^"]*(?:"|$)|〈[^〉]*(?:〉|$)|(?<![a-z])'[^']*'(?![a-z])/giu
export function actionClauses(action){
  if(typeof action!=='string')return []
  // Mask before splitting so a comma inside dialogue cannot reveal a
  // spurious action. A masked span cannot join two pieces of a quote.
  return action.replace(quotes,'\u0000').split(/[。；;！!\n.]/u)
    .filter(s=>!/[？?]/u.test(s))
    .flatMap(s=>s.split(/[，,]/u)).map(s=>s.trim()).filter(s=>s && !s.includes('\u0000'))
}

function actorNames(row,cast){
  const names=[]
  const add=(id,name)=>{
    if(id && typeof name==='string' && name.trim())names.push({id,name:name.trim()})
  }
  for(const p of list(cast)){
    const id=personId(p)
    add(id,p?.name)
    for(const alias of list(p?.aliases))add(id,alias)
  }
  // Cast is authoritative. Older shot IR supplies names in subjects,
  // or uses named standing marks without a separate character registry.
  const registered=new Set(names.map(x=>x.id))
  for(const p of list(row?.subjects)){
    const id=personId(p)
    if(!registered.has(id) && !['object','prop','scene','background'].includes(p?.kind))add(id,p?.name)
  }
  const known=new Set(names.map(x=>x.id))
  for(const p of list(row?.spatial_lock?.positions)){
    const id=personId(p)
    if(!known.has(id))add(id,/^(.+?)(?:站位|椅旁|凳旁|起点|终点|坐位|离场点|出画点)$/u.exec(p?.world_mark)?.[1])
  }
  for(const p of list(row?.spatial_lock?.positions))add(personId(p),personId(p))
  return names.sort((a,b)=>b.name.length-a.name.length)
}

const jointSwap=/^(?:两人|二人|两位(?:客人|来客|客座|演员)?|双方)(?:同时|一起|互相|相互|起身|交换)?(?:换座|换位|交换座位|交换位置)$/u
const indirect=/镜头|镜位|运镜|机位|摄影机|摄像机|相机|视线|目光|眼神|焦点|视角|光束|影子|手指|指尖|手掌|[左右双]手|的手|^手|\b(?:camera|gaze|eyes?|hands?)\b/iu
const uncertain=/没|未|不|别|勿|莫|甭|并非|禁止|无意|无须|无需|请|让|命令|下令|吩咐|要求|催促?|叫|劝|看着|望着|看到|看见|目送|听说|听见|说|喊|问|告诉|回忆|以为|假装|想象|打算|准备|计划|试图|希望|如果|倘若|假如|可能|也许|似乎|仿佛|将|欲|拟|想|要|[：:]|\b(?:not|never|without|cannot|don't|doesn't|didn't|told|ask(?:s|ed)?|says?|said|would|could|might|will|if|plans?|wants?)\b/iu
const moves=/换位|换座|交换(?:座位|位置)|挪步|挪到|挪向|移步|移到|移向|离开|走(?!神|廊|道|向导)|退(?:后|到|回|出|开|向|了?[一二两三四五六七八九十几半\d]+步)|后退|上前|跨|奔|换到|坐到|行至|跑|踏|迈步|迈向|冲出|\b(?:move[sd]?|walk(?:s|ed)?|step(?:s|ped)?|swap(?:s|ped)?)\b/iu
const exits=/离场|退场|出门|走出|离开|跑出|冲出|离去|走远|\b(?:exits?|exited|leaves? the|left the)\b/iu
const localExit=/画框|取景范围|出画|镜外|画面|离开(?:了)?(?:座位|原位|站位|桌边|椅子|窗边|门口|门前|门边)|走出(?:了)?(?:两|几|一|三|\d+)步/u

// Test the context before the verb, so a surname or a destination
// ("莫言走到镜头前") is not mistaken for a command or a camera move.
function affirmative(rest,at){
  const before=(at<0?rest:rest.slice(0,at)).replace(/不紧不慢|不慌不忙|毫不犹豫|二话不说/gu,'')
  return !indirect.test(before) && !uncertain.test(before) &&
    !/(?:遣|赶|带|拿|取|送|领|抱|搬|推|拎|拽|拉|夺|抢)走|(?:把|将).{1,16}(?:挪到|移到|移向|换到)|(?:换座|换位|离开|离场|退场|出门|走出|走远|上前)(?:前(?:$|先)|的打算|的念头|的准备)|[吧吗么]$/u.test(rest)
}

// A complete cast must not accidentally bind 小雨 to 小雨姐. A name
// shared by two people cannot establish either one's action.
export function actorClauses(row,p,cast,{review=false,verb=moves,cue}={}){
  if(!review && typeof cue!=='string')return []
  const id=personId(p),names=actorNames(row,cast)
  const positions=list(row?.spatial_lock?.positions)
  const ids=new Set([...positions.map(personId),...list(row?.character_ids).map(c=>typeof c==='string'?clean(c):personId(c))].filter(Boolean))
  if(!id || ids.size && !ids.has(id))return []
  const identified=names.some(a=>a.id===id && a.name!==id)
  return actionClauses(row?.action).filter(clause=>{
    if(!review && !clause.includes(cue))return false
    // Anchor the test to the cited verb. A prior positive action in this
    // clause cannot legitimize a later denied action by another performer.
    const offset=review?-1:cue.search(verb)
    const at=offset<0?clause.search(verb):clause.indexOf(cue)+offset
    const line=clause.replace(/^(?:随后|接着|然后|此时|这时|紧接着|再|于是|紧随其后)\s*/u,'').replace(/^@/u,'')
    if(!review && ids.size===2 && positions.length===2 && jointSwap.test(line))return true
    if(!review && verb===moves && ids.size===2 && positions.length===2 && clause===cue &&
      new Set(positions.map(personId)).size===2 && clause.includes('搀扶着')){
      const people=list(cast).filter(a=>ids.has(personId(a)) && a?.name)
      if(people.length===2 && people.every(a=>names.every(b=>b.name!==a.name || b.id===personId(a)))){
        const visual_specs=people.map(a=>({kind:'character',name:a.name,id:personId(a)}))
        const pairs=assistedWalks([{action:clause,character_ids:[...ids],visual_specs}])
        if(pairs.length===1 && !uncertain.test(clause.slice(clause.indexOf('走')+1)))return true
      }
    }
    const first=names.find(a=>line.startsWith(a.name) && !(/[a-z0-9]$/iu.test(a.name) && /^[a-z0-9]/iu.test(line.slice(a.name.length))))
    if(first){
      if(first.id!==id || names.some(a=>a.name===first.name && a.id!==id))return false
      const rest=line.slice(first.name.length)
      if(/^(?:的|身旁|旁边|面前|身后|背后)/u.test(rest))return false
      const relative=at-(clause.length-rest.length)
      if(relative>=0 && names.some(a=>a.id!==id && rest.slice(0,relative).includes(a.name)))return false
      return review || affirmative(rest,relative)
    }
    if(review || !affirmative(line,at-(clause.length-line.length)))return false
    if(!identified && !list(cast).length)return true
    // A bare verb is meaningful only in a one-performer shot.
    return ids.size===1 && /^(?:他|她|自己)?(?:缓缓|慢慢|转身|起身|径直|快步|向前|向后|随后)*(?:走|跑|退|上前|离开|离场|出门|冲出|换座|换位|挪步|移步|迈步)/u.test(line)
  })
}

// Resolve the direction of a paired walk only when both named participants
// and the motion are explicit. This does not grant either a change of mark.
export function assistedWalks(shots){
  const result=[]
  for(const s of list(shots)){
    const cast=list(s?.visual_specs).filter(v=>v?.kind==='character' && v.name && list(s.character_ids).includes(v.id))
    if(cast.length!==2 || cast[0].id===cast[1].id || cast[0].name===cast[1].name)continue
    for(const clause of actionClauses(s.action)){
      for(const helper of cast){
        const walker=cast.find(a=>a!==helper)
        if(!walker)continue
        const start=helper.name+'搀扶着'+walker.name
        if(!clause.startsWith(start) || !/^走[上进出向到][^，。；]{1,28}$/u.test(clause.slice(start.length)))continue
        result.push({shot:s.shot_id,helper:[helper.id,helper.name],walker:[walker.id,walker.name],action:clause})
      }
    }
  }
  return result
}
// “搀扶着…走” requires support at the first step. Limit diagnostics to
// the named pair and an explicit denial of contact with the supporting arm.
export function lateSupport(shot,row,role){
  if(!row || row.shot_id!==shot?.shot_id || !['06','10','11'].includes(role))return false
  const pair=assistedWalks([shot])[0]
  if(!pair || role==='06' && ![pair.helper[0],pair.walker[0]].includes(row.character_id))return false
  const start=role==='06'?row.start_pose:role==='10'?row.prompt:row.action_sequence?.起势
  if(typeof start!=='string'||!/迈步|行进|走上|走进|走向|走出|走到|同行/u.test(start))return false
  return start.split(/[。；]/u).some(t=>!/禁止|避免|不得|另一只手|空手|未迈步|尚未行进/u.test(t) &&
    /(?:上臂|手臂|前臂|肘部|胳膊).{0,16}(?:尚未|还未|没有)接触|(?:尚未|还未|没有)接触.{0,10}(?:上臂|手臂|前臂|肘部|胳膊)|尚未搀扶|尚未形成支撑/u.test(t))
}
export function lookStarts(shots){
  return list(shots).flatMap((s,i)=>{
    const prev=shots[i-1]
    if(!prev?.scene_id || prev.scene_id!==s?.scene_id || !/低头看|看着|看向|注视/u.test(s.action) ||
       /低头|低下头|俯视|垂眼|看向|看着|注视|查看|阅读|视线|目光/u.test(prev.action) ||
       !/拿着|手持|握着|捧着/u.test(prev.action))return []
    const actor=list(s.visual_specs).filter(a=>a?.kind==='character' && a.name && s.action.split(/[；;，。]/u).some(line=>
      ['低头看','看着','看向','注视'].some(v=>line.trim().startsWith(a.name+v))) &&
      list(prev.character_ids).includes(a.id) && prev.action.includes(a.name))
    const prop=list(s.visual_specs).filter(a=>a?.kind==='prop' && a.name && s.action.includes(a.name) &&
      list(prev.prop_ids).includes(a.id) && prev.action.includes(a.name))
    return actor.length===1 && prop.length===1?[{before:prev.shot_id,at:s.shot_id,holder:actor[0].name,prop:prop[0].name,...(!s.action.includes('低头看')?{gazeOnly:true}:{})}]:[]
  })
}

export function lookBrief(shots){
  const starts=lookStarts(shots)
  return starts.length?'持物与低头分镜 '+JSON.stringify(starts)+'。before 只交代手持，视线未指定，不提前看物。at 才开始看物，gazeOnly 表示原文未要求低头。before 的 goal、人物 gaze_target 和收幅只保留持物状态，观众看见物件不等于持有人正在看物。at 的 positions 中持有人的 gaze_target 写明起幅后才看向物件，不写起幅已看或持续注视。edit_cue、match_in、transition_reason 都不能说前镜已看物或已低头。后镜收纳不增添视线方向或离场动作。':''
}

export function lookEdgeIssues(batch,shots){
  return lookStarts(batch).flatMap(({before,at,holder,prop,gazeOnly})=>{
    const shot=list(shots).find(s=>s?.shot_id===at)
    const lock=shot?.spatial_lock
    const keys=[['edit_cue',shot?.edit_cue],['spatial_lock.transition_reason',lock?.transition_reason],['spatial_lock.match_in',lock?.match_in]]
    const actor=batch.find(s=>s.shot_id===at)?.visual_specs?.find(a=>a.kind==='character' && a.name===holder)
    const early=list(lock?.positions).some(p=>actor?.id && personId(p)===actor.id && actionClauses(p.gaze_target).some(t=>
      t.includes(prop) && /(?:起幅|开镜|切入时|首帧)(?:时)?(?:已(?:经)?|仍(?:然)?|一直|继续)(?:在)?(?:低头)?(?:看|注视|盯|望|凝视|落在)/u.test(t) &&
      !/不|未|没|勿|禁止|避免/u.test(t)))
    const issues=early?[at+' '+holder+' 的 gaze_target 提前看物。起幅只承接手持，起幅后才看向'+prop+'。']:[]
    return issues.concat(keys.flatMap(([key,value])=>typeof value==='string' && /(?:承接|前镜|上镜|延续|沿用|接续|上一镜)[^，。；]{0,15}低头/u.test(value) &&
      !/(?:不|未|无|才|开始|随后|转为|转入|再|先|到|尚|避免|切至|本镜)[^，。；]{0,8}低头/u.test(value)?
      [at+' '+key+' 误将本镜低头归入前镜。'+before+' 仅手持，'+at+(gazeOnly?' 起幅后才看物，不补低头。':' 起幅后才低头看。')]:[]))
  })
}

// Cue only an evidenced interaction. A spoken intention is not a pose.
// A helper's supporting hand can also be the contact surface. It is
// never evidence of a transfer, release or an extra available hand.
export function supportBrief(batch,order){
  if(!Array.isArray(batch)||!Array.isArray(order))return ''
  const scope=new Set(batch.map(s=>s?.shot_id)),links=[]
  for(const [i,end] of order.entries()){
    const middle=order[i-1]
    if(!end?.scene_id || middle?.scene_id!==end.scene_id || !end.shot_id || !middle.shot_id ||
      ![end,middle].some(s=>scope.has(s.shot_id)) || !actionClauses(end.action).some(t=>/空着的手.{0,6}回握/u.test(t)) ||
      !actionClauses(middle.action).some(t=>/覆上.{1,12}手背/u.test(t)))continue
    for(let j=i-2;j>=Math.max(0,i-5);j--){
      const prior=order[j],span=order.slice(j,i+1)
      if(!prior?.shot_id || span.some(s=>s.scene_id!==end.scene_id || s.discontinuity_reason ||
         list(s.character_ids).length!==2 || !s.character_ids.every(id=>list(end.character_ids).includes(id)) ||
         /松开|放开|抽回|撤手|脱手|换手|放下|切至次日|未搀扶|不搀扶/u.test(s.action)))break
      if(!actionClauses(prior.action).some(t=>/搀扶/u.test(t)))continue
      links.push([prior.shot_id,middle.shot_id,end.shot_id])
      break
    }
  }
  const held=[]
  for(const [i,s] of order.entries()){
    if(!s?.shot_id || !scope.has(s.shot_id) || !s.scene_id || !/画外|掌声|鼓掌/u.test(s.action) || list(s.character_ids).length!==2)continue
    for(let j=i-1;j>=0;j--){
      const p=order[j]
      if(!p?.shot_id || p.scene_id!==s.scene_id || list(p.character_ids).length!==2 || !s.character_ids.every(id=>p.character_ids.includes(id)) ||
        /松开|放开|换手|抽回|停扶|不再|没有|拒绝|离开|退场|改扶|脱手/u.test(p.action+s.action))break
      if(/搀扶着/u.test(p.action)){held.push([p.shot_id,s.shot_id]);break}
      if(!/画外|掌声|鼓掌/u.test(p.action))break
    }
  }
  const continuation=held.length?'\n【同场接触核对】[搀扶镜,声响镜] '+JSON.stringify(held)+'。核实已审接触是否延续。未见换手或移动依据时，双方起姿、各拍及收姿沿用前镜同一支撑部位。上臂与前臂不是同一部位，不因声音改变接触；有冲突据实退回。':''
  return continuation+(links.length?'\n【连续接触复核】[搀扶,覆手,回握] '+JSON.stringify(links)+'。按人物分别清点两只手，先核实主宾，不能把托扶手与被覆的手背默认算成两只手。若原文与站位允许且没有松手，搀扶者可用同一手托扶，手背朝上承接覆手；另一手从身侧移向接触点回握。被扶者持物手保持，空手覆在托扶手背上。仅在有据时按此设计，跨镜保持接触部位、路径与手数；不可添加松手、换手或第三只手，明确指定不同手或无法接触仍须退回。':'')
}

export function handContactBrief(role,batch){
  if(!['04','06','10','11','12'].includes(role))return ''
  const cues=[]
  for(const shot of list(batch)){
    if(!shot?.shot_id)continue
    const parts=actionClauses(shot.action).filter(s=>/搀扶|回握|覆上.{0,16}手背|握住.{1,12}的手(?!机|表|套)/u.test(s) &&
      !/(?:没有|未曾|并未|不再|拒绝|不肯|禁止|无需|不能|尚未|并不|不愿|未|不)(?:[^，。]{0,5})(?:搀扶|回握|覆上|握住)/u.test(s))
    if(parts.length)cues.push([shot.shot_id,parts])
  }
  if(!cues.length)return ''
  const task={
    '04':'原动作逐字保留。用 spatial_lock.match_in、match_out 写清切入前后接触状态，镜内变化写在已有的导演说明中，不能把落幅提前。换场分清前场末态与新场起势。',
    '06':'双方的 start_pose、micro_timeline、end_pose 逐人对齐。仅在本镜新发生接触时，接触前交代彼此相邻手和可用手相对位置，同一时刻写明接触如何成立或保持。不能只写准备而下一拍已完成。搀扶接触按已锁资料交代搀扶者的手与被扶者相邻侧手臂的具体支撑处、移动中是否保持和停步后状态；仅说身旁或支撑位置不够。原文未锁细部时可在表演设计中提出相邻侧具体接触部位，不强指左右。',
    '10':'按04与06只画起幅时可见的手、持物和接触状态，不能把随后动作提前。正面词和 negative_prompt 必须同一时点；起幅未接触时只排除提前接触，不写失去接触、脱手等后续负面词；已经接触时才排除接触中断。只修当前 image_tasks 对应行的实际冲突字段。',
    '11':'action_sequence 的起势、物理过程和落点逐一对应04与06。上游足以还原而仅本岗漏述时本岗修复，不能因本稿简写退回导演。上游确有缺口时引用对应原句，表演缺口归06，调度冲突归04。',
    '12':'逐镜与实际正文对照，只按证据派给最早出现缺口的岗位。'
  }[role]
  return '\n【双人接触衔接】'+JSON.stringify(cues)+task+' 只核实原句涉及的动作。“搀扶着某人走”从起幅就有支撑，属于持续状态，迈步时接触已经成立，禁止先行进后接触。双方起姿、第一拍、图像起幅与视频起势需一致；原稿明确先伸手再搀扶时按原稿顺序。覆手说明目标手背与空手相对位置；回握先保持原接触，再交代另一只空手的起点和到达接触点的路径。按实际原文决定是否已接触。持物手不兼用，不虚构左右、交接、松手或额外动作；实际冲突仍须退回。'
}

export function freeHandBrief(shots){
  const ids=list(shots).filter(s=>s?.shot_id && /空着的手|空手|另一只手|回握|覆上.{1,12}手背/u.test(s.action)).map(s=>s.shot_id)
  return ids.length?'\n【手部核对】'+ids.join('、')+' 涉及空手或人物间接触。搀扶、覆手、回握只在 action、match_in/out 交代，不把手背、空手、他人或接触动作作持物登记。未指定左右时沿用原文“一只手、另一只手”，不要推断左右，未设单侧特征时 asymmetry 为 []。已有明确手别的持物必须保留，按同一物件写一条，absent 只填本项实物名称的单个非空字符串，禁止数组；不能给空手再建一条。':''
}

// positions has one mark per actor. For a new assisted walk, the
// following cut inherits the landing, not the pre-step pose.
const walkMarks='新场本镜起步时，match_in 按已有地标写明起步前两人相对站姿和接触，positions[].world_mark 分别登记两人的不同落点，与 match_out 及后镜衔接。共用一个入口作参照不表示两人坐标重合，不为起姿另造两个固定地标。原文指定起点仍须遵守。起姿不清、落点重叠、路径或取景冲突由04核实修正，只有剧本本身矛盾才退编剧。'

export function walkMarkReview(batch,shots){
  const rows=[]
  for(const {shot,helper,walker} of assistedWalks(batch)){
    const source=list(batch).filter(s=>s?.shot_id===shot)
    const draft=list(shots).filter(s=>s?.shot_id===shot)
    const lock=draft[0]?.spatial_lock
    if(!shot || source.length!==1 || draft.length!==1 || !source[0].scene_id ||
      source[0].scene_id!==draft[0].scene_id || lock?.cut_type!=='reestablish')continue
    const timeline=list(source[0].staging?.timeline),b=timeline[0]
    if(timeline.length!==1 || b?.kind!=='travel' || !(b.startSec>0 && b.startSec<b.endSec))continue
    const cast=[helper[0],walker[0]]
    const marks=list(lock.positions).filter(p=>cast.includes(p?.character_id))
      .map(p=>[p.character_id,p.world_mark,lock.layout?.points?.[p.world_mark]])
    rows.push({shot,travelStart:b.startSec,cast,marks})
  }
  return rows.length?'\n【新场同行】按镜核对预排起步秒数和当前落点登记 '+JSON.stringify(rows)+'。若前场已在行进，按原文核对跨切延续。':''
}

export function assistedWalkBrief(shots){
  const pairs=assistedWalks(shots)
  const moves=pairs.slice(0,10).map(({action,...p})=>({...p,move_evidence:action,full_action:list(shots).find(s=>s.shot_id===p.shot)?.action}))
  return pairs.length?'搀扶同行的原句和角色 '+JSON.stringify(moves)+'。新场 match_in 只写零帧。'+walkMarks+'若是本镜才开始迈步，按预排 travel 的时点区分起步前已建立的搀扶接触和起步后的方向；跨切持续行进则依原文保持。不要把机位运动当作人物起步。本镜 action 完整保留 full_action，包括同一行后续持物和在场信息。两人 positions 各自的 move_evidence 仅复制对应的移动分句，勿把后续持物、背景等分句拼进引文。该句逐字具名搀扶者 helper 和被扶行走者 walker，表达同时行走一次。两人可在各自的 move_evidence 逐字引用同一完整原句，须核实真实主宾与动作，不可用未具名的泛称。按各自 character_id 分别登记不同落点，后续未移动就沿用本镜点名和坐标，不得更名。positions 只列人物，穿戴物保留在道具引用中。':''
}

export function movementSupported(row,p,cast,special=false){
  const cue=p?.move_evidence
  if(typeof cue!=='string' || !cue.trim() || !special && !moves.test(cue))return false
  return actorClauses(row,p,cast,{cue}).length>0
}

export function exitSupported(row,p,cast){
  const cue=p?.exit_evidence
  if(typeof cue!=='string' || cue.length>100 || !exits.test(cue))return false
  return actorClauses(row,p,cast,{verb:exits,cue}).some(part=>!localExit.test(part))
}

// A posture cue and a following off-screen sound have different jobs.
// Recheck both video beats only when script and director explicitly agree.
export function audienceChecks(plan,directors,video){
  const result=new Map(),shots=list(plan)
  const unique=(rows,s)=>{
    const m=list(rows).filter(r=>r?.shot_id===s.shot_id && r.scene_id===s.scene_id)
    return m.length===1?m[0]:null
  }
  for(const [i,a] of shots.entries()){
    const b=shots[i+1],subject=/^(台下(?:约?[\d一二三四五六七八九十百千万两]+[名位]?)?(观众|听众))起立鼓掌[。]?$/u.exec(a?.action)
    if(!subject || !a?.shot_id || !b?.shot_id || a.shot_id===b.shot_id || !a.scene_id || a.scene_id!==b.scene_id ||
      a.dialogue || b.dialogue || !/^画外(?:观众|听众)的?掌声(?:传上舞台|传来|延续|持续)。?$/u.test(b.action) ||
      !b.action.includes(subject[2]) || b.discontinuity_reason)continue
    const x=unique(directors,a),y=unique(directors,b)
    if(!x || !y || x.action?.replace?.(/。$/u,'')!==a.action.replace(/。$/u,'') ||
      y.action?.replace?.(/。$/u,'')!==b.action.replace(/。$/u,'') ||
      !/画外.*(?:掌声|鼓掌声)/u.test(x.sfx) || !/画外.*(?:掌声|鼓掌声).*延续/u.test(y.sfx) ||
      /没有|禁止|不再|取消|假如|不要|不得|未响/u.test(x.sfx+y.sfx))continue
    const [beat]=list(a.staging?.timeline)
    if(!beat || a.staging.timeline.length!==1 || beat.cue!=='起立' || !(beat.startSec>=0 && beat.startSec<beat.endSec &&
      beat.endSec<=a.staging.windowSec) || !b.staging?.windowSec)continue
    for(const shot of [a,b]){
      const row=unique(video,shot),seq=row?.action_sequence,process=seq?.物理过程||seq?.process
      if(!row || row.locked || row.approved || row.human_decision || row.field_decisions || typeof process!=='string')continue
      const onset=shot===a
      const phrases=actionClauses(process).filter(t=>t.includes(subject[2]) && t.includes('画外') &&
        !/不要|不是|并非|没有|取消|不在画外|不得|禁止|未曾|不能|可能|假如/u.test(t))
      if(phrases.some(t=>onset?/起立.{0,10}鼓掌/u.test(t):/(?:继续|持续|延续|保持).{0,12}鼓掌/u.test(t)))continue
      const timing=onset?beat.startSec+'–'+beat.endSec+'秒是起立动作预排，按导演声音设计同步鼓掌。':
        '本镜承前镜起立后的状态，仅延续同一画外群体的鼓掌动作，不重复起立或重新起声。'
      result.set(shot.shot_id,'仅核实本镜 action_sequence.物理过程。前后镜导演原句 '+JSON.stringify([x.action,y.action])+
        '。'+timing+'同一短句明确画外执行主体、位置和身体动作。禁止仅写掌声或字幕，禁止让画内角色代演，不切观众席，不加挂图。保留台上人物原有动作和接触，确有矛盾须退回。')
    }
  }
  return result
}

// Both actor plans must explicitly start walking at the scheduled cue.
// A moving camera or existing physical support alone says nothing about steps.
export function earlyStride(shot,actors,row,role){
  const beats=list(shot?.staging?.timeline),b=beats[0],cast=list(shot?.character_ids)
  if(!shot?.shot_id || shot.shot_id!==row?.shot_id || !['10','11'].includes(role) ||
    row.locked || row.human_decision || row.approved || row.field_decisions ||
    beats.length!==1 || b?.kind!=='travel' || !(b.startSec>0 && b.startSec<b.endSec) ||
    cast.length!==2 || new Set(cast).size!==2 || !/搀扶着/u.test(shot.action))return
  for(const who of cast){
    const matches=list(actors).filter(r=>r?.shot_id===shot.shot_id && r.character_id===who)
    const first=matches[0]?.micro_timeline?.[0]
    if(matches.length!==1 || first?.time!==b.startSec+'秒' || !/起步|迈出第一步/u.test(first.action) ||
      /没有|不再|尚未|未能|已经|并非/u.test(first.action))return
  }
  const line=role==='10' && row.task_type==='I2V_KEYFRAME'?row.prompt:role==='11'?row.action_sequence?.起势:''
  if(!actionClauses(line).some(t=>/两人(?:正|已经|已在|正在).{0,12}(?:前进|行进|迈步)|并开始同行|两人开始迈步/u.test(t) &&
    !/秒|尚未|没有|不应|不得|不是|不能|禁止|准备|随后|之后|即将/u.test(t)))return
  return '按06双方首拍核实：第'+b.startSec+'秒才起步。'+(role==='10'?'起幅静帧只画迈步前的并肩站姿。':'起势保留迈步前的姿态，把起步时点与同行写进物理过程。')+'保留已经成立的搀扶、朝向和持物，不能提前迈步。'
}

// Reconcile the director's zero frame with two independently timed starts.
// A continuous walk from the prior shot is not a new departure.
export function departureConflict(shot,d,actors,video){
  const lock=d?.spatial_lock,entry=lock?.match_in,beat=shot?.staging?.timeline?.[0]
  if(!shot?.shot_id || d?.shot_id!==shot.shot_id || d.scene_id!==shot.scene_id || !shot.scene_id ||
    d.locked || d.approved || d.human_decision || d.field_decisions || lock?.locked || lock?.approved ||
    lock?.field_decisions || lock?.human_decision || lock?.cut_type!=='reestablish' ||
    typeof entry!=='string' || !/搀扶着/u.test(shot.action) || !/走向|走上|行进|前进|迈步/u.test(entry) ||
    /尚未|还未|未曾|之前|准备|没有|即将|随后|稍后|起步前|迈步前|不再|秒|禁止|不能|走向的/u.test(entry) ||
    !beat || beat.kind!=='travel' || !(beat.startSec>0 && beat.startSec<beat.endSec) ||
    shot.staging.timeline.length!==1 || list(shot.character_ids).length!==2)return
  const rows=list(video).filter(v=>v?.shot_id===shot.shot_id && v.scene_id===shot.scene_id)
  const seq=rows[0]?.action_sequence
  if(rows.length!==1 || new Set(shot.character_ids).size!==2)return
  const startsLater=/尚未迈步|还未迈步|尚未起步/u.test(seq?.起势) &&
    String(seq?.物理过程||'').includes(beat.startSec+'秒起')
  if(!startsLater && !earlyStride(shot,actors,rows[0],'11'))return
  for(const who of new Set(shot.character_ids)){
    const matches=list(actors).filter(r=>r?.shot_id===shot.shot_id && r.character_id===who)
    const first=matches[0]?.micro_timeline?.[0]
    if(matches.length!==1 || first?.time!==beat.startSec+'秒' || !/起步|迈出第一步/u.test(first.action) ||
      /没有|不再|尚未|未能|已经|并非/u.test(first.action))return
  }
  return '核对本镜 spatial_lock.match_in 起幅瞬间。06两人及预排均在第'+beat.startSec+'秒起步，11起势也需单独核对，原句 '+JSON.stringify(seq.起势)+
    '。当前起幅却写 '+JSON.stringify(entry)+'。仅修起幅，明确已搀扶、尚未迈步。保留原 action、两人落点、持物、机位和相邻切点，走向放在镜内动作而非零帧。原文证据若冲突仍须退回。'+walkMarks
}
