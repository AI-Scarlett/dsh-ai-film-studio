import {reviewStage} from '../stage-review.mjs'
import {offscreenMoves,propTerms,matchesMove,sameGrip} from './prop-transfers.mjs'
import {writerIssues} from './writer-contract.mjs'

const tag='【衔接提案】'
const blank=()=>({kind:'',reason:'',action_index:-1,before:'',after:''})
const validText=(s,max)=>typeof s==='string' && s===s.trim() && s.length<=max && !/[\p{Cc}【】]/u.test(s)
const actions=b=>b.action_and_dialogue.filter(a=>a.type==='action')
const instructions=`只按 source.links 裁决道具衔接。previous 是只读落点，between 列出中间镜头，current 是下一次登记。原镜动作、人物、对白、落点、动作目的和时序不可改。先看中间是否确有收纳、腾手等动作。只改本批可写草稿的短语。若原镜明确从包取出，且本批草稿已有收纳动作，优先补齐收纳去向，保留原镜取用。无依据不得虚构容器或擅自复位。原稿核心冲突确实无法协调才 clarify。
用 repair 填 ["edits",索引,"字段名"]，每项对应一个 link，必填 kind 和 reason。equivalent 只规范同义起点。source_conflict 或 draft_conflict 用于原稿或草稿动作冲突，程序继承 previous.to，填 action_index、before、after 修正 current 中一次重复取用等动作。bridge 用于中间确有收纳且后镜有原稿取用依据，程序按有证据的收纳位置复验起点。若当前稿漏取用，可用 action_index、before、after 把原镜明确的取用短语逐字补回，否则不改当前动作。
需要同步改中间镜时，用 ["middle",索引,"before"或"after"或"reason"]，索引见 source.editable，未改项留空。可一次修复多镜，每处 before 必须是动作中唯一原短语，after 为替换短语，不新增人物、物件、台词或编号。复验 source.proposed 的中间动作、起点、取用与落点，发现实质冲突不得 pass 或 warn。`
const midBlank=()=>({before:'',after:'',reason:''})
const labels=row=>[row.name,...(row.aliases||[])].filter(n=>typeof n==='string' && n.length>=2)

// A prior *draft* may only be reopened at a host-derived transfer or
// pre-transition seam. No model-selected index can widen this range.
function recoveryWindow(blocks,source,transfers,offset){
  const moves=offscreenMoves(blocks,source)
  const places=new Map((source.scenes||[]).map(s=>[s.id,s.name?.split(/[（(]/u)[0].trim()]))
  const positions=new Map(blocks.map((b,i)=>[b.scene_block_id,i]))
  const windows=[]
  for(const [link,{previous,current,prop_id}] of transfers.entries()){
    if(current<offset || previous>=offset)continue
    const move=moves.findLast(m=>m.prop_id===prop_id &&
      positions.get(m.scene_block_id)>previous && positions.get(m.scene_block_id)<current)
    if(!move || !['placed','stored'].includes(move.kind))continue
    const index=positions.get(move.scene_block_id)
    if(index>=offset)continue
    const block=blocks[index],action_index=block.action_and_dialogue.slice(0,move.action_index).filter(a=>a.type==='action').length
    const row={link,index,action_index,move}
    if(!source.shots[index].action?.includes(move.evidence))windows.push(row)
    if(move.kind!=='placed')continue
    // Allow at most one unapproved pickup proposal before the first cut.
    // Multiple source setups can represent different angles of the same room.
    const place=places.get(block.scene_id)
    const cut=blocks.findIndex((b,i)=>i>index && i<=current && b.scene_id && b.scene_id!==block.scene_id &&
      (!place || place!==places.get(b.scene_id)))
    if(cut<=index || cut>offset)continue
    const actors=(source.characters||[]).filter(c=>labels(c).some(name=>move.evidence.includes(name) ||
      blocks[previous].prop_states.find(p=>p.prop_id===prop_id)?.to?.includes(name)))
    if(actors.length===1 && blocks[cut-1].visible_ids?.includes(actors[0].id)){
      windows.push({link,index:cut-1,actor:actors[0].name,move})
    }
  }
  return windows
}
export async function resolvePropConflicts({bridge,selection,signal,project,data,transfers,writerOffset=0,writableIds,allowBacktrack=false,ticketScope,onTicketError}){
  const blocks=data.scene_blocks, source=project.writer_source, shots=source.shots
  const writable=i=>i>=writerOffset && (!writableIds || writableIds.has(blocks[i].scene_block_id))
  const evidence=(i,rows=blocks)=>({id:shots[i].id,original:shots[i].action,purpose:shots[i].oii?.function,actions:actions(rows[i]).map(a=>a.content),beat:rows[i].beat_result})
  const windows=allowBacktrack && writerOffset && !writableIds?recoveryWindow(blocks,source,transfers,writerOffset):[]
  const pickups=windows.filter(w=>w.actor)
  const editable=[]
  const links=transfers.map(({previous,current,prop_id},link)=>{
    const state=i=>blocks[i].prop_states.find(p=>p.prop_id===prop_id)
    const between=[]
    for(let i=previous+1;i<current;i++){
      between.push(evidence(i))
      if(writable(i))actions(blocks[i]).forEach((_,j)=>editable.push({link,index:i,action_index:j,id:shots[i].id}))
      else for(const w of windows)if(w.link===link && w.index===i && !w.actor)
        editable.push({link,index:i,action_index:w.action_index,id:shots[i].id,prior:true})
    }
    return {prop_id,name:source.props?.find(p=>p.id===prop_id)?.name,
      previous:{...evidence(previous),to:state(previous).to},current:{...evidence(current),from:state(current).from,to:state(current).to},between}
  })
  const terms=propTerms(source.props)
  const protectedNames=[...(source.characters||[]),...(source.props||[])].flatMap(labels)
  function projectEdits({edits,middle,retrievals=[]}){
    const next=structuredClone(data),errors=[],proposals=[],changed=new Set()
    function replace(index,j,{before,after,reason},fail,prior=false){
      const target=actions(next.scene_blocks[index])[j],key=index+':'+j
      if(!(writable(index)||prior)||!target||typeof target.content!=='string'||!before||!after||before===after||!reason||target.content.split(before).length!==2||changed.has(key)){
        fail('只替换一处可唯一定位的本批动作短语，不得重叠');return false
      }
      if(/[“”「」"：:]/u.test(before+after)||/待核|待定|不详|未知|待确认/u.test(after)){
        fail('禁止改动发言或使用未定状态');return false
      }
      if(/[。！？；\n]./u.test(before)||/[。！？；\n]./u.test(after)||after.length>before.length+40){fail('不得重写整段或扩写无关动作');return false}
      const revised=target.content.replace(before,()=>after)
      if(protectedNames.some(n=>target.content.includes(n)!==revised.includes(n))||
        JSON.stringify(before.match(/\d+/g))!==JSON.stringify(after.match(/\d+/g))){fail('禁止改变明确人物、道具或数字');return false}
      // The marker is host metadata. A model edits only the action text.
      target.content=revised.includes(tag)?revised:tag+revised
      changed.add(key)
      return true
    }
    for(const [k,item] of middle.entries()){
      if(!item.before&&!item.after&&!item.reason)continue
      const {link,index,id,action_index}=editable[k],{prop_id}=transfers[link]
      const fail=msg=>errors.push('middle['+k+'] '+id+' '+prop_id+' '+msg)
      const content=actions(blocks[index])[action_index].content
      if(!terms.get(prop_id)?.some(n=>content.includes(n)) && !/手|持|拿|收|放|握|取|松/u.test(item.before)){fail('仅改相关持物或腾手动作');continue}
      if(!item.before || shots[index].action?.includes(item.before)){fail('不得改写中间原镜明示的动作');continue}
      const prior=editable[k].prior
      if(prior){
        const move=windows.find(w=>w.link===link && !w.actor)?.move
        if(!move?.evidence.includes(item.before) || !/[收放装取拿握递塞搁置]/u.test(item.before+item.after)){
          fail('前批只允许修改有依据的道具转移动作');continue
        }
      }
      if(replace(index,action_index,item,fail,prior))proposals.push({...item,...(prior?{prior:true}:{}),scene_block_id:id,previous_id:links[link].previous.id,prop_id,action_index,kind:'middle',approved:false})
    }
    for(const [k,{action,reason}] of retrievals.entries()){
      if(!action&&!reason)continue
      const {index,actor,move}=pickups[k],row=next.scene_blocks[index]
      const names=terms.get(move.prop_id)||[]
      const matches=offscreenMoves([ {scene_block_id:row.scene_block_id,action_and_dialogue:[{type:'action',content:action}]} ],source)
      // A prior proposal may add a single retrieval, never dialogue, a new
      // actor/prop, a second action, a made-up container or a different place.
      const permitted=names.some(n=>[actor+'取回'+n,actor+'从'+move.to+'取回'+n].includes(action))
      if(!permitted || !reason || matches.length!==1 || matches[0].kind!=='pickup' || matches[0].prop_id!==move.prop_id ||
        proposals.some(p=>p.prop_id===move.prop_id && p.prior)){
        errors.push('retrievals['+k+'] 只可选择本项取回动作及理由，不能同时改前批放置');continue
      }
      proposals.push({kind:'pickup',prop_id:move.prop_id,scene_block_id:row.scene_block_id,previous_id:move.scene_block_id,
        action_index:actions(row).length,after:action,reason,prior:true,approved:false})
      row.action_and_dialogue.push({type:'action',content:tag+action+'。'})
    }
    const moves=offscreenMoves(next.scene_blocks,source)
    for(const [i,item] of edits.entries()){
      const {current,previous,prop_id}=transfers[i],link=links[i],{kind,reason,action_index:j,before,after}=item
      const row=next.scene_blocks[current],fail=msg=>errors.push('edits['+i+'] '+row.scene_block_id+' '+prop_id+' '+msg)
      if(!writable(current)||!['equivalent','source_conflict','draft_conflict','bridge','pickup'].includes(kind)||!reason){fail('需本批可写目标、裁决类型和理由');continue}
      const state=row.prop_states.find(p=>p.prop_id===prop_id)
      if(kind==='pickup'){
        const pickup=proposals.find(p=>p.kind==='pickup' && p.prop_id===prop_id && p.prior)
        if(!pickup || !pickups.some(p=>p.link===i && shots[p.index].id===pickup.scene_block_id)){
          fail('缺本项转场前的取回提案');continue
        }
        state.from='手中'
      }else if(kind==='bridge'){
        const ids=new Set(blocks.slice(previous+1,current).map(b=>b.scene_block_id))
        const move=moves.findLast(m=>m.prop_id===prop_id && ids.has(m.scene_block_id))
        const original={action_and_dialogue:[{type:'action',content:shots[current].action}]}
        const supports=from=>move?.kind==='stored' && matchesMove(move,from,original,terms.get(prop_id))
        if(!supports(state.from)){
          if(!supports(move?.to)||!shots[current].action.includes(move.to)){fail('收纳位置与原镜取用不符');continue}
          state.from=move.to
        }
        if(j!==-1||before||after){
          if(!shots[current].action.includes(after) || !terms.get(prop_id)?.some(n=>after.includes(n)) ||
            !/取出|拿出|掏出|抽出|取回|拿起|取起|拾起|取下/u.test(after) || matchesMove(move,state.from,row,terms.get(prop_id))){
            fail('只可逐字补回原镜明示且草稿缺失的取用短语');continue
          }
          if(!replace(current,j,item,fail))continue
        }
        if(!matchesMove(move,state.from,row,terms.get(prop_id))){
          fail('须有明确收妥动作、相符的原镜取用与当前取用');continue
        }
      }else if(kind!=='equivalent' || !sameGrip(source,next.scene_blocks,previous,current,prop_id,terms.get(prop_id)))state.from=link.previous.to
      if(kind==='equivalent' || kind==='pickup' && j===-1){
        if(j!==-1||before||after){fail('此类型不得改当前动作');continue}
      }else if(kind!=='bridge' && !replace(current,j,item,fail))continue
      proposals.push({scene_block_id:row.scene_block_id,previous_id:link.previous.id,prop_id,kind,reason,before,after,action_index:j,
        original_from:link.current.from,proposed_from:state.from,approved:false})
    }
    return {next,errors:[...errors,...writerIssues(project,next)],proposals}
  }
  let validProjection=false
  const result=await reviewStage({bridge,selection,signal,stage:'crew_prop_conflict',role_id:'01',project_id:project.project_id,
    draft:{edits:links.map(blank),middle:editable.map(midBlank),...(pickups.length?{retrievals:pickups.map(()=>({action:'',reason:''}))}:{})},
    instructions:instructions+'【衔接提案】是程序标记，不增删标记，before 和 after 只放动作短语。本岗自行处理，不得派给下游。prior 标记前批尚未批准的道具动作，只能修正相关短语。'+
      (pickups.length?'source.pickups 为跨批离场缺口。需要取回时填 ["retrievals",索引,"action"]（从 choices 原样选一项）及 reason，并将对应 edits[link].kind 设为 pickup 和填 reason，程序登记手中。此时不改前批放置。当前动作里若有条件式重复取用，用 before/after 改为明确承接，不改原镜事实。':''),
    verifyLastRepair:true,ticketScope,onTicketError,localOnly:true,
    // Explicit edits on an equivalent verdict remain invalid. Only discard
    // fields carried over from an earlier, superseded action proposal.
    resetStaleFields:(prior,next,patches)=>{
      for(const [i,row] of next.edits.entries()){
        if(row.kind!=='equivalent'||prior.edits[i].kind===row.kind)continue
        for(const key of ['action_index','before','after']){
          if(!patches.some(({path})=>path[0]==='edits' && path[1]===i && path[2]===key))row[key]=blank()[key]
        }
      }
    },
    source:d=>{
      const {next}=projectEdits(d)
      return {links,editable:editable.map(({link,id,action_index,prior})=>({link,id,action_index,prior})),
        pickups:pickups.map(({link,index,actor,move})=>({link,beforeCut:shots[index].id,from:move.scene_block_id,
          choices:(terms.get(move.prop_id)||[]).filter(n=>move.evidence.includes(n)).slice(0,2).flatMap(n=>[actor+'取回'+n,actor+'从'+move.to+'取回'+n])})),
        locks:source.intent?.locks,proposed:transfers.map(({current,previous,prop_id})=>{
        const row=next.scene_blocks[current]
        return {id:row.scene_block_id,actions:actions(row).map(a=>a.content),state:row.prop_states.find(p=>p.prop_id===prop_id),
          between:next.scene_blocks.slice(previous+1,current).map(b=>[b.scene_block_id,actions(b).map(a=>a.content)])}
      })}
    },validate:d=>{
      const errors=projectEdits(d).errors
      validProjection=!errors.length
      return errors
    },
    allowPatch:([root,i,k,...tail],_,v)=>Number.isInteger(i) && !tail.length &&
      (root==='edits' && Object.hasOwn(blank(),k) || root==='middle' && Object.hasOwn(midBlank(),k) || root==='retrievals' && ['action','reason'].includes(k)) &&
      (k==='action_index'?Number.isInteger(v)&&v>=-1&&v<links[i].current.actions.length:validText(v,k==='reason'?240:96)),
  }).catch(error=>{
    if(error.report?.repairable && !validProjection)delete error.report.repairable
    throw error
  })
  const {next,proposals}=projectEdits(result.draft)
  return {data:next,proposals,report:result.report}
}
