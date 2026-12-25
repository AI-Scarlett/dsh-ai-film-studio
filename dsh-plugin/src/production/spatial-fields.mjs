import {mappedLock,spaceText} from './scene-space.mjs'
const printable=v=>typeof v==='string' && v.length<=300 && !/[\r\n`]/u.test(v)
const side={left:'左',right:'右',center:'中央',offscreen:'画外',single:'单',inside:'内',outside:'外',inward:'向内',outward:'向外',hold:'保持',push:'推',pull:'拉',closed:'闭合',ajar:'留缝',open:'敞开'}
export function safeLock(lock){
  return !!lock && typeof lock==='object' && !Array.isArray(lock) && JSON.stringify(lock).length<=7000 && Array.isArray(lock.positions) && lock.positions.every(p=>p && typeof p==='object' && printable(p.character_id)) && Array.isArray(lock.reference_ids) && lock.reference_ids.every(printable) && [lock.axis_id,lock.camera_anchor,lock.camera_facing,lock.match_in,lock.match_out].every(printable)
}
// A lateral walk has an origin and a destination. A bare static position
// contradicts the opening frame when the position describes the landing.
function crossing(who,facing,position,lock){
  if(!['左','右'].includes(position) || typeof facing!=='string')return
  const match=facing.match(/(?:从|由|自)(?:画面?)?([左右])(?:边|侧)?(?:往|向|朝|移至|走向|走到)(?:画面?)?([左右])(?:边|侧)?/u)
  if(!match || match[1]===match[2] || !/行进|走|迈|移动|横穿|跑|奔|跨|移至/u.test(facing) ||
    /视线|目光|眼神|镜头|摄影机/u.test(facing.slice(0,match.index)))return
  const [,start,end]=match
  const visible=lock.positions.filter(p=>p.screen_side!=='offscreen')
  const supports=(line,direction)=>line.split(/[，,。；;]/u).some(part=>
    (visible.length===1 || part.includes(who)) && new RegExp('画(?:面)?(?:中部偏|偏)?'+direction,'u').test(part))
  if(!supports(lock.match_in,start) || !supports(lock.match_out,end))return
  return [who+'起幅在画'+start,facing,'收幅在画'+end].join('，')
}
export function describeLock(lock,resolve=id=>id,{positionsOnly=false,omitCamera=false}={}){
  if(!safeLock(lock))return ''
  lock=mappedLock(lock)
  const door=lock.door
  const positions=lock.positions.map(p=>{
    const who=resolve(p.character_id)
    if(p.screen_side==='offscreen' && lock.layout)return ''
    if(p.screen_side==='offscreen')return `${who}在画外`
    const facing=resolve(p.facing),gaze=resolve(p.gaze_target)
    const path=crossing(who,facing,side[p.screen_side],lock)
    // Add predicates to bare directions only. The lock may already
    // contain a complete sentence, several poses, or an ordered gaze.
    const pose=/^(?:朝|面|背|站|坐|蹲|跪|俯|侧|蜷|仰|身体|向|由|沿|从|顺|留在|略朝|斜朝|头脸|双脚|[左右双]手|与|和|对着|转向|正对|偏向|斜向|起幅|收幅|先朝|保持|顺着|(?:正?脸部?|头部?|上身|躯干)(?:朝|面向|转向))|[，；,;](?:身体|上身|面|朝|转向)/u
    const looking=/^(?:闭|看|注|视|望|盯|凝|目光|眼神|从|由|朝|向|随|转向|移向|落在|落向|起幅|收幅|先(?:看|望|盯|落|注|扫|朝|向|抬|低)|始终)/u
    return [lock.layout?who:path || who+'在画'+side[p.screen_side],!path && facing && (pose.test(facing)?facing:'身体朝'+facing),
      gaze && !/^(?:未交代|未知|未说明|未指定|不适用|未提供|未注明)[。.]?$/u.test(gaze.trim()) && (looking.test(gaze)?gaze:'视线落向'+gaze)].filter(Boolean).join('，')
  })
  const space=spaceText(lock,resolve,{includeMap:!lock.cuts?.length})
  return [space,!positionsOnly && !omitCamera && `机位${lock.camera_anchor}，朝${lock.camera_facing}`,...positions,door && `以门外朝内为准，摄影机在门${side[door.view_side]}，${side[door.active_leaf]}扇、${side[door.hinge_side]}铰链、${side[door.swing]}开；${resolve(door.actor_id)}在门${side[door.actor_side]}${side[door.motion]}，门${door.from===door.to?'保持'+side[door.from]:side[door.from]+'至'+side[door.to]}`,!positionsOnly && `起幅${lock.match_in}，收幅${lock.match_out}`].filter(Boolean).join('；')
}
