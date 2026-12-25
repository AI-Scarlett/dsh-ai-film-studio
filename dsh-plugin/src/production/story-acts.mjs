// A readable appendix may store the same five acts in order. Only map a
// complete array. Never manufacture missing events, biographies or assets.
export const ACT_KEYS = ['act_1_setup','act_2_escalation','act_3_twist','act_4_climax','act_5_resolution']
export function namedActs(input) {
  if(!Array.isArray(input?.acts) || input.acts.length!==ACT_KEYS.length || ACT_KEYS.some(k=>Object.hasOwn(input,k)))return input
  return Object.fromEntries(ACT_KEYS.map((k,i)=>[k,input.acts[i]?.body??input.acts[i]?.text??'']))
}
