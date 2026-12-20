import {reviewStage} from '../stage-review.mjs'
import {writerIssues} from './writer-contract.mjs'

const tag='【衔接提案】'
const blank=()=>({kind:'',reason:'',action_index:-1,before:'',after:''})
const validText=(s,max)=>typeof s==='string' && s===s.trim() && s.length<=max && !/[\p{Cc}【】]/u.test(s)
const actions=b=>b.action_and_dialogue.filter(a=>a.type==='action')
const instructions=`只裁决标出的道具不连续。source.links 顺序对应 draft.edits，previous 是只读旧落点，current 是有疑问的下一次出场，between 是中间动作。依据原镜原意与动作目的判断原稿自身调度冲突或草稿错误；不能改变剧情因果、结局、人物、对白、动作目的、时序或已定落点。不得以空镜为由假定道具复位。如物件已经在手，后镜又重复从容器取出，可将后镜重复取出的短语改为承接手持、直接举起，保留下文。不增加藏回再取的冗余动作。若取出本身是剧情关键且两端事实无法协调，clarify，请勿强行修复。
只用repair填写 ["edits",索引,"字段名"] 各叶。kind 填 equivalent（仅措辞不同）、source_conflict（原动作冲突）或 draft_conflict（草稿衔接错），reason 用一句话说明冲突与理由。程序将 current.from 精确继承 previous.to，禁止直接改起落；仅措辞不同时保留默认空修改。若有动作冲突，同时填 action_index（current.actions 的零基数字序号）、before（当前动作中逐字复制的唯一短语）、after（可拍摄替换短语）；禁止写整段、添加对白、标记或改动无关动作。复核时按 source.proposed 查验改后起点→实际动作→原落点与原剧情目的；有实质冲突不能pass或warn。`

// No arbitrary paths into a screenplay: the model proposes a single local
// replacement per broken edge, while the program derives both object indices.
export async function resolvePropConflicts({bridge,selection,signal,project,data,transfers}){
  const blocks=data.scene_blocks, shots=project.writer_source.shots
  const evidence=i=>({id:shots[i].id,original:shots[i].action,purpose:shots[i].oii?.function,actions:actions(blocks[i]).map(a=>a.content),beat:blocks[i].beat_result})
  const links=transfers.map(({previous,current,prop_id})=>{
    const state=i=>blocks[i].prop_states.find(p=>p.prop_id===prop_id)
    return {prop_id,name:project.writer_source.props?.find(p=>p.id===prop_id)?.name,
      previous:{...evidence(previous),to:state(previous).to},current:{...evidence(current),from:state(current).from,to:state(current).to},
      between:blocks.slice(previous+1,current).map(b=>[b.scene_block_id,actions(b).map(a=>a.content)])}
  })
  function projectEdits({edits}){
    const next=structuredClone(data),errors=[],proposals=[],changed=new Set()
    for(const [i,item] of edits.entries()){
      const {current,prop_id}=transfers[i],link=links[i],{kind,reason,action_index:j,before,after}=item
      const row=next.scene_blocks[current],fail=msg=>errors.push(`edits[${i}] ${row.scene_block_id} ${prop_id}：${msg}`)
      if(!['equivalent','source_conflict','draft_conflict'].includes(kind)||!reason){fail('需裁决类型和理由');continue}
      const state=row.prop_states.find(p=>p.prop_id===prop_id)
      state.from=link.previous.to
      if(kind==='equivalent'){
        if(j!==-1||before||after){fail('同义规范化不得改动作');continue}
      }else{
        const target=actions(row)[j],key=current+':'+j
        if(!target||typeof target.content!=='string'||!before||!after||before===after||target.content.split(before).length!==2||changed.has(key)){
          fail('只替换一处可唯一定位的当前动作短语，不得重叠');continue
        }
        if(/[“”「」"：:]/u.test(after)||/待核|待定|不详|未知|待确认/u.test(after)){
          fail('禁止增加发言或使用未定状态');continue
        }
        if(/[。！？；\n]./u.test(before)||after.length>before.length+40){fail('不得重写整段或扩写无关动作');continue}
        const revised=target.content.replace(before,()=>after)
        const names=[...(project.writer_source.characters||[]),...(project.writer_source.props||[]).filter(x=>x.id===prop_id)].map(x=>x.name).filter(Boolean)
        if(names.some(n=>target.content.includes(n)!==revised.includes(n))||
          (project.writer_source.props||[]).some(p=>p.name&&!target.content.includes(p.name)&&revised.includes(p.name))||
          JSON.stringify(before.match(/\d+/g))!==JSON.stringify(after.match(/\d+/g))){fail('禁止改变动作中的明确人物、道具或数字');continue}
        target.content=tag+revised
        changed.add(key)
      }
      proposals.push({scene_block_id:row.scene_block_id,previous_id:link.previous.id,prop_id,kind,reason,before,after,action_index:j,
        original_from:link.current.from,proposed_from:state.from,approved:false})
    }
    return {next,errors:[...errors,...writerIssues(project,next)],proposals}
  }
  const result=await reviewStage({bridge,selection,signal,stage:'crew_prop_conflict',role_id:'01',project_id:project.project_id,
    draft:{edits:links.map(blank)},instructions,
    source:d=>{
      const {next}=projectEdits(d)
      return {links,locks:project.writer_source.intent?.locks,proposed:transfers.map(({current,prop_id})=>{
        const row=next.scene_blocks[current]
        return {id:row.scene_block_id,actions:actions(row).map(a=>a.content),state:row.prop_states.find(p=>p.prop_id===prop_id)}
      })}
    },validate:d=>projectEdits(d).errors,
    allowPatch:([root,i,k,...tail],_,v)=>root==='edits' && Number.isInteger(i) && !tail.length && Object.hasOwn(blank(),k) &&
      (k==='action_index'?Number.isInteger(v)&&v>=-1&&v<links[i].current.actions.length:validText(v,k==='reason'?240:96)),
  })
  const {next,proposals}=projectEdits(result.draft)
  return {data:next,proposals,report:result.report}
}
