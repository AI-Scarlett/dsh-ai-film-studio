// Simulate the structured evidence returned by the reviewer in unrelated
// routing, budget, translation and checkpoint tests.
export function reviewPass({prompt}){
  const {review_targets=[]}=JSON.parse(prompt)
  return {decision:'pass',patches:[],issues:[],checks:review_targets.map(([id,label,quote])=>[id,quote,
    id.startsWith('C')?'人物承压时回避视线，换人会改变选择的代价':id.startsWith('S')?'场内动作建立后续选择的前提':'听者以停顿回应，改变关系',...(/^C/.test(id)&&/^[AB] /.test(label)?['受阻后仍主动接近，冒着被拒绝的风险']:[])])}
}
