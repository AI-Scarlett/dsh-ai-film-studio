import {performanceRange} from '../production/performance-time.mjs'

const list=value=>Array.isArray(value)?value:[]
const action=t=>String(t?.action||t?.motion||'')
// A scoped retake can leave an older, incompatible end pose just outside
// its first row. Reopen both ends for the actor, never rewrite the director.
export function prematureStops(plan,directors,performances){
  const stops=new Map()
  for(const [i,s] of list(plan).entries()){
    const prev=plan[i-1]
    if(!prev?.scene_id || !s?.shot_id || !prev.shot_id || prev.scene_id!==s.scene_id ||
       !/走上|走到|走向|行进/u.test(prev.action) || !/停住|停下脚步/u.test(s.action) ||
       /停住|停下|停稳|松手|离场/u.test(prev.action) || /未停|不停|没有停|并非/u.test(s.action) ||
       [s,prev].some(v=>v.locked||v.approved||v.source_shot_id||v.discontinuity_reason||v.dialogue))continue
    const one=row=>{const ds=list(directors).filter(d=>d?.shot_id===row.shot_id && d.scene_id===row.scene_id)
      return ds.length===1?ds[0]:null}
    const a=one(prev),b=one(s)
    const out=a?.spatial_lock?.match_out,start=b?.spatial_lock?.match_in
    if(!out || !start || !/抵达|同行|行进/u.test(out) || !/同行|行进|走向/u.test(start) ||
      /停稳|停步|停住|停下|站定/u.test(out+start))continue
    const early=list(performances).some(p=>p?.shot_id===prev.shot_id && /停稳|停住|站定/u.test(p.end_pose) &&
      !/不|未|没有|机位|摄影|镜头/u.test(p.end_pose) && !p.locked && !p.approved)
    if(!early)continue
    const note='04接点为 '+JSON.stringify([out,start])+'。旧06提前停稳。两镜一起核实：前镜人物收幅保持同行，抵达不等于停住；后镜按原文时点只停一次，不能另加反应代替。逐人同步修正起姿、微动作与收势。'
    stops.set(prev.shot_id,note);stops.set(s.shot_id,note)
  }
  return stops
}

const channels=[
  ['眼神',/视线|目光|眼神|眼睑|眼皮|眨眼|闭眼|睁眼|抬眼|垂眼|瞳孔|对视|凝视|看向|望向|盯住/u],
  ['表情',/眉|嘴角|唇角|笑|泪|脸颊|面颊|鼻翼|表情|眼眶|眼角|咬牙/u],
  ['口型',/口[型形]|唇形|双唇|嘴唇|启唇|抿唇|张嘴|闭嘴|闭口|张口|开口|吐字/u],
  ['身体',/肩|颈|手|指尖|拳|转身|俯身|前倾|后仰|脚|迈步|点头|摇头|低头|抬头|转头|呼吸|吸气|呼气/u]
]

// Index evidence already carried in acting_evidence. These are topics,
// not assertions that a movement happened or a line was spoken.
export function actingTracks(rows){
  const actors=[]
  for(const row of list(rows)){
    if(!row?.character_id)continue
    const cues=[]
    for(const [index,t] of list(row.micro_timeline).entries()){
      const range=performanceRange(t?.time)
      if(!range || range.end<=range.start)continue
      const tracks=channels.filter(([,pattern])=>pattern.test(action(t))).map(([name])=>name)
      if(tracks.length)cues.push({index,sec:[range.start/1000,range.end/1000],tracks})
    }
    if(cues.length)actors.push({character_id:row.character_id,cues})
  }
  return actors.length?actors:undefined
}

// Only use trim/playback metadata if explicitly set. edit_start_sec is
// the project offset, camera motion speed is unrelated to media speed.
function take(shot){
  const duration=shot.duration_sec,used=shot.edit_sec??shot.staging?.windowSec??duration
  const rate=shot.playback_rate??1,from=shot.source_in_sec??0
  if(![duration,used,rate,from].every(Number.isFinite) || from<0 || used<=0 || rate<=0 ||
    from+used*rate>duration+0.0005 || (used===duration && rate===1 && from===0))return
  return [shot.shot_id,duration,from,Math.round((from+used*rate)*1000)/1000,rate,used]
}

export function actingBrief(batch,history,cast){
  const shots=list(batch).filter(Boolean)
  const ids=new Set(shots.flatMap(s=>list(s.character_ids)).filter(Boolean))
  if(!ids.size)return ''
  const prior=new Map()
  for(const row of list(history)){
    if(row?.shot_id && ids.has(row.character_id))prior.set(row.character_id,row)
  }
  const poses=[]
  for(const [id,row] of prior){
    if(typeof row.end_pose==='string' && row.end_pose.trim())
      poses.push([id,list(cast).find(c=>c?.id===id)?.name||id,row.shot_id,row.end_pose])
  }
  const cuts=shots.map(take).filter(Boolean)
  return '\n【表演分轨】在现有 micro_timeline 的 action 中分别写有依据的视线、面部变化、口型和身体反应，允许同时发生。眼神与听者微笑不代表发声，画内口型只分给绑定发言者。按原文衔接同人上镜末态，换场、跳时或原文明示变化时重新定位，不凭空补情绪或强加动作。'+
    (poses.length?' 最近出镜末态（角色、姓名、镜号、原文）'+JSON.stringify(poses):'')+
    (cuts.length?' 取用表（镜号、原片总秒、素材入秒、素材出秒、倍速、取用秒）'+JSON.stringify(cuts)+'。只写镜内取用秒，从0开始，素材时刻＝素材入秒＋镜内秒×倍速。关键反应与末态在取用结束前完成，勿占弃用尾帧。':'')
}

export function actingIssues(shot,rows){
  const speaker=shot?.dialogue_character_id,ids=list(shot?.character_ids)
  if(!speaker || !ids.includes(speaker) || shot.dialogue_mode!=='on_screen' || list(shot.dialogue_ids).length!==1)return []
  const issues=[]
  for(const row of list(rows)){
    const id=row?.character_id
    if(!id || !ids.includes(id) || (row.shot_id && row.shot_id!==shot.shot_id))continue
    for(const [i,t] of list(row.micro_timeline).entries()){
      const text=action(t).trim()
      // Require an unqualified self-direction, excluding quotations,
      // other subjects, partial pauses, prohibitions and silent imitation.
      if(id===speaker && /^(?:本人)?(?:本镜全程|整镜(?:全程)?|全镜(?:全程)?)(?:保持)?(?:闭口不语|闭口不发声|双唇紧闭|嘴唇不动|不开口不发声)[。！]?$/u.test(text))
        issues.push(id+' micro_timeline['+i+'] 全镜闭口与本人画内对白冲突，请按绑定发声窗安排口型。')
      if(id!==speaker && /^(?:本人)?(?:口型|唇形)与本镜(?:画内)?(?:对白|台词)(?:保持)?同步[，、]?并?(?:同步)?(?:发声|说出本句)[。！]?$/u.test(text))
        issues.push(id+' micro_timeline['+i+'] 同步发声与本镜唯一画内发言人 '+speaker+' 冲突，请保留听者反应。')
    }
  }
  return issues
}
