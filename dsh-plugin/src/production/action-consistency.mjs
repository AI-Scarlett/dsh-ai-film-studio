// Shared by the compiler and the readback of the *copied* visual text.
// A door handle is movable, a fitted door is not a hand prop.
export const emptyHolder=s=>/^(?:无(?:人|人持有|持有人|持有者|道具)?|空|空手|未持有|无人持握|none|null|n\/a|[-—]+)$/iu.test(s.trim())
const door=s=>/(?:木门|铁门|房门|大门|玻璃门|门扇|防盗门|院门|舱门|推拉门)$|^门$/u.test(s) && !/模型|玩具|微缩|拆下|拆卸|搬运/u.test(s)
export function holdingError(label,actors){
  if(door(label))return 'held_props 固定门扇“'+label+'”请写推拉动作和开合状态'
  if(actors.has(label) || /^(?:CHAR|BG)_/u.test(label) || /^(?:(?:左|右|双)?手(?:腕|臂|掌)?|肩(?:膀|头)?|胳膊)$/u.test(label) ||
    /(?:的|[左右])(?:手|肩膀|手腕|胳膊)$/u.test(label))
    return 'held_props “'+label+'”请改为人物接触动作，注明牵手、搀扶或拥抱'
}

export function checkActionText(visual,fail,warn){
  const actors=new Set()
  for(const m of visual.matchAll(/@CHAR_\d+_([\p{L}\d]+)|([\p{Script=Han}]{2,8})（[^（）\n]{1,24}站位）|仅([\p{Script=Han}]{2,8})入镜/gu))
    actors.add(m[1]||m[2]||m[3])
  if(/按分镜完成核心动作|完成本镜核心动作/u.test(visual))fail('actions.verb 仍是核心动作占位词，请写明动作与落点')
  if(/由(?:无|无人|空|none|null)持有/iu.test(visual))fail('holder 无人持有应留空，移除虚构持有人')
  if(/机位[^，。；\n]{0,50}朝朝/u.test(visual))warn('camera_facing 重复写了朝向前缀')
  if(/门内向外(?:轻|缓缓)?推/u.test(visual) && /(?:门扇)?沿门轴向内(?:旋转|移动|打开)/u.test(visual) ||
     /门外向内(?:轻|缓缓)?推/u.test(visual) && /(?:门扇)?沿门轴向外(?:旋转|移动|打开)/u.test(visual))
    warn('actions.direction 门扇推力方向与开合方向相反，核对门轴和动作先后')
  const focus=visual.match(/对焦[：:]([^；，。\n]{1,12})的眼睛/u)?.[1]
  const included=visual.match(/入画[：:]([^；。\n]{1,36})/u)?.[1]
  if(focus && included && !included.includes(focus) && visual.includes('仅'+focus+'入镜') && /景别[：:]特写/u.test(visual))
    warn('framing_must_include 要求拍摄“'+included+'”，focus_target 和单人入镜却指向'+focus+'，核实揭示时机')
  for(const [,name] of visual.matchAll(/@SC(?:ENE)?_\d+_([\p{L}\d]+)/gu))
    if(['胸口','肩膀','额头','手腕'].some(part=>visual.includes(part+name)))warn('actions.target_id 肢体动作后拼接了场景名“'+name+'”')
  const description=visual.split(/镜头焦距[：:]/u)[0]
  for(const [,owner,prop] of visual.matchAll(/(?:^|[，。；\s])(?:([\p{Script=Han}]{1,10}?)，?)?手持([^，。；、\n]{1,24})(?=[，。；、\n]|$)/gu)){
    if(owner && !actors.has(owner) && /不|禁止|避免|无需|没有|未|切勿|不得/u.test(owner))continue
    const problem=holdingError(prop,actors)
    if(problem){fail(problem);continue}
    if(!owner || !actors.has(owner))continue
    const noun=prop.replace(/^[旧新小大]/u,'')
    if(noun.length>=2 && ['倒在一旁','落在地上','放在地上'].some(action=>description.includes(noun+action)))
      warn('holder '+owner+'手持'+prop+'与落地描述并存，请标出拿放时刻')
    for(const actor of actors)if(actor!==owner && ['举起','握住','拿起'].some(verb=>description.includes(actor+verb+prop)))
      warn('holder '+prop+'的动作主体为'+actor+'，持有人却为'+owner+'，请核对交接')
  }
}
