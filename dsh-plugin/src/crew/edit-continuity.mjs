import {actingTracks} from './acting-evidence.mjs'
import {keyLightEvidence} from './facing-light.mjs'

const list=v=>Array.isArray(v)?v:[]
const sid=s=>s?.shot_id||s?.id
const present=s=>typeof s==='string' && s.trim().length>0
const used=s=>s.edit_sec??s.staging?.windowSec??s.duration_sec

export function editBrief(batch,order){
  const index=new Map(order.map((s,i)=>[sid(s),i]))
  const rows=[]
  for(const s of batch){
    const i=index.get(sid(s))
    if(i===undefined || !s.staging)continue
    const prev=order[i-1],next=order[i+1]
    const beats=list(s.staging.timeline).map(t=>[t.startSec,t.endSec,t.kind,t.cue])
    const speech=s.staging.speech
    rows.push({shot:sid(s),source:s.source_shot_id,events:s.event_ids,part:s.source_camera_note?.part,
      prev:sid(prev),next:sid(next),generated:s.duration_sec,use:used(s),cut:s.edit_end_sec,
      beats,speech:speech?[speech.startSec,speech.endSec]:undefined})
  }
  return rows.length?'\n【剪辑依据】beats 为镜内起止秒、类型和原动作，cut 为全片切点。对照邻镜和原事件，分清铺垫、动作与反应。收势和对白放在 use 内，generated 余量不参与接戏。留白允许静止，缺少依据不补反应或多切。'+JSON.stringify(rows):''
}

// Walk the actual edit order, never the returned order of role batches.
// Keep references into the original evidence; a textual comparison is not
// an observation of an encoded frame.
export function continuityIndex(order,directors,acting,cameras,selected){
  const dir=new Map(list(directors).map(r=>[sid(r),r]))
  const cam=new Map(list(cameras).map(r=>[sid(r),r]))
  const byShot=new Map(),actors=new Map(),result=[]
  for(const row of list(acting)){
    if(!byShot.has(sid(row)))byShot.set(sid(row),[])
    byShot.get(sid(row)).push(row)
  }
  for(const shot of order){
    const id=sid(shot),d=dir.get(id),lock=d?.spatial_lock,scene=d?.scene_id||shot.scene_id
    const performances=byShot.get(id)||[],compare=[]
    const wanted=!selected||selected.has(id)
    for(const p of list(lock?.positions)){
      if(!scene || !p?.character_id || !['left','center','right'].includes(p.screen_side))continue
      const actor=p.character_id,key=JSON.stringify([scene,actor])
      const performance=performances.find(r=>r.character_id===actor)
      const state={id,mark:p.world_mark,side:p.screen_side,start:performance?.start_pose,end:performance?.end_pose}
      const past=actors.get(key)
      if(wanted && past)compare.push({actor,first:past.first,...(past.last.id!==past.first.id?{previous:past.last}:{}),current:state})
      actors.set(key,{first:past?.first||state,last:state})
    }
    if(!wanted)continue
    const tracks=actingTracks(performances),lights=keyLightEvidence(lock,cam.get(id))
    if(compare.length||tracks||lights.length)result.push({id,...(compare.length?{compare}:{}),tracks,...(lights.length?{lights}:{})})
  }
  return result
}

export function continuityBrief(batch,order,outputs){
  const rows=continuityIndex(order,outputs['04']?.data?.shots,outputs['06']?.data?.shot_performances,
    outputs['05']?.data?.shot_camera_specs,new Set(batch.map(sid)))
  return rows.length?'\n【同场文字核对】compare 对照同人首次、上次出镜和本镜，首次与上次相同只列一次。换机位区分屏幕侧别与真实站位，时间跳转或换装按原文。tracks 的 index 从0指向该人 micro_timeline，lights 为几何光向。均非实拍证据。'+JSON.stringify(rows):''
}

export function cutLedger(clips){
  const cuts=[],errors=[]
  for(let i=1;i<clips.length;i++){
    const a=clips[i-1],b=clips[i],da=a.shotIR?.director,db=b.shotIR?.director
    const left=da?.spatial_lock,right=db?.spatial_lock
    const type=right?.cut_type,out=left?.match_out,entry=right?.match_in,reason=right?.transition_reason
    const edge=a.id+' → '+b.id+' '
    const seconds=a.editSec??a.durationSec
    if(![a.startSec,a.endSec,b.startSec,seconds,a.durationSec].every(Number.isFinite) ||
       seconds<=0 || seconds>a.durationSec || Math.abs(a.endSec-b.startSec)>0.0005 ||
       Math.abs(a.startSec+seconds-a.endSec)>0.0005)errors.push(edge+'实际出点与下镜入点不符')
    if([type,out,entry,reason].some(v=>v!=null) || da?.scene_id && db?.scene_id){
      if(!present(out)||!present(entry))errors.push(edge+'缺少收幅或起幅依据')
      if(!['match','reframe','reestablish'].includes(type))errors.push(edge+'缺少有效剪辑类型')
      if(da?.scene_id && db?.scene_id && da.scene_id!==db.scene_id && type!=='reestablish')errors.push(edge+'换场须重建空间')
      if(type==='match' && out!==entry)errors.push(edge+'match 接点不一致')
      if(type!=='match' && !present(reason))errors.push(edge+'缺少转场依据')
    }
    cuts.push({from:a.id,to:b.id,outSec:a.endSec,inSec:b.startSec,usedSec:seconds,generatedSec:a.durationSec,
      type:type??null,out:out??null,entry:entry??null,reason:reason??null})
  }
  return {cuts,errors}
}
