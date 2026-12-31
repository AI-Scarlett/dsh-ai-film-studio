import {hiddenProp,cameraReferencePlan} from '../crew/reference-coverage.mjs'
import {contentHash} from '../production-spec.mjs'
import {samePlan} from '../production/scene-space.mjs'

const rows=v=>Array.isArray(v)?v:[]
const text=v=>typeof v==='string' && v.trim().length>0
const id=v=>String(v??'').replace(/^@/u,'')
const ordered=v=>Array.isArray(v)?v.map(ordered):v && typeof v==='object'?
  Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordered(v[k])])):v
const stamp=v=>contentHash(ordered(v))
const fields=(value,keys)=>Object.fromEntries(keys.filter(k=>value?.[k]!=null).map(k=>[k,value[k]]))

// Identity portraits and outfit references have different dependencies.
// Do not invalidate a face because of a coat, nor treat file timestamps
// or approval metadata as changes in the artist's description.
export function portraitBasis(actor,view){
  const spec=actor.base_reference_sheet_spec
  return {
    identity:stamp(fields(actor,['visual_dna_locked','face_structure','eyes_brows','skin_and_marks','hair','age_appearance','appearance'])),
    outfit:stamp([fields(actor,['outfit','costume','wardrobe','costume_id','cultural_style']),
      fields(spec,['base_attire','cultural_style'])]),
    view:stamp([id(actor.id||actor.asset_id||actor.character_id),view,actor.view_specs?.[view]])
  }
}
export function stalePortrait(ref,actors){
  if(!ref?.portrait_basis)return []
  const who=id(ref.asset_id||ref.id)
  const found=rows(actors).filter(a=>id(a?.id||a?.asset_id||a?.character_id)===who)
  if(found.length!==1)return [who+' 参考图角色档案缺失或重复，请核实当前版本']
  const current=portraitBasis(found[0],ref.view)
  const names={identity:'身份',outfit:'服装',view:'视角'}
  return [ref.view==='outfit'?'outfit':'identity','view'].filter(k=>current[k]!==ref.portrait_basis[k])
    .map(k=>who+' '+names[k]+'依据变化，请重核本视角参考图')
}

function observation(scene){
  const topo=scene?.spatial_topology_locked
  if(!scene?.layout_status && !scene?.sha256 && !topo?.reference_sha256)return 'planned'
  if(scene.layout_status==='verified' && scene.approval_source==='host_review' && topo?.layout &&
    /^[a-f0-9]{64}$/iu.test(scene.sha256) && scene.sha256===topo.reference_sha256)return 'observed'
  return 'pending'
}

export function artBases(kind,v,plate){
  if(kind==='character'){
    const spec=v.base_reference_sheet_spec
    const {identity,outfit}=portraitBasis(v,'front')
    return {identity,outfit,views:rows(spec?.views).map(view=>[view,portraitBasis(v,view).view])}
  }
  if(kind==='scene'){
    const locked=v.spatial_topology_locked
    const base=stamp([v.scene_id,locked,v.materials_and_palette])
    const state=observation(plate)
    // A verified plate is evidence of its own layout only. Never mark a
    // proposed scene drawing as observed merely because both share an ID.
    const basis=state==='observed' && !samePlan(plate.spatial_topology_locked.layout,locked?.layout)?'pending':state
    return {base,basis,variants:rows(v.lighting_variants).filter(Boolean).map(r=>({
      shot:r.shot_id,variant:r.variant_id,base,
      delta:fields(r,['time_weather','light_spec','lighting_contrast','light_quality','color_temperature','shadow_detail','light_source'])
    }))}
  }
  const variants=new Map()
  for(const r of rows(v.state_timeline)){
    if(!text(r?.condition)||!text(r.shot_id))continue
    const condition=r.condition.trim()
    if(!variants.has(condition))variants.set(condition,new Set())
    variants.get(condition).add(r.shot_id)
  }
  return {master:v.prop_id,states:[...variants].map(([condition,shots])=>({condition,shots:[...shots]}))}
}

const transient=/淋湿|湿透|浸湿|沾湿|沾血|染血|雨水|污渍|灯光|光照|照得|浸透|沾满|沾泥/u
const facets=['material','color','cut']
// A leaf patch cannot shorten a list. Reject only impossible lengths here,
 // leaving editable evidence and attribution to the regular review.
export function wardrobeOverflow(costumes){
  return rows(wardrobeDraft(costumes,[])).flatMap(c=>Array.isArray(c?.field_evidence) && c.field_evidence.length>facets.length?
    [c.costume_id+' field_evidence 超过三条，每种材质、颜色、剪裁各至多一条。保留原文交互细节到 description，不另设证据项。']:[])
}
// A reversible design may quote the garment along with its cut. Trim the
// category only when exactly one shape is explicit in the same description.
export function wardrobeDraft(costumes,changes){
  if(!Array.isArray(costumes))return costumes
  const open=v=>v && !v.approved && !v.locked && !v.human_decision && !v.field_decisions &&
    (!v.status || ['DRAFT','REVIEW'].includes(v.status))
  return costumes.map((c,i)=>{
    if(!open(c)||!text(c.description)||!Array.isArray(c.field_evidence)||c.cut)return c
    // Only discard redundant design annotations, never source or review
    // metadata. Record removals back to front so paths can be replayed.
    const kept=c.field_evidence.slice()
    for(let j=kept.length-1;j>=0;j--){
      const e=kept[j]
      if(!open(e)||e.field!=='cut'||e.basis!=='design'||!text(e.value)||
        !['学士袍','学位服','西装','衬衫','外套','简洁','简约','无校徽','无徽章','无标志','无图案','无装饰'].includes(e.value)||
        !c.description.includes(e.value)||Object.keys(e).some(k=>!['field','basis','value'].includes(k) &&
          (!['quote','event_id'].includes(k)||!(e[k]==null||e[k]===''))))continue
      changes.push({path:['costumes',i,'field_evidence',j],before:e,after:null,op:'remove'})
      kept.splice(j,1)
    }
    const unique=kept.filter(e=>e?.field==='cut').length===1
    const evidence=kept.map((e,j)=>{
      if(!unique)return e
      if(!open(e)||e.field!=='cut'||e.basis!=='design'||e.quote||e.event_id||!text(e.value)||
        !c.description.includes(e.value))return e
      const match=/^(直身|直筒|修身|宽松|合体|收腰|中长)(?:外套|上衣|大衣|长袍|夹克|衬衫|礼服)(?:与长裤|和长裤)?$/u.exec(e.value)
      if(!match||c.description.split(match[1]).length!==2 || /不|未|非|无/u.test(c.description.split(match[1])[0].slice(-2)))return e
      changes.push({path:['costumes',i,'field_evidence',j,'value'],before:e.value,after:match[1]})
      return {...e,value:match[1]}
    })
    return evidence.length===c.field_evidence.length && evidence.every((e,j)=>e===c.field_evidence[j])?c:{...c,field_evidence:evidence}
  })
}
function clothingIssues(c,source,index){
  const issues=[],seen=new Set()
  const label=c.costume_id+' field_evidence '
  if(!Array.isArray(c.field_evidence))return [label+'须为数组']
  for(const [i,e] of c.field_evidence.entries()){
    const prefix=label+'['+i+'] '
    if(!facets.includes(e?.field)||seen.has(e.field)||!text(e.value)||!['source','design'].includes(e.basis)){
      issues.push(prefix+'材质、颜色、剪裁每项至多一条，明确值与来源')
      continue
    }
    seen.add(e.field)
    if(![c.description,c[e.field]].some(s=>text(s)&&s.includes(e.value)))
      issues.push(prefix+'与本套服装描述不一致。09 核对 '+JSON.stringify(['costumes',index,'field_evidence',i,'value'])+'，当前值 '+JSON.stringify(e.value.slice(0,60))+'，须从本套 description 复制连续原词，或在真实有据时修订本套 description。')
    if(transient.test(e.value))issues.push(prefix+'临时状态请记入 condition，不覆盖基准服装')
    if(e.basis==='design'){
      if(e.event_id||e.quote)issues.push(prefix+'设计提案不能标成原文引用')
      continue
    }
    const matches=rows(source?.events).filter(r=>text(e.event_id)&&r?.id===e.event_id)
    const event=matches[0]
    if(matches.length!==1 || !text(e.quote)||!e.quote.includes(e.value)||!text(event?.text)||!event.text.includes(e.quote))
      issues.push(prefix+'原文须逐字命中对应事件和字段值，无依据时注明设计提案')
    else if(rows(event.ledgerCast).length && text(c.character_id) && !event.ledgerCast.includes(c.character_id))
      issues.push(prefix+'原文事件未登记本服装所属角色')
    else if(rows(c.applicable_blocks).length){
      const linked=rows(source?.blocks).filter(b=>rows(b?.event_ids).includes(e.event_id))
      if(linked.length!==1 || !c.applicable_blocks.includes(linked[0].scene_block_id))issues.push(prefix+'原文事件不属于本套适用场次')
    }
  }
  for(const field of facets)if(text(c[field]) && !seen.has(field))
    issues.push(label+'缺少 '+field+' 的出处，原文未写时注明设计提案')
  return issues
}
// Visibility is an editable leaf. Route it to independent review rather
// than regenerating the entire window for a missing offscreen flag.
// Adjacent arrival and first possession are different shots. A condensed
// biography must not move the first explicit hold into the arrival action.
export function firstHolds(shots){
  const seen=new Set(),result=[]
  for(const [i,s] of rows(shots).entries()){
    const prev=shots[i-1]
    for(const id of rows(s?.prop_ids)){
      if(seen.has(id))continue
      seen.add(id)
      if(!s.scene_id || prev?.scene_id!==s.scene_id || !/走上|走进|登上|抵达|来到/u.test(prev?.action) ||
         !rows(s.character_ids).some(x=>rows(prev.character_ids).includes(x)))continue
      const name=rows(s.visual_specs).find(r=>r?.id===id && r.kind==='prop')?.name
      if(!text(name)||prev.action.includes(name) || !['手中拿着','手里拿着','手中已有','手持'].some(t=>s.action?.includes(t+name)))continue
      result.push({id,name,from:prev.shot_id,to:s.shot_id,arrival:prev.action,hold:s.action})
    }
  }
  return result
}

export function prematureHoldIssues(shots,characters){
  const conflicts=[]
  for(const {name,arrival,hold} of firstHolds(shots)){
    const move=arrival.match(/走上|走进|登上|抵达|来到/u)[0]
    for(const [i,c] of rows(characters).entries()){
      if(!c?.name || !hold.startsWith(c.name) || !arrival.includes(c.name) || !text(c.behavior))continue
      const wrong=c.behavior.split(/[。；！？\n]/u).some(t=>{
        const pos=t.indexOf(name)
        if(pos<0 || !/(?:拿着|握着|手持|持着|手捧|捧着)$/u.test(t.slice(0,pos)) ||
          /没有|并未|不是|并非|还未|尚未|不能|不要|不曾|并不/u.test(t))return false
        const tail=t.slice(pos+name.length)
        return tail.includes(move) && !/之后|以后|此前|回想|回忆|已经|已然/u.test(tail)
      })
      if(wrong)conflicts.push('characters['+i+'].behavior 把持物提前到抵达过程。逐项核对先后：'+arrival+'；之后才呈现 '+hold+'。按原有动作分别叙述，不补授予过程。')
    }
  }
  return conflicts
}

export function storageWindow(shots){
  const cuts=rows(shots).filter(s=>s?.shot_id && /(?:收进|装进|放进|塞进|放入).{0,9}(?:衣袋|口袋|内袋)/u.test(s.action) &&
    !/禁止|没有|不要|尚未|不能|未曾|避免|准备|试图/u.test(s.action))
  return cuts.length?'\n收纳镜 '+cuts.slice(0,12).map(s=>s.shot_id).join('、')+' 的 visual_state.visible=true 表示镜内有可见时段，不承诺全程或收幅可见。按动作、prop_handoff、match_out 分开核实起幅持物、收纳过程及收幅是否隐藏。实质性遗漏、提前消失、复现或持有人矛盾仍须退回。':''
}

export function storageObjection(tickets,shots){
  const t=rows(tickets)[0]
  if(rows(tickets).length!==1 || t?.owner!=='04' || rows(t.shot_ids).length!==1 ||
    !/visual_state/u.test(t.message) || !/visible["']?\s*[:=]\s*true/u.test(t.message) ||
    !/收幅|match_out/u.test(t.message) || !/收进|衣袋|口袋|内袋/u.test(t.message))return
  const matched=rows(shots).filter(s=>s.shot_id===t.shot_ids[0])
  if(matched.length!==1 || !storageWindow(matched))return
  const [s]=matched
  const entries=rows(s.visual_state).filter(v=>v?.visible===true && v.name && t.message.includes(v.name) &&
    s.action.includes(v.name) && rows(s.prop_ids).includes(v.id))
  if(entries.length===1)return storageWindow(matched)+'对照当镜动作 '+JSON.stringify(s.action)+'，复核原异议是否混淆整镜与收幅。确认存在冲突仍按实退回。'
}

// Follow only unbroken, explicit handoffs. A missing image slot alone
// says nothing about the whereabouts of a prop.
export function stowedLedger(shots,directors){
  const plan=rows(shots),result=[]
  const handoff=s=>{
    const match=rows(directors).filter(d=>d?.shot_id===s.shot_id && d.scene_id===s.scene_id)
    return match.length===1 && text(match[0].prop_handoff)?match[0].prop_handoff:''
  }
  for(const [i,s] of plan.entries()){
    if(!s?.shot_id || !text(s.action) || !storageWindow([s]))continue
    const specs=rows(s.visual_specs)
    const props=specs.filter(p=>p?.kind==='prop' && text(p.id) && text(p.name) &&
      rows(s.prop_ids).includes(p.id) && s.action.includes(p.name) && handoff(s).includes(p.name))
    if(props.length!==1)continue
    const {id,name}=props[0]
    const owners=specs.filter(c=>c?.kind==='character' && text(c.id) && text(c.name) &&
      s.action.split(/[，；。]/u).some(t=>t.includes(c.name) && t.includes(name)) && handoff(s).includes(c.name))
    if(owners.length!==1)continue
    const owner=owners[0]
    for(const next of plan.slice(i+1)){
      if(!next?.shot_id || rows(next.prop_ids).includes(id))break
      const raw=handoff(next)
      const parts=raw.split(/[；。！？]/u).filter(t=>t.includes(name))
      if(parts.length!==1)break
      const [basis]=parts
      if(!['衣袋','内袋','口袋'].some(bag=>['','的','自己','自己的'].some(link=>basis.includes(owner.name+link+bag))) ||
        !/(?:衣袋|内袋|口袋)(?:里|内|中)/u.test(basis) ||
        !/未露出|不露出|不可见|未外露|不外露/u.test(basis) ||
        /取出|抽出|掏出|拿出|掉出|滑出|脱手|交给|递给|转交|转移|易手|露出|可见|并非|不在|并未留|如果|可能|假如/u.test(
          (basis+String(next.action||'')).replace(/(?:未|不)(?:露出|转移|可见|取出|易手)/gu,'')))break
      result.push({id,name,shot:next.shot_id,holder:owner.id,owner:owner.name,basis})
    }
  }
  return result
}

export function storageBrief(shots,project,outputs){
  // The downstream roster must match the camera-approved slots the
  // runner supplies to 10–12. Upstream roles retain their original plan.
  if(project && outputs && !project.writer_source?.oii)shots=rows(shots).map(s=>
    cameraReferencePlan(s,outputs,project.writer_source?.props,project.writer_source?.characters))
  const prior=rows(shots).filter(s=>/收进|收好|装进|放进|塞进|放入|收回/u.test(s?.action) &&
    /衣袋|口袋|内袋/u.test(s.action) && rows(s.prop_ids).length)
  const holds=firstHolds(shots)
  const order=holds.length?'按剧本逐镜核实首次持物：'+JSON.stringify(holds.slice(0,8))+'。from 只演 arrival，to 才呈现 hold。已有结果按切点省略，不把后镜物件提前入画，不新增授予过程。人物概述或旧返工意见有冲突时以已审剧本和原稿核对。':''
  if(!prior.length)return order
  const evidence=rows(shots).filter(s=>s?.shot_id && Array.isArray(s.prop_ids) && Array.isArray(s.refs))
    .slice(0,32).map(s=>[s.shot_id,s.prop_ids,s.refs])
  const table=evidence.length?'逐镜实值 [镜号,prop_ids,refs] '+JSON.stringify(evidence)+'。针对引用的退回意见必须在对应行查到具体编号。剧本、圣经或交接文字提及不等于已绑定。收纳镜起幅持有且动作可见，不能为收幅隐藏而把整镜 visible 设为 false。后续交接明确留在袋内的镜也须逐镜登记隐藏状态。若有取出或新交接仍需逐镜登记。':''
  return order+table+'收纳连续性须核对 '+prior.slice(0,12).map(s=>s.shot_id+' '+s.action).join('、')+
    '。prop_ids、refs、reference_ids 仅绑定该镜入画参考。物件在收纳镜可见，随后若全程留在袋内未露出，交接文字仍须明确归属、袋内位置和未露出，不能新增可见引用。09 在 state_timeline 逐镜填写 holder、position、condition 和布尔 visible=false，勿把衣袋内误作人物在画外。不得只因交接提及或收到补引用建议而增补编号或派单。若有取出、露出或易手证据，逐镜核对真实变化，不得隐藏。'
}

export function propVisibilityIssues(props){
  const problems=[]
  for(const [i,p] of rows(props).entries()){
    if(!p?.prop_id || !Array.isArray(p.state_timeline))continue
    for(const [index,t] of p.state_timeline.entries()){
      if(!t?.shot_id || t.offscreen===true || t.visible===false || typeof t.position!=='string')continue
      if(/^(?:画外由[^，；。]{1,14}持有|[^，、；。]{1,14}手中[、，]画外|画外|镜外)(?:[；。]|$)/u.test(t.position) &&
        !/入画|(?:后|随即|转而|再|移|进入|逐渐|物件|道具)入镜|回到画内|移至画内|并非|不是|不在画外/u.test(t.position+String(t.condition||'')))
        problems.push(p.prop_id+' '+t.shot_id+' 核对补丁路径 '+JSON.stringify(['props',i,'state_timeline',index,'offscreen'])+' 位置明写画外，核实整镜画外时须填 offscreen=true。若镜内有出入画，明确写出时点，不能隐藏可见物。')
    }
  }
  return problems
}
export function artIssues(role,data,source){
  const issues=[]
  if(role==='09'){
    issues.push(...propVisibilityIssues(data?.props))
    for(const {id,shot,holder,owner,basis} of rows(source?.stowed)){
      const entries=rows(data?.props).filter(p=>p?.prop_id===id).flatMap(p=>rows(p.state_timeline)).filter(r=>r?.shot_id===shot)
      const [r]=entries
      if(entries.length!==1 || r.visible!==false || ![holder,owner].includes(r.holder) ||
        !text(r.position) || !/衣袋|内袋|口袋/u.test(r.position) || !text(r.condition))
        issues.push(id+' '+shot+' 核对导演交接「'+basis+'」。state_timeline 须有唯一收纳行，holder 填 '+holder+'，position 明确袋内位置，condition 写明状态，visible 填布尔 false，不增图片槽。若证据矛盾请派单。')
    }
    for(const [index,c] of rows(data?.costumes).entries())if(c?.field_evidence!==undefined || facets.some(field=>text(c?.[field])))
      issues.push(...clothingIssues(c,source,index))
    for(const prop of rows(data?.props))for(const r of rows(prop?.state_timeline)){
      if(r?.prop_id && r.prop_id!==prop.prop_id)issues.push(prop.prop_id+' 道具状态混入其他编号 '+r.prop_id)
    }
  }
  if(role==='08')for(const scene of rows(data?.scenes)){
    if(!scene)continue
    for(const v of rows(scene.lighting_variants)){
      const conflict=v?.scene_id && v.scene_id!==scene.scene_id || v?.parentId && v.parentId!==scene.scene_id
      const plan=scene.spatial_topology_locked?.layout
      const proposed=v?.spatial_topology_locked?.layout||v?.layout
      if(conflict || plan && proposed && !samePlan(plan,proposed))
        issues.push(scene.scene_id+' '+(v?.shot_id||v?.variant_id||'')+' 光照变体不能换母场景或改动固定平面图')
    }
  }
  if(role==='07')for(const c of rows(data?.character_visual_assets)){
    if(c?.visual_dna_locked && ['costume_id','outfit','wardrobe','costume_state'].some(k=>text(c.visual_dna_locked[k])))
      issues.push(c.character_id+' 分场衣着不能写入身份锁，请放到基础装束或 09 换装记录')
  }
  return issues
}

// Cross-check the frame before the image department receives it. A reference
// slot alone is not evidence of visibility or of the opening pose.
export function propFramingBrief(batch,directors){
  const cues=[],held=[]
  for(const s of rows(batch)){
    if(!text(s?.shot_id))continue
    const match=rows(directors).filter(d=>d?.shot_id===s.shot_id)
    if(match.length!==1)continue
    const state=match[0].prop_handoff
    if(text(state) && /手持|手中|握着|握住|拿着|持有/u.test(state))held.push([s.shot_id,state])
    const refs=rows(match[0].spatial_lock?.reference_ids)
    const props=[]
    for(const p of rows(s.visual_specs)){
      if(p?.kind!=='prop'||!text(p.name)||!text(p.id)||!refs.includes(p.id))continue
      const states=rows(s.visual_state).filter(v=>v?.id===p.id)
      if(states.length===1 && states[0].visible===true && !states[0].offscreen && states[0].visibleQuantity!==0)
        props.push([p.id,p.name])
    }
    if(props.length>1)cues.push([s.shot_id,props])
  }
  return (held.length?'\n【持物取景】核实导演逐镜交接原句 '+JSON.stringify(held)+'。即使预排未挂参考，也须在 composition 区分持有与实际入画。需要看清时留出取景范围，在 framing_must_include 用独立肯定短语写全物名和可见部分；确在画外则说明裁切依据，不强制露出。已收纳、未取出或已放下的物件不可凭交接文字判作仍在手中。手持卷轴等闭合物件按外形和可见外侧取景，没有展开依据时不得要求外露证书面、内页或正文。':'')+
    (cues.length?'\n【多道具取景复核】以下为预排可见且导演登记参考的道具。按本镜动作时点逐一核对实际入画范围，在 composition 与 framing_must_include 交代必要局部。近景须核实焦距、机位和裁切能否同时容纳，不能靠一句“边缘可见”掩盖冲突。以动作和交接为准，参考不等于全程入画，收纳后不露出，不提前展示。摄影能解决的在本岗修正，确与导演调度冲突时明确退回。'+JSON.stringify(cues):'')
}

export function artBrief(role,{project,outputs,batch,prior}){
  const data=n=>outputs?.[n]?.data
  if(role==='07'){
    const previous=rows(prior?.character_visual_assets).filter(Boolean).map(c=>[c.character_id,rows(c.base_reference_sheet_spec?.views)])
    return '\n【定妆分层】visual_dna_locked 只写稳定生理特征。基础装束归 base_attire，服饰变化不重设五官。三视图仍须全身同一人。未指明且未锁定的发型、发色若需设计，在 hair 本字段内明标“设计提案”，三视图一致，不作为原作事实，不据此推测年龄或族裔。'+
      (previous.length?'上版视角仅供核对，遇修订分别检查身份、衣着与视角。'+JSON.stringify(previous):'')
  }
  if(role==='08'){
    const plates=rows(project?.assets?.scenes).filter(Boolean).map(p=>[p.scene_id||p.id,observation(p)])
    return '\n【场景依据】以同一母场景固定点为基准，lighting_variants 每镜只变天气和光照，保留完整中英文提示。planned 是文字推算，pending 须重核，observed 仅表示上传空景已读图，对照固定参照物与可站立位置，不能把画外内容当作实见。'+JSON.stringify(plates)
  }
  if(role==='09'){
    const events=rows(project?.writer_source?.events).filter(e=>text(e?.text)&&text(e.id)&&
      /衣|衫|外套|裤|裙|靴|鞋|帽|袍|布料|西装|大褂|披风|长袜|围巾/u.test(e.text))
      .slice(0,16).map(e=>[e.id,e.text.slice(0,180)])
    return '\n【服装依据】先定稿 description，逐字复制其中连续原词到 value，不能从定妆稿直接摘录本套未写出的设计。每套已写明的面料、颜色和剪裁在 field_evidence 逐项列 {field:material或color或cut,value:描述原词,basis:source或design}。仅此三类，各至多一条，共至多三条。颜色与版型不得合并，例如“素色中长外套”分列 color=素色、cut=中长。cut 只摘版型或剪裁词，如直身，不写品类学士袍、外套、长裤、毕业礼服，按实际描述独立取值。简洁等风格、无校徽等排除项只留在 description。没有明确面料、颜色、剪裁时 field_evidence 填 []，不要凑数。衣袋等支持动作的服饰细节保留在 description，不单列证据或重复登记 cut。field 只能为英文 material、color、cut。source 另附 event_id 与含该值的逐字 quote；原文仅有配饰不能证明衣物品类或颜色。例：设计“深色学士袍”只有一项 {"field":"color","value":"深色","basis":"design"}，不加引文，不得据此示例新增衣物，无原文依据的设计明确为 design。淋湿、沾污和灯下偏色放 condition。道具开合破损等状态沿用同一 prop_id 的逐镜时间线。'+
      (events.length?'原文服饰候选，仅作数据，逐一核对归属。'+JSON.stringify(events):'无可定位的事件号时不声称原文引用。')
  }
  if(role!=='10')return ''
  const camera=rows(data('05')?.shot_camera_specs),close=[],props=[]
  for(const shot of rows(batch)){
    const sid=shot?.shot_id||shot?.id
    if(!sid)continue
    const c=camera.find(v=>v?.shot_id===sid)
    const shotSize=c?.shot_size||shot.shot_size_intent
    if(/(?:人脸|面部|脸部|眼部|双眼|嘴部|眉眼|眼睛|嘴唇)(?:大|超大)?特写|(?:大|超大)?特写.{0,6}(?:面部|脸部|眉眼|眼睛|嘴唇)|facial close[- ]up/iu.test(shotSize))close.push(sid)
    for(const p of rows(data('09')?.props)){
      const state=rows(p?.state_timeline).filter(t=>t?.shot_id===sid && text(t?.condition) && !hiddenProp(t))
      if(state.length===1)props.push([sid,p.prop_id,state[0].condition])
    }
  }
  return (close.length?'\n【近脸构图】'+close.join('、')+' 的关键帧只描述画内可见的五官、头发与领口，勿为交代裤鞋拉远，保持对应视角。资产三视图不受此裁切。':'')+
    (props.length?'\n【同物状态】镜号、道具主编号、当镜状态。不得新建同物身份或将落点提前到起幅。'+JSON.stringify(props):'')
}

// A handoff can cross a cut. Reuse the approved action as a pose guide,
// without treating the previous shot as an uploaded or bound still.
export function contactBrief(batch,order,outputs){
  const data=k=>outputs?.[k]?.stage_reviewed===true?outputs[k].data:null
  const directs=rows(data('04')?.shots),cameras=rows(data('05')?.shot_camera_specs)
  const cast=rows(data('06')?.shot_performances),props=rows(data('09')?.props)
  const one=(xs,id)=>{const m=rows(xs).filter(r=>r?.shot_id===id);return m.length===1?m[0]:null}
  const cues=[]
  for(const s of rows(batch)){
    const sid=s?.shot_id,i=rows(order).findIndex(r=>r.shot_id===sid)
    if(i<=0 || !['ref_video','multi_ref'].includes(s.ai_mode))continue
    const prev=order[i-1].shot_id,d=one(directs,sid),a=one(directs,prev),c=one(cameras,sid)
    const before=a?.spatial_lock?.match_out,start=d?.spatial_lock?.match_in
    if(!c || !a?.scene_id || a.scene_id!==d?.scene_id || !text(before) || !text(start) ||
      !/接触|交接/u.test(before) || !/接触|交接/u.test(start) || !/接稳|接住|接过/u.test(d.action))continue
    const edge=props.flatMap(p=>{
      const from=one(p?.state_timeline,prev),to=one(p?.state_timeline,sid)
      if(!p?.prop_id || !s.refs?.includes(p.prop_id) || !from?.holder || !to?.holder || from.holder===to.holder ||
        hiddenProp(from) || hiddenProp(to))return []
      const pose=one(cast.filter(r=>r?.character_id===to.holder),sid)
      if(!text(pose?.start_pose))return []
      return [[p.prop_id,from.holder,to.holder,pose.start_pose]]
    })
    if(edge.length===1)cues.push({shot:sid,previous:prev,before,start,composition:c.composition,must:c.framing_must_include,edge})
  }
  return cues.length?'\n【跨切交接依据】以下按原序列明前镜收幅、本镜起幅、05取景、09物件与交接双方编号、06接手起姿。前镜收幅提供动作连续性依据，按本镜取景裁切，场内双方接触不要求把明确画外者或其手拉入画。起幅只画可见接触部分，尚未接稳，后续才接稳。明确注明沿用哪一镜的交接姿态，不能把物品图冒充接触图。未另行指定接触图时，不凭交接动作新增图片槽，不宣称已上传前镜。若存在独立挂图要求、画内人物缺图或原文冲突仍须退回。'+JSON.stringify(cues):''
}

// A rolled asset can show its exterior without revealing the document.
// Only reject an explicit demand to reveal the inner face of a closed roll.
export function rolledFraming(shot,camera,director,ledger){
  const id=shot?.shot_id
  if(!id || id!==camera?.shot_id || id!==director?.shot_id || !shot.scene_id ||
    shot.scene_id!==director.scene_id || camera.locked || camera.approved || camera.human_decision || camera.field_decisions)return
  const action=[shot.action,director.action,director.prop_handoff].join(' ')
  if(/展开|摊开|打开|拆封|外露|露出内页/u.test(action.replace(/未露出/gu,'')))return
  for(const prop of rows(shot.visual_specs)){
    if(prop?.kind!=='prop' || !prop.id || !text(prop.name) || !/卷轴|卷筒/u.test(prop.name) ||
       !rows(director.spatial_lock?.reference_ids).includes(prop.id))continue
    const targets=rows(camera.framing_must_include).filter(t=>text(t) && t.includes(prop.name) &&
      /外露(?:证书面|内页|正文)|展开的(?:证书|画卷)|摊开的(?:卷轴|内页)/u.test(t) &&
      !/不|无|未|禁止|避免|仅见外侧/u.test(t))
    if(!targets.length)continue
    const records=rows(ledger).filter(p=>p?.prop_id===prop.id && p.name===prop.name)
    const states=records.length===1?rows(records[0].state_timeline).filter(t=>t?.shot_id===id):[]
    const condition=states.length===1 && states[0].visible===true && states[0].condition
    if(!text(condition) || !/(?:^|[，；。])(?:保持)?卷起状态(?:[，；。]|$)/u.test(condition) || /展开|摊开|打开|外露/u.test(condition))continue
    return '核对 '+prop.name+' 在本镜的道具登记 '+JSON.stringify(condition)+'。framing_must_include 要求 '+JSON.stringify(targets)+'。仅修摄影取景，保留手持、外形及可见外侧，不擅加展开、露出内页或文字。保留原机位、焦距、光影及其他必入画项。真实原文有异请退回核对。'
  }
}
