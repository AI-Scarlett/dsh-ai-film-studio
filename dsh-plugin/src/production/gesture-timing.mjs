// A short head movement can overlap a sentence without lasting all the way
// to the last word. Only route explicit *end* claims, never a held end pose.
export function gestureConflicts(clips){
  const issues=[]
  for(const c of clips){
    const speech=c.staging?.speech,sequence=c.shotIR?.video?.action_sequence
    if(c.mode!=='on_screen' || !speech || !sequence || !c.speaker)continue
    const ending=sequence.落点||sequence.end||''
    const claims=[...ending.matchAll(/([^，。；、]{0,12}?)(?:说完(?:话)?|话音(?:刚)?落(?:下)?|说到最后一个字)(?:后|时|才|再|随即|便|才将|就|方|方才|，)?(?:才)?(?:收住|停止|停下|结束)(?:了)?(摇头|点头)/gu)]
    for(const [,who,gesture] of claims){
      if(who!==c.speaker)continue
      const moves=c.staging.timeline.filter(m=>m.kind==='gesture' && m.cue?.replace(/(.)\1/gu,'$1')===gesture)
      if(moves.length!==1 || !(moves[0].endSec+0.15<speech.endSec))continue
      const move=moves[0]
      const overlap=move.endSec>speech.startSec && move.startSec<speech.endSec
      const timing=overlap?'该动作与台词重叠。明确写出开口时仍在动作中，动作先收住，话还在继续；不得先做完再开口。':'按预排先后执行，不新增重叠。'
      issues.push({severity:'error',code:'staging_conflict',responsible_agent:'11',clipId:c.id,
        message:c.id+' '+who+'的'+gesture+'在 '+move.startSec+'–'+move.endSec+' 秒内完成，台词在 '+speech.startSec+'–'+speech.endSec+' 秒。'+timing+'请把动作收束写在物理过程，落点只写动作已经结束后的持续状态，不能拖到说完才结束。保留台词和听者的反应时点。'})
    }
  }
  return issues
}

// List the exact performance intervals beside the source cue. A colloquial
// 眨眼说 by itself does not specify a pause or a hard ordering.
export function speechRelation(turn,performers){
  if(!turn || turn.mode!=='on_screen' || !turn.direction)return
  const actor=performers.find(a=>a.character_id===turn.characterId)
  if(!actor || !Array.isArray(actor.micro_timeline))return
  const match=turn.direction.match(/(?:眨(?:了?眨|一下)?眼(?:睛)?|点(?:了?点)?头|摇(?:了?摇)?头|皱(?:起)?眉|微笑|笑)(?:着)?(?:说|问|答|道)$/u)
  if(!match || /(?:先|再|等到|停顿|片刻|之后|然后|才|接着|随后|说完|听完)/u.test(turn.direction))return
  return {speaker:turn.speaker,source:turn.direction,phrase:match[0],timeline:actor.micro_timeline,
    instruction:'该短语未单独规定停顿长度。核查全句、全篇、表演和发言时窗。相容的微表情可以与说话重叠，确有先后要求、漏动作、时点矛盾或物理冲突仍须退回。'}
}
