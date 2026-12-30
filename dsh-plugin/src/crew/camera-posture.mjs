const list=v=>Array.isArray(v)?v:[]
const mixed=/(?:坐[、与和/]?站|站[、与和/]?坐)(?:双人|两人)?(?:交流|对话|交谈|互动)|一人?坐(?:着|姿)?[、，]?一人?站|一人?站(?:着|立|姿)?[、，]?一人?坐/u
const standing=/站立|站姿|站着|站在|\bstanding\b/iu
const uncertain=/坐|座|蹲|跪|躺|卧|起身|起立|站起|站了起来|俯身|弯腰|画外|不站|未站|非站|待定|待确认|\b(?:seated|sitting|offscreen|crouching|kneeling)\b/iu

// A height in metres (even a seated eye level) cannot prove actor posture.
// Check only an explicit claim of mixed posture against this director shot.
export function cameraPostureError(camera,director){
  const height=camera?.camera_height
  if(typeof height!=='string' || !mixed.test(height) || /不|非|勿|避免|假设|模拟|参考|兼容|可选/u.test(height) ||
     !camera.shot_id || camera.shot_id!==director?.shot_id)return ''
  const lock=director.spatial_lock,people=list(lock?.positions)
  if(people.length!==2 || people.some(p=>!p?.character_id || !['left','right','center'].includes(p.screen_side) ||
    p.visible===false || p.offscreen===true) || people[0].character_id===people[1].character_id)return ''
  const poses=people.map(p=>[p.posture,p.pose,p.stance,p.facing].join(' '))
  const marks=people.map(p=>p.world_mark)
  const actions=[director.action,director.blocking_summary,director.reaction,lock.match_in,lock.match_out,
    ...[director.start_state,director.end_state].flatMap(s=>typeof s==='string'?[s]:[s?.position_and_orientation,s?.action_endpoint])].join(' ')
  if(uncertain.test([actions,...marks,...poses].join(' ')))return ''
  const explicit=poses.every(s=>standing.test(s)) || /(?:二人|两人|双方)(?:都|均|仍|一直|保持|并排|相对)*(?:站立|站姿|站着|站在)/u.test(actions)
  if(!explicit){
    // Generic blocking labels are insufficient without distinct registered
    // ground points and no competing seat or height transition in the setup.
    const layout=lock.layout,points=marks.map(k=>layout?.points?.[k])
    if(marks.some(k=>typeof k!=='string' || !/^.+站位$/u.test(k)) ||
       points.some(p=>!Array.isArray(p) || p.length!==2 || !p.every(Number.isFinite)) ||
       points[0].every((n,i)=>n===points[1][i]) ||
       list(layout?.furniture).some(f=>/椅|凳|座|沙发|床/u.test(f?.name)))return ''
  }
  const basis=explicit?'04 标明两人站立':'04 登记了两个独立站位（'+marks.join('、')+'），未见坐姿依据'
  return basis+'，camera_height 却写成一坐一站。仅修正 camera_height 中的姿态措辞，保留原机高数值和视线关系，不改变人物动作、位置或机位。'
}
