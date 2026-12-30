// Check only adjacent shots in the same scene. A speech attribution
// can describe the line that follows rather than a second utterance.
export function speechLeadGuide(shots){
  if(!Array.isArray(shots))return ''
  const pairs=[]
  for(let i=1;i<shots.length;i++){
    const a=shots[i-1],b=shots[i],who=b?.dialogue_speaker
    if(!a?.scene_id || a.scene_id!==b?.scene_id || !who || typeof who!=='string' ||
       a.dialogue_mode!=='none' || a.dialogue_ids?.length || a.dialogue || a.staging?.speech ||
       b.dialogue_mode!=='on_screen' || !b.dialogue_ids?.length || !b.dialogue ||
       !b.dialogue_character_id || ![a,b].every(s=>Array.isArray(s.character_ids) && s.character_ids.includes(b.dialogue_character_id)))continue
    const [from,to]=[a,b].map(s=>/^CLIP_(\d{1,6})$/u.exec(s.shot_id)?.[1])
    if(!from || !to || Number(to)!==Number(from)+1 ||
       typeof a.action!=='string' || !a.action.startsWith(who))continue
    const rest=a.action.slice(who.length).trim()
    if(!/^(?:向|对|朝)[\p{Script=Han}]{1,8}(?:陈说(?:看法|意见)?|陈述(?:看法|意见)?|开口道|说道|问道|说|道|发问|解释)[。.]?$/u.test(rest) ||
        /已经|说完|说罢|转述|回忆|听见|此前|没有|拒绝|不肯/u.test(rest))continue
    pairs.push(a.shot_id+' → '+b.shot_id)
  }
  return pairs.length?'发声起点联查（'+pairs.join('、')+'）。逐对核实前镜无对白的引语动作是否只为后镜本人画内原话作准备。前镜不得提前发声或重复原话。一次核对两镜 action、goal、info_change、sound_design、trigger、match_in、match_out 以及 spatial_lock 内同名接点；所有冲突一并修复，区分顶层与嵌套字段。保护原有台词、发言人、时码和锁定动作。若为不同发言或上游要求冲突，保留争议并退回，不推定同一句。':''
}
