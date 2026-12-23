import {readFileSync} from 'node:fs'
import {contentHash} from '../production-spec.mjs'

// This is packaged, reviewed material. Project text can select a method,
// never supply a method, a source URL, a rule or a gate decision.
const book=JSON.parse(readFileSync(new URL('./casebook.json',import.meta.url),'utf8'))
export const edition=contentHash(book)
const methods=book.methods.map(({repo,path,...card})=>{
  const source=book.sources[repo]
  const url='https://github.com/'+source.repo+'/blob/'+source.revision+'/'+path.split('/').map(encodeURIComponent).join('/')
  return {...card,source:{...source,path,url}}
})
const byId=new Map(methods.map(m=>[m.id,m]))
// A later correction retires a card from planning, but old traces remain
// readable against their own edition. Operations never enter a writing prompt.
const retired=new Set(methods.flatMap(m=>m.supersedes||[]))
export const diagnostics=methods.filter(m=>m.kind==='engineering'&&!retired.has(m.id))
const creative=methods.filter(m=>m.kind!=='engineering'&&!retired.has(m.id))
const terms=[
  [/推拒|试图|未接|没接|交付|交接|塞给|拒收|收款|转手|重复结算|preserve|prop_handoff/u,'意图结果 物件归属'],
  [/闪回|回忆|插叙|补叙|回放|切回/u,'闪回触发 时序'],
  [/钩子|开头|开场|悬念/u,'开场钩子'],
  [/改编|忠实|跑偏|改写|原作/u,'故事保真'],
  [/回扣|回收|伏笔|呼应/u,'道具回收 结尾回收'],
  [/揭示|剧透|提前曝光/u,'揭示顺序 信息揭示'],
  [/漏句|抢话|连续发言|连续引号|同一人|dialogue_(?:missing|order|duplicate|changed)/u,'对白轮次'],
  [/声源|旁白|画外|voice_mode|speaker_changed/u,'声源 画外音'],
  [/speech_window|speech_budget|speech_gap|dialogue_too_long|发声窗|语速|读不完|吞字|对白超时|截断对白/u,'发声窗口 朗读计时'],
  [/取用|edit_duration|target_duration|scene_budget|剪辑余量|最短.{1,16}预算/u,'剪辑余量 时长对账'],
  [/折叠|折成|折纸|剥开|精细|precision|手指|拉链/u,'精细动作 手部特写'],
  [/staging_window|staging_conflict|动作过多|超出.{0,30}落点|动作先后|动作负载/u,'动作先后 并行动作 身体占用'],
  [/手忙|换手|占手|双手/u,'身体占用 左右手'],
  [/camera_conflict|运镜冲突|机位冲突/u,'运镜职责 指令冲突'],
  [/跨轴|越轴|视线|轴线/u,'轴线 反打'],
  [/in_shot_cut|镜内切|一镜到底/u,'内切 单镜到底'],
  [/首帧|尾帧|锁帧|硬切/u,'跨帧衔接 首帧'],
  [/reference_missing|missing_reference|reference_gap|参考图|素材槽|挂图/u,'参考素材 素材职责'],
  [/重复返修|同因|反复失败|过期意见|照单全改|已[经]?解决的问题重新出现/u,'重复返修 故障反推'],
  [/更换模型|模型迁移|换了?模型|跨模型/u,'模型迁移 跨模型对照'],
  [/反推稿|反推提示词|还原原词/u,'反推 来源证据 原文保真'],
  [/挂图顺序|删掉.{1,8}附件|附件仍引用|attachment_mismatch|reference_(?:gap|duplicate)|附件失效/u,'素材映射 出场镜次'],
  [/首帧用图|后期叠字|烘入|每张图都被挂|合成输入/u,'后期叠字 素材职责'],
  [/模式混用|首尾帧|全能参考|多图对齐/u,'模式路由 素材职责'],
  [/子镜时码|切点错|失去切点|执行时码/u,'执行切点 时长对账'],
  [/镜数|平均镜长|快切|看不清结果/u,'镜头数量 动作先后'],
  [/中段|重复解释|原地踏步/u,'中段推进 叙事节奏'],
  [/分场状态|局部修改|本场已变化|前场末态/u,'局部修改 资产连续'],
  [/声音归属|声音归给|声画错位|字幕重叠/u,'声源 画外音 对白轮次'],
  [/衣物|污损|沾泥|造型变化/u,'状态变体 资产连续'],
  [/换场|跳时|转场后|强接尾帧/u,'跳时 跨帧衔接'],
  [/结尾.{0,8}(?:没时间|太快|太赶|过短)|收尾预算/u,'结尾回收 叙事节奏 时长对账']
]
function rank(query){
  const text=String(query||'').slice(0,12000)
  const hints=terms.filter(([re])=>re.test(text)).map(([,tags])=>tags).join(' ').split(' ')
  return card=>card.tags.reduce((n,tag)=>n+(text.includes(tag)?4:0)+(hints.includes(tag)?3:0),0)
}
export function findMethods(stage,query,problem=''){
  const context=rank(query),defect=rank(problem)
  return creative.filter(m=>m.stages.includes(stage) && (!problem || defect(m)>0))
    .map(m=>({m,score:context(m)+defect(m)*32}))
    .filter(row=>row.score>0).sort((a,b)=>b.score-a.score||Number(!!a.m.kind)-Number(!!b.m.kind)||a.m.id.localeCompare(b.m.id,'en'))
    .slice(0,problem?2:1).map(row=>row.m)
}
const phases={intake:'read',scope:'script',reference:'story',chronology:'chronology',screenplay:'script',
  '01':'script','02':'script','03':'script','04':'shot','05':'shot','06':'shot','07':'prompt','08':'prompt','09':'prompt','10':'prompt','11':'prompt','12':'prompt'}
export function consultMethods(state,request,stage){
  if(state.options?.methodAdvice===false)return
  const label=request.label||''
  // Only named authoring calls may receive advice. This also keeps new
  // reviewers, translations and read-only extractions independent by default.
  const author=/^(?:故事首稿 ·|编剧 · 事件改编 |虚拟剧组 \d{2} |自动成文 ·|指定字段返修|原片 · (?:作者复核)?时序争议方案 )/u.test(label)
  if(!author || ['02','12'].includes(request.role_id))return
  const phase=phases[stage]||'story'
  const task=state.pendingRepair?.[request.role_id]
  const problem=request.methodProblem || (task?.length?JSON.stringify(task):'')
  const cards=findMethods(phase,request.prompt,problem)
  if(!cards.length)return
  const advice='\n以下仅为拍摄与叙事的检查方法，原稿、授权、阶段任务和厂商限制优先。根据症状反查本稿的具体依据，仅在职责范围内处理。不得引入案例情节、改动锁定信息或将方法写进作品。无依据时忽略。\n'+
    cards.map(c=>[c.symptom,c.mechanism,c.check].join(' ')).join('\n')
  return {advice,record:{edition,phase,mode:problem?'diagnosis':'planning',ids:cards.map(c=>c.id),chars:advice.length}}
}

// Keep one source reference per method, not repeated text or query snippets.
export function methodReceipt(trace=[],issues=[]){
  const counts=new Map()
  for(const {methods:hit} of trace){
    if(!hit || !Array.isArray(hit.ids))continue
    for(const id of hit.ids){
      const key=hit.edition+' '+id
      const card=hit.edition===edition?byId.get(id):null
      const row=counts.get(key)||{id,edition:hit.edition,...(card?{card}:{}),planning:0,diagnosis:0}
      if(hit.mode==='diagnosis')row.diagnosis++
      else row.planning++
      counts.set(key,row)
    }
  }
  // A local lookup remains useful when the run stopped before a writer
  // could be dispatched. Never count such a suggestion as model input.
  for(const issue of issues){
    if(!issue || !/^[a-z][a-z0-9_]{1,55}$/u.test(issue.code))continue
    const phase=phases[issue.responsible_agent] || (/^(dialogue_(?:missing|order|duplicate|changed)|intake_)/u.test(issue.code)?'read':
      /^(staging_|speech_|target_duration|edit_duration|camera_|dialogue_too_long)/u.test(issue.code)?'shot':'prompt')
    for(const card of findMethods(phase,'',issue.code)){
      const {id}=card,key=edition+' '+id
      const row=counts.get(key)||{id,edition,card,planning:0,diagnosis:0}
      row.open??=[]
      if(!row.open.includes(issue.code))row.open.push(issue.code)
      counts.set(key,row)
    }
  }
  if(counts.size)return {available:methods.length,sources:book.sources.length,entries:structuredClone([...counts.values()])}
}
