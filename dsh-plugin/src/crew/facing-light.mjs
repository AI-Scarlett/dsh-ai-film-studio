const point=p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite)
const list=v=>Array.isArray(v)?v:[]

// Screen backlight does not imply a light behind the actor. Require a
// physical source with a known mark and a statement relative to that actor.
export function facingLightError(shot,camera,cast,directors){
  const id=shot?.shot_id||shot?.id
  if(!id || camera?.shot_id!==id)return
  const matches=list(directors).filter(d=>d?.shot_id===id)
  if(matches.length!==1)return
  const director=matches[0],lock=director.spatial_lock,people=list(lock?.positions)
  if(people.length!==1 || lock.cuts?.length || director.scene_id!==shot.scene_id)return
  const actor=people[0],lamp=actor?.gaze_target
  if(!actor?.character_id || actor.screen_side==='offscreen' ||
     list(shot.character_ids).length!==1 || shot.character_ids[0]!==actor.character_id ||
     typeof lamp!=='string' || !/^[\p{Script=Han}]{1,15}灯$/u.test(lamp) ||
     ![lamp,'面向'+lamp,'朝向'+lamp,'正对'+lamp].includes(actor.facing))return
  const points=lock.layout?.points,target=points?.[lamp],origin=points?.[actor.world_mark]
  if(!point(origin) || !point(target) || origin.every((n,i)=>n===target[i]))return
  const names=list(cast).filter(c=>(c?.character_id||c?.id)===actor.character_id)
  if(names.length!==1 || typeof names[0].name!=='string' || !names[0].name.trim())return
  const name=names[0].name
  const key=camera.lighting?.key_light||camera.light_source
  if(typeof key!=='string' || /反射|反光板|反弹|镜面|倒影|反打|折射/u.test(key))return
  const action=[shot.action,director.action,lock.match_in,lock.match_out,camera.composition,key].join(' ')
  if(/转(?:过|向|身|头|脸|面)|回(?:过)?头|回身|侧身|扭头|转动|转到|移至|移到|绕到|背向|背对/u.test(action))return
  const source=key.trim().replace(/^(?:创作设定|摄影设定|布光提案)\s*[:：]\s*/u,'')
    .replace(/^(?:主光(?:源)?|实景光)(?:是|为|[:：])\s*/u,'')
  if(!source.startsWith(lamp))return
  const relative=source.slice(lamp.length).match(/^(?:的?(?:暖色|暖白色|冷色|柔和)?(?:实景光|光线|灯光|暖光|冷光|主光|光)?)?[，,]?(?:从|自|在|位于)([\p{L}\p{N}·]{1,18}?)的?(?:身后|背后|正后方)(?=[，,、；。\s]|上方|侧上方|照|打|投|斜|$)/u)?.[1]
  if(![name,'他','她','人物'].includes(relative))return
  return '05 lighting.key_light 与04站位冲突。'+name+'面朝并注视'+lamp+'，同一盏灯不能同时位于其身后。按已登记灯位修正光源相对人物的方向，并核对补光与阴影。区分相对相机的逆光效果，保留原有机位、视线和灯位。'
}
