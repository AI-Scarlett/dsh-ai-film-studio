import {isDeepStrictEqual} from 'node:util'
import {projectPoint,screenMap} from '../production/scene-space.mjs'

const list=x=>Array.isArray(x)?x:[]
const moves=/进场|入场|进入|进门|离开|离场|退出|出门|退场|出画|移步|换位|挪动|起身|走|跑|迈|靠近|闪回|转场|换场|时间跳|赶到|来到/u
const identity=(cast,id)=>{
  const rows=list(cast).filter(a=>(a?.character_id||a?.id)===id)
  const name=rows[0]?.name
  if(rows.length===1 && typeof name==='string' && name.length>=2 && cast.filter(a=>a?.name===name).length===1)return name
}

// Require a common physical predicate in the original setting. Two names
// in a cast list or in a later reading do not establish initial occupancy.
function together(setting,a,b){
  return setting.split(/[。；！？;\n]/u).some(line=>{
    if(/不在|尚未|没|还未|将要|将会|准备|曾经|想象|回忆|照片|画像|画外|声音|旁白|电话|独自|只有|仅有|尚无|没有|并未|并非|不曾|未到|未在|未站|未坐|不站|不坐|若|假如|可能|“|「/u.test(line))return false
    let i=line.indexOf(a),j=line.indexOf(b)
    if(i<0 || j<0 || a.includes(b) || b.includes(a))return false
    if(i>j){const t=i;i=j;j=t}
    return /和|与|及|、/u.test(line.slice(i,j)) &&
      /(?:[，,]|两人|二人|一同|共同|一起|都|均)(?:两人|二人|一同|共同|一起|都|均)?(?:站在|坐在|站于|坐于)\S/u.test(line.slice(j))
  })
}

// Suggest only a narrower angle preserving all visible registered subjects,
// furniture and slots. Keep both the scene layout and the draft immutable.
function suggestion(lock,xy){
  const kept=screenMap(lock).filter(p=>p.side!=='offscreen' && p.kind!=='background')
  if(!kept.length)return ''
  for(let hfov=Math.floor(lock.view.hfov)-1;hfov>=15;hfov--){
    const view={...lock.view,hfov}
    if(Math.abs(projectPoint(xy,view).u)<1.15)continue
    if(kept.every(p=>{
      const point=projectPoint(lock.layout.points[p.key],view)
      return point && point.side===p.side && Math.abs(point.u)<.9
    }))return '可试将首镜 spatial_lock.view.hfov 改为 '+hfov+'°，现有入画点仍在原侧。'
  }
  return ''
}

// A later first appearance alone never requires a reverse continuity check.
// Restrict this to the first two consecutive source lines, with a shared
// named sightline and a fixed, explicitly occupied mark in the same room.
export function openingProjection([first,next],original,cast){
  if(first?.shot_id!=='CLIP_001' || next?.shot_id!=='CLIP_002')return
  const a=original.get(first.shot_id),b=original.get(next.shot_id)
  const left=first.spatial_lock,right=next.spatial_lock
  const x=a?.reading_evidence,y=b?.reading_evidence
  if(!x?.scene || x.scene!==y?.scene || !Number.isInteger(x.line) || y.line!==x.line+1 ||
    !a.scene_id || [first,next,b].some(r=>r.scene_id!==a.scene_id) ||
    !a.tone_style || typeof a.tone_style!=='string' || a.tone_style!==b.tone_style ||
    list(a.character_ids).length!==1 || list(b.character_ids).length!==2 ||
    list(left?.positions).length!==1 || list(right?.positions).length!==2 ||
    list(left.cuts).length || list(right.cuts).length || right.cut_type!=='reframe' ||
    !left.layout?.points || !isDeepStrictEqual(left.layout.points,right.layout?.points) ||
    [a,b,first,next].some(s=>s.discontinuity_reason || moves.test([s.action,s.script_anchor].join('。'))) ||
    [...left.positions,...right.positions].some(p=>!p || p.exit_evidence || p.move_evidence))return
  const anchor=a.character_ids[0],id=b.character_ids.find(k=>k!==anchor)
  const present=left.positions[0],other=right.positions.find(p=>p.character_id===id)
  const name=identity(cast,id),lead=identity(cast,anchor)
  if(!name || !lead || !other || present.character_id!==anchor ||
    !right.positions.some(p=>p.character_id===anchor && p.world_mark===present.world_mark) ||
    !list(x.visible).includes(lead) || list(x.visible).includes(name) ||
    ![lead,name].every(n=>list(y.visible).includes(n)) ||
    [a,b].some(s=>s.dialogue_mode==='voice_over' && s.dialogue_character_id===id ||
      [...list(s.reading_evidence.voiceOnly),...list(s.reading_evidence.depicted)].some(v=>v===name||v===id)) ||
    !together(a.tone_style,lead,name))return
  const mark=other.world_mark
  if(![name+'站位',name+'座位'].includes(mark) || ![present.facing,present.gaze_target].some(v=>String(v).includes(mark)) ||
    !Object.hasOwn(left.layout.points,mark) || left.view?.hidden?.[mark] || right.view?.hidden?.[mark])return
  const xy=left.layout.points[mark],p=projectPoint(xy,left.view),later=projectPoint(xy,right.view)
  if(!p || p.side==='offscreen' || !later || later.side==='offscreen')return
  return first.shot_id+' 原稿明确'+lead+'与'+name+'同场，下一镜 '+id+' 在'+mark+JSON.stringify(xy)+
    '，未见走位。首镜未列此人，但该点投影 u='+p.u.toFixed(3)+' 在取景内。保留首镜出画安排和原站位，调整本镜 view 并在 camera 说明人物在场但出画。'+
    suggestion(left,xy)+'核对实际构图和相邻接点，不得虚构遮挡、补挂或移人。'
}
