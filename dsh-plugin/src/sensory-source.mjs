// Compare only bounded, unquoted sensory clauses. A preceding report or
// a later unrelated duration is not evidence of a change in perception.
const scent=/香气|香味|异香|奇香|异味|臭气|臭味|气味/u
const hearsay=/(?:听说|听闻|听人说|据说|据传|有人告诉|听别人说)[^，,。；;！？\n]{0,18}(?:香气|香味|异香|奇香|异味|臭气|臭味|气味)/u
const expanded=/(?:香气|香味|异香|奇香|异味|臭气|臭味|气味|香料)[^。；;！？\n]{0,28}(?:数个?月|几个?月|多个月)(?:都|仍|还|也)?(?:不|未|才)(?:散|消|歇|退)/u
export function sensoryContext(source,narrate){
  if(typeof source!=='string'|| !source.includes('闻') || !scent.test(source))return
  const original=narrate(source)
  if(!/(?:^|[，,。；;\n])(?:忽|又|便|遂|忽然)?闻(?:到|得)?(?:\p{Script=Han}{1,6}有)?(?:异香|奇香|香气|香味|臭气|异味|臭味)(?:之气)?(?=[，,。；;！？\n]|$)/u.test(original) ||
    /据说|据传|听说|传言|闻人言|有人说|相传/u.test(original))return
  const duration=/历月不(?:歇|散|消|退)/u.test(original) && !expanded.test(original)
  return {duration,guide:'原文中闻的对象是气味，区分感知与转述，不新增消息来源。'+(duration?'保留历月的原词，不推断月数。':'')+'若是后续判断的依据，events 同步摘录触发线索与结果。'}
}
export function sensorySourceIssues(source,draft,narrate){
  const context=sensoryContext(source,narrate)
  if(!context)return []
  const {duration}=context
  const issues=[]
  function check(value,path){
    const text=narrate(value)
    if(hearsay.test(text))
      issues.push(path+' 将气味线索写成传闻。核对原文“闻”的对象，区分亲闻气味与听人传话。保留有据的感知方式或原句，不新增消息来源。同步核对事件和小传引文。')
    if(duration && expanded.test(text))
      issues.push(path+' 原文只说气味“历月”，没有给出数月的明确时长。保留原词和持续状态，不扩大或另定月数。同步核对事件和小传引文。')
  }
  check(draft.body,'body')
  if(Array.isArray(draft.character_bios))draft.character_bios.forEach((bio,i)=>{
    for(const key of ['background','portrait','inner','relationships','choice','behavior'])
      check(bio?.[key],'character_bios['+i+'].'+key)
  })
  return issues
}
