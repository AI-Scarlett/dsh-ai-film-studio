const printable=v=>typeof v==='string' && v.length<=300 && !/[\r\n`]/u.test(v)
const side={left:'左',right:'右',center:'中央',offscreen:'画外',single:'单',inside:'内',outside:'外',inward:'向内',outward:'向外',hold:'保持',push:'推',pull:'拉',closed:'闭合',ajar:'留缝',open:'敞开'}
export function safeLock(lock){
  return !!lock && typeof lock==='object' && !Array.isArray(lock) && JSON.stringify(lock).length<=7000 && Array.isArray(lock.positions) && lock.positions.every(p=>p && typeof p==='object' && printable(p.character_id)) && Array.isArray(lock.reference_ids) && lock.reference_ids.every(printable) && [lock.axis_id,lock.camera_anchor,lock.camera_facing,lock.match_in,lock.match_out].every(printable)
}
export function describeLock(lock,resolve=id=>id){
  if(!safeLock(lock))return ''
  const door=lock.door
  return [`机位${lock.camera_anchor}，朝${lock.camera_facing}`,...lock.positions.map(p=>`${resolve(p.character_id)}在${p.screen_side==='offscreen'?'画外':'画'+side[p.screen_side]}，身体朝${resolve(p.facing)}，视线落向${resolve(p.gaze_target)}`),door && `以门外朝内为准，摄影机在门${side[door.view_side]}，${side[door.active_leaf]}扇、${side[door.hinge_side]}铰链、${side[door.swing]}开；${resolve(door.actor_id)}在门${side[door.actor_side]}${side[door.motion]}，门${door.from===door.to?'保持'+side[door.from]:side[door.from]+'至'+side[door.to]}`,`起幅${lock.match_in}，收幅${lock.match_out}`].filter(Boolean).join('；')
}
