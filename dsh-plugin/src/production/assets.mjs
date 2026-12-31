import {banknoteMention} from './oii-evidence.mjs'
import {assetSheet} from '../storyboard/asset-sheet.mjs'
import {capabilityFor} from '../storyboard/vendor-capabilities.mjs'
import {scriptCounts} from '../prop-counts.mjs'

export const overShoulder=clip=>/^(?:反打[\s/·-]*)?(?:OTS|过肩(?:镜头)?)(?:[\s/·-]*反打)?$/iu.test(String(clip.camera||'').trim())
const list = x => Array.isArray(x) ? x : []
const unique = xs => [...new Set(xs.filter(Boolean))]
const mapById = rows => new Map(list(rows).map(r=>[r.id,r]))
const bodyDetail = /赤脚|泥脚|光脚|脚部|足部|手部|双手|眼部|面部|泪痕|眼泪|手指|脚踝|脚背|脚趾|手背|局部特写/u
const feet = /赤脚|泥脚|光脚|脚部|足部|脚踝|脚背|脚趾|光着.{0,5}脚/u
const shoes = /穿[好上]?[^，。；]{0,8}鞋|套进[^，。；]{0,8}鞋|套入[^，。；]{0,8}鞋|系好?鞋带|鞋帮/u
const container = /麻袋|编织袋|尿素袋|布袋|背包|箱子|木箱|宝箱|盒子|礼盒|信封/u
const opening = /(?:解开|松开|打开|扒开|掀开|拆开|敞开|开启|拉开).{0,14}(?:麻绳|绳结|袋|箱|盒|封口|拉链|信封)|(?:袋口|箱盖|盒盖).{0,4}(?:解开|打开|扒开|敞开)/u
const money = /纸币|人民币|百元|钞票|钞|现金/u
const pail = /提桶|保温桶|铝桶|饭桶/u
const packet = /红纸包|纸红包|红包|纸包/u
const bowls = /碗/u
const doorLabels = {closed:'闭合',ajar:'窄缝微开',open:'敞开'}
const doorView = (asset,layout,state) => `${asset.name}，无人空镜。${layout}。起幅门扇${doorLabels[state]}。门框、墙面、材质及光源方位沿用场景母图。`
const stripSpeech = s => String(s || '').replace(/“[^”]*”|「[^」]*」|"[^"\n]*"/gu,'')
const aliasesFor = row => unique([row.name,...list(row.aliases),...row.name.split(/[（(）)]/u),
  ...(row.name.match(/小女孩|小男孩|大叔|阿姨|姐姐|弟弟|外婆|自行车|白鞋|麻袋|编织袋|打包盒|烤鸡翅|母亲|女儿/gu)||[]),
  ...(row.name.includes('小女孩') ? ['女孩'] : []),...(row.name.includes('小男孩') ? ['男孩'] : []),
  ...(row.name.includes('打包盒') ? ['饭盒','保鲜盒'] : [])])
const mentions = (asset,text) => asset.aliases.some(a=>(a.length>=2 || a===asset.name) && text.includes(a))
const amounts = /([零一二两三四五六七八九十]{1,3}|\d+)\s*([只张辆双件台部个本支把枚盒袋条])/gu
function countOf(row, text) {
  for (const match of text.matchAll(amounts)) {
    const [label,number,unit]=match
    const tail=text.slice(match.index+label.length)
    const noun=row.name.replace(/^[零一二两三四五六七八九十\d]+[只张辆双件台部个本支把枚盒袋条]/u,'')
    const item=tail.split(/[。；，、]/u)[0].slice(0,24)
    const countedObject = (row.bowls && unit==='只' && /^[^只双张个件把]{0,16}碗/u.test(item)) ||
      (row.pail && ['个','只'].includes(unit) && /^[^只双张个件把]{0,20}(?:提桶|铝桶|饭桶|保温桶)/u.test(item))
    // A paper packet is a single folded sheet, not a stack of counted notes.
    if (row.packet && unit==='张' && !/^(?:信纸|纸包|红纸)/u.test(item)) continue
    const qualified=(unit==='双' && /鞋/u.test(row.name) && /鞋/u.test(item)) || (unit==='辆' && /自行车/u.test(row.name) && /自行车/u.test(item)) || (unit==='个' && /编织袋/u.test(row.name) && /编织袋/u.test(item))
    if (!countedObject && !qualified && !(noun && tail.startsWith(noun)) && !row.aliases.some(a=>tail.startsWith(a)) && !(row.cash && unit==='张' && /^(?:红色|崭新|的|红|百元|一百元|100元)*(?:票子|钞|大钞|人民币|纸币|百元)/u.test(tail))) continue
    const quantity=scriptCounts(`${number}${unit}物品`,[{name:'物品'}]).initial.get('物品')
    if (quantity!=null) return {quantity,unit}
  }
  return {}
}

// Register only evidenced assets. Reuse the production three-view compiler;
// details, states, composition plates and first frames are not additional props.
function inventory(source,issue) {
  const rows=new Map()
  for (const kind of ['character','scene','prop']) for (const raw of list(source[kind+'s'])) {
    if (!raw?.id || !raw.name || rows.has(raw.id)) {issue('error',`资产缺少名称、编号或编号重复：${raw?.id || raw?.name || '未知'}`);continue}
    const detail=kind==='prop' && (raw.kind==='detail' || bodyDetail.test(raw.name) && !/鞋|手套|戒指|手表|项链/u.test(raw.name))
    const row={id:raw.id,name:raw.name,kind:detail?'detail':kind,aliases:aliasesFor(raw),line:raw.line}
    if (detail) {
      const actors=[...rows.values()].filter(a=>a.kind==='character')
      const matches=actors.filter(a=>a.id===raw.parentId || mentions(a,row.name) || (!raw.parentId && feet.test(row.name) && feet.test(source.characters.find(x=>x.id===a.id)?.text)))
      row.parentId=raw.parentId || (matches.length===1?matches[0].id:actors.length===1?actors[0].id:null)
      row.prompt=`${row.name}局部特写，继承所属人物的外观与当前状态。${raw.text || ''}`
      if (!row.parentId || !actors.some(a=>a.id===row.parentId)) issue('warning',`${row.name}：需确认人物局部所属身份`)
    } else {
      // A prop reference can be a still of an interaction, not an isolated
      // object sheet. Do not inject the photographed hand into a prop view.
      const interaction=kind==='prop' && /双手|一只手|赤脚|手握|握着|攥着|纹身.{0,5}手|入镜/u.test(raw.text)
      let description=interaction?raw.name:raw.text || raw.name
      if (kind==='prop' && packet.test(raw.name)) {
        // The master is usable before the reveal. Its title and aliases must
        // not inject the contents into an earlier video via reference labels.
        row.name=raw.name.split(/与|内含|装有|和一/u)[0]
        row.aliases=unique([row.name,'纸包',...(row.name.includes('红')?['红纸包','红包']:[]),...row.aliases.filter(a=>!money.test(a) && !/零钱/u.test(a))])
        description=`${row.name}，沿用原稿纸张与折痕，内物不可见。`
      }
      const sheet=assetSheet(kind,{...raw,prompt:description,prompt_en:raw.prompt_en})
      Object.assign(row,sheet.prompts)
      if (kind==='character') row.anchors=unique([...list(raw.anchors),...String(raw.text || '').split(/[，。；]/u).filter(t=>/头发|短发|长发|发髻|马尾|纹身|花臂|棉袄|穿着|身穿/u.test(t))]).slice(0,6)
      if (kind==='prop') {
        row.packet=packet.test(row.name)
        row.pail=pail.test(row.name)
        row.bowls=bowls.test(row.name)
        if(row.pail) row.aliases=unique([...row.aliases,'提桶','铝桶','保温桶','桶盖','饭桶'])
        if(row.bowls) row.aliases=unique([...row.aliases,'瓷碗','青花碗','面碗','大碗',...(row.name.includes('面')?['长寿面','宽面','面条']:[])])
        row.cash=money.test(row.name)
        row.container=container.test(row.name)
        if (row.cash) row.aliases=unique([...row.aliases,'纸币','红票子','百元','钞票','大钞'])
        if (/麻袋|编织袋|尿素袋/u.test(row.name)) row.aliases=unique([...row.aliases,'麻袋','编织袋','袋口','尿素袋'])
        const count=countOf(row,`${row.name}。${raw.text || ''}`)
        row.quantity=raw.quantity ?? count.quantity ?? null
        row.unit=raw.unit || count.unit || ''
        // A two-bowl arrangement is one grouped reference, not a single
        // bowl repeated as two standalone props or multiplied by the views.
        if (row.bowls && row.quantity>1) row.prompt=row.prompt.replace('单件道具三视图', '成组道具三视图').replace('每格仅同一物件',`每格均为同一组${row.quantity}只碗，不增减`)
        else if(source.scriptScenes && !source.episodes && raw.quantity && (raw.quantity>1 || raw.unit==='双')){
          row.prompt=row.prompt.replace('单件道具三视图','成组道具三视图').replace('每格仅同一物件','每格均为同一组'+raw.quantity+raw.unit+row.name+'，不增减')
        }
        if (raw.quantity!=null && (!Number.isSafeInteger(raw.quantity) || raw.quantity<0 || (count.quantity!=null && count.quantity!==raw.quantity))) issue('error',`${row.name}：资产数量不合法或与原文冲突`)
      }
    }
    rows.set(row.id,row)
  }
  for (const d of list(source.dialogues)) {
    const actor=rows.get(d.characterId)
    if (actor?.kind==='character' && d.speaker) actor.aliases=unique([...actor.aliases,d.speaker])
  }
  return rows
}

function actorIn(text,actors) {
  const found=actors.filter(a=>mentions(a,text))
  return found.length===1 ? found[0] : null
}

// Inferred holders change only on positive physical cues, never a quoted offer,
// refusal, a camera cut or another person's simultaneous contact.
function holderAfter(row, text, actors, speaker) {
  const verb=/(?:接过|接住|攥住|攥紧|握住|抱起|抱进|抓紧|提着|提起|拿起|掏出|取出|拿出|抽出|拎出|捧出|拖着|拎着|拎起|捧着|推着|推出|持有|手持|装好)/gu
  let owner=null
  for (const m of text.matchAll(verb)) {
    const last=text.slice(0,m.index).split(/[；。]/u).at(-1)
    if (/(?:没有|未|不肯|拒绝|不敢|没能|尚未|不)$/u.test(last)) continue
    const clause=text.slice(m.index).split(/[；。]/u)[0]
    // The location in 从箱里取出饭盒 is not the object being lifted.
    // Ignore it for subsequent verbs in the same sentence as well, without
    // erasing a prior grip or a later, explicit pickup of the container.
    const origin=/[从自][^，,。；]{1,24}?(?:里面|里|内|中)(?=(?:轻轻|小心地|缓缓)?(?:取出|掏出|拿出|抽出|拎出|捧出))/gu
    const before=text.slice(0,m.index+m[0].length).split(/[；。]/u).at(-1).replace(origin,'').slice(0,-m[0].length)
    const object=clause.replace(origin,'')
    if (!mentions(row,object) && !(row.cash && /(?:红票|钱|\d+元|百元)/u.test(object)) && !mentions(row,before.slice(-12))) continue
    // In "甲朝拎着包的乙喊", the relative clause modifies 乙. Never
    // substitute the speaker if the modified actor cannot be identified.
    if(/(?:朝着?|向|对着?|冲着?|看着|望着)$/u.test(last) && /着$/u.test(m[0])){
      const part=clause.split(/[，,]/u)[0]
      const candidates=actors.filter(a=>a.aliases.some(n=>n.length>=2 && part.includes('的'+n) &&
        mentions(row,part.slice(0,part.indexOf('的'+n)))))
      if(candidates.length===1)owner=candidates[0]
      continue
    }
    // "从乙手里" describes the origin. The preceding subject receives it.
    if(/^接/u.test(m[0])){
      const origin=last.match(/从([^，,；。]{1,20}?)手(?:中|里|上)(?:轻轻|缓缓|小心地)?$/u)
      if(origin){
        const from=actorIn(origin[1],actors),subject=last.slice(0,origin.index)
        const to=actorIn(subject,actors)
        if(from && to && from!==to && !/(?:拒绝|尚未|没有|不肯|不敢|没能|未|不)[，,]?$/u.test(subject))owner=to
        continue
      }
    }
    owner=actorIn(last.split(/[，,]/u).at(-1),actors) || actorIn(last,actors) || speaker || owner
  }
  return owner
}

export function planAssets(source={},clips=[],options={},continuity=new Map()) {
  const issues=[],timeline=[],bindings=Object.create(null)
  const issue=(severity,message,clipId=null)=>issues.push({severity,message,clipId})
  const assets=inventory(source,issue), base=[...assets.values()]
  const actors=base.filter(a=>a.kind==='character'), props=base.filter(a=>a.kind==='prop')
  // Strip a single explicit classifier, never arbitrary suffixes or
  // descriptive adjectives. A competing registered name wins over inference.
  for(const prop of props){
    const noun=prop.name.match(/^(?:最后|第|这|那)?(?:一|两|[二三四五六七八九十]|[1-9]\d?)[枝支只件枚个张把本朵条辆双盏块幅封]([\p{Script=Han}]{2,12})$/u)?.[1]
    if(!noun || /[与和及的]|内含|装有/u.test(noun) || prop.aliases.includes(noun))continue
    if(!base.some(other=>other!==prop && other.aliases.some(name=>name.includes(noun))))prop.aliases.push(noun)
  }
  const cash=props.filter(a=>a.cash)
  const places=base.filter(a=>a.kind==='scene')
  const gateLayouts=new Map()
  for (const clip of list(clips)) {
    const {sceneId,layout,doorState}=clip?.spatial || {}
    if(!sceneId || typeof layout!=='string' || !layout.trim() || !Object.hasOwn(doorLabels,doorState)) continue
    const scene=places.find(a=>a.id===sceneId)
    if (!scene) continue
    if(!gateLayouts.has(sceneId)) {
      gateLayouts.set(sceneId,layout.trim())
      scene.prompt+=`。${layout.trim()}。母图门扇${doorLabels[doorState]}，各视图保持同一结构。`
      scene.state=doorLabels[doorState]
    }
  }
  const events=mapById(source.events), shots=mapById(source.shots), lines=mapById(source.dialogues)
  const vendor=options.vendor && capabilityFor(options.vendor)
  if (options.vendor && !vendor) issue('error',`未识别视频模型：${options.vendor}`)
  const state=new Map(props.map(a=>{
    const raw=source.props.find(p=>p.id===a.id)
    const initial=raw.state || (a.pail && /桶盖紧闭|盖紧|闭盖|盖好/u.test(raw.text)?'闭盖':'')
    return [a.id,{id:a.id,name:a.name,quantity:a.quantity,unit:a.unit,state:initial,holder:null,holderId:null}]
  }))
  const clothed=new Set()
  const derived=(id,name,kind,prompt,extra)=>{
    if (!assets.has(id)) assets.set(id,{id,name,kind,prompt,aliases:[name],...extra})
    else if (assets.get(id).kind!==kind) issue('error',`衍生资产编号冲突：${id}`)
    return assets.get(id)
  }
  const scenes=list(clips).map(clip=>{
    const eventText=list(clip?.eventIds).map(id=>events.get(id)?.text).filter(Boolean).join('。')
    return stripSpeech(clip?.spatial?.action || clip?.action || eventText)
  })
  const revealable=new Set(props.filter(a=>a.container && scenes.some(t=>opening.test(t) && mentions(a,t))).map(a=>a.id))
  const introductions = new Map(props.map(a=>[a.id,scenes.findIndex(t=>mentions(a,t))]))
  const layouts = new Map(), composites=new Map()
  let lastScene, lastRefs=[]
  for (const [index,clip] of list(clips).entries()) {
    if (!clip?.id || Object.hasOwn(bindings,clip.id)) {issue('error','片段编号缺失或重复',clip?.id);continue}
    const text=scenes[index],changes=[],refs=new Set(),visibleCount=new Map(), frame=shots.get(clip.sourceShotId || clip.masterId)
    const warn=(message)=>issue('warning',message,clip.id), fail=(message)=>issue('error',message,clip.id)
    const dialogue=lines.get(clip.dialogueIds?.[0])
    const speaker=actors.find(a=>a.id===dialogue?.characterId) || actorIn(clip.speaker || dialogue?.speaker || '',actors)
    if (dialogue?.characterId && !actors.some(a=>a.id===dialogue.characterId)) fail(`对白引用未登记人物：${dialogue.characterId}`)
    if (speaker && clip.speaker && !speaker.aliases.includes(clip.speaker) && !mentions(speaker,clip.speaker)) fail(`对白说话人与人物身份不符：${clip.speaker} ≠ ${speaker.name}`)
    const spatial=clip.spatial || {}
    const requested=spatial.lock && !spatial.blocked ? list(spatial.lock.reference_ids) : list(clip.refs).length ? list(clip.refs) : list(frame?.refs)
    const hidden=new Set(list(spatial.offscreenIds))
    const location=places.find(a=>a.id===spatial.sceneId)
    if (spatial.sceneId && !location) fail(`空间引用未登记场景：${spatial.sceneId}`)
    for (const ref of requested) {
      const id=typeof ref==='string'?ref:ref?.id || ref?.asset_id
      const asset=assets.get(id)
      if (!asset) {fail(`未登记参考资产：${id}`);continue}
      if (hidden.has(id)) continue
      if (ref?.name && !asset.aliases.includes(ref.name)) fail(`参考资产 ${id} 身份冲突：${ref.name} ≠ ${asset.name}`)
      // Director references span a whole sequence. An object first introduced
      // by a later action is not evidence of its current visibility.
      if (frame && introductions.get(id)>index) continue
      if (location && asset.kind==='scene' && location.id!==id) continue
      refs.add(id)
    }
    if (location) refs.add(location.id)
    if (speaker && clip.mode!=='voice_over') {
      if (hidden.has(speaker.id)) fail(`画内发声人 ${speaker.name} 被标为画外，请核实声音来源`)
      else refs.add(speaker.id)
    }
    for (const a of base) {
      if (hidden.has(a.id) || (requested.length && a.kind==='character')) continue
      if (location && a.kind==='scene' && a.id!==location.id) continue
      // Do not re-add all denominations through aliases such as “纸币”.
      // Explicit reference IDs are already bound above.
      const note=a.cash && cash.length>1?banknoteMention(a.name,text):null
      if (note ?? (mentions(a,text) || a.cash && /(?:递|接|攥|掏).{0,10}(?:钱|百元|元|红票)/u.test(text))) {
        if (requested.length && !refs.has(a.id) && a.kind==='prop') warn(`原镜挂图清单缺少动作涉及的道具：${a.name}，已关联登记资产，请核对可见性`)
        refs.add(a.id)
      }
    }
    if(clip.continuingActor && !spatial.lock && !requested.length && !hidden.has(clip.continuingActor) &&
      actors.some(a=>a.id===clip.continuingActor))refs.add(clip.continuingActor)
    // Only a split of the very same event may carry an explicit two-person
    // action forward. No inference from the global cast or a nearby scene.
    const previous=clips[index-1]
    // An explicitly marked over-the-shoulder reverse in a two-person
    // exchange includes the listener's shoulder. Never infer the other
    // actor from an unqualified reverse, off-screen voice or scene change.
    if(previous && actors.length===2 && !requested.length && !spatial.lock && !frame && location &&
       !previous.spatial?.lock && previous.spatial?.sceneId===location.id && previous.sceneLine===clip.sceneLine &&
       clip.mode==='on_screen' && previous.mode==='on_screen' && speaker &&
       overShoulder(clip) &&
       !/独自|单人|空镜|画外|离开|出画|空肩|净肩/u.test(text)){
      const other=actors.find(a=>a.id!==speaker.id)
      const prior=list(bindings[previous.id]).filter(b=>b.kind==='character')
      if(other && !hidden.has(other.id) && prior.length===1 && prior[0].id===other.id &&
         actorIn(previous.speaker||'',actors)?.id===other.id){
        refs.add(other.id)
        spatial.people=unique([...list(spatial.people),other.id])
      }
    }
    if(previous && !requested.length && !spatial.lock && !frame && clip.cutPlan?.part>1 &&
      clip.masterId && clip.masterId===previous.masterId && previous.cutPlan?.part===clip.cutPlan.part-1 &&
      list(clip.eventIds).length===1 && previous.eventIds?.length===1 && previous.eventIds[0]===clip.eventIds[0] &&
      !previous.spatial?.lock && !list(previous.refs).length &&
      /^(?:最后|随后|接着|此时|最终)?(?:两人|二人|他们俩|她们俩)(?:共同|一起|同时|合力)(?:托住|抬起|接住|捧住|握住|扶住|拉住|举起|放下|抱住)/u.test(text)){
      const pair=actors.filter(a=>mentions(a,scenes[index-1]) && bindings[previous.id]?.some(b=>b.kind==='character' && b.id===a.id))
      if(pair.length===2 && !pair.some(a=>hidden.has(a.id)) &&
        !actors.some(a=>!pair.includes(a) && (refs.has(a.id)||mentions(a,scenes[index-1])))){
        for(const a of pair)refs.add(a.id)
        spatial.people=unique([...list(spatial.people),...pair.map(a=>a.id)])
      }
    }
    const additions=continuity.get(clip.id)
    if(additions && !spatial.lock){
      for(const row of additions){
        if(hidden.has(row.id) || !assets.has(row.id))continue
        if(row.mentionOnly){
          if(!requested.length && row.id!==speaker?.id && assets.get(row.id).kind==='character' && refs.has(row.visibleId))refs.delete(row.id)
          continue
        }
        refs.add(row.id)
        if(Number.isInteger(row.visibleQuantity) && row.visibleQuantity>0 &&
          row.visibleQuantity===assets.get(row.id).quantity)visibleCount.set(row.id,row.visibleQuantity)
      }
      spatial.people=unique([...list(spatial.people),...additions.filter(r=>refs.has(r.id)&&assets.get(r.id).kind==='character').map(r=>r.id)])
    }
    const family=text.match(/一家([二两三四五六七八九\d])口/u)
    if (family) {
      const size=Number(family[1]) || '零一二三四五六七八九'.indexOf(family[1].replace('两','二'))
      const members=actors.filter(a=>refs.has(a.id) && /爸爸|妈妈|父亲|母亲|大叔|阿姨|丈夫|妻子|儿子|女儿|姐姐|弟弟|哥哥|妹妹|爷爷|奶奶/u.test(a.name))
      if (members.length===size) for (const a of actors) {
        if (!members.includes(a) && !mentions(a,text) && a!==speaker) refs.delete(a.id)
      }
    }
    if (!refs.size && clip.mode==='voice_over') lastRefs.forEach(id=>{if(!hidden.has(id)) refs.add(id)})
    const place=[...refs].find(id=>assets.get(id)?.kind==='scene')
    if (place) lastScene=place
    else if (!refs.size && lastScene && !hidden.has(lastScene)) refs.add(lastScene)
    lastRefs=[...refs]
    const isShoeShot=shoes.test(text) && !/尚未穿|还没穿|拒绝穿|不肯穿|不敢穿|未穿上/u.test(text)
    const visiblePeople=actors.filter(a=>refs.has(a.id))
    for (const a of base.filter(a=>a.kind==='detail' && feet.test(a.name))) {
      if (!a.parentId || !assets.has(a.parentId)) continue
      const person=assets.get(a.parentId)
      const focused=refs.has(a.id) || refs.has(a.parentId) || (!visiblePeople.length && actors.length===1)
      if (!focused) continue
      if (clothed.has(person.id) && !isShoeShot) {
        refs.delete(a.id)
        if (feet.test(text) && !/脱下|脱掉/u.test(text)) fail(`${person.name}已穿鞋，当前片段又出现赤脚，需核对脱鞋事件`)
        if (/脱下|脱掉/u.test(text) && /鞋/u.test(text)) clothed.delete(person.id)
      }
      if (feet.test(text) && !clothed.has(person.id) && !hidden.has(a.id)) refs.add(a.id)
      if (refs.has(a.id) && !hidden.has(a.parentId)) refs.add(a.parentId)
      if (isShoeShot && !clothed.has(person.id)) {
        clothed.add(person.id)
        changes.push({id:person.id,from:'赤脚',to:'穿鞋',reason:'穿鞋动作'})
      }
    }
    const explicitStates=new Map()
    for (const entry of list(clip.propStates || clip.prop_states)) {
      const id=entry?.id || entry?.prop_id
      if (!state.has(id)) fail(`状态引用未登记道具：${id}`)
      else if (explicitStates.has(id)) fail(`同一片段重复登记道具状态：${id}`)
      else explicitStates.set(id,entry)
    }
    for (const p of props) {
      const s=state.get(p.id),before={...s}
      const evidence=explicitStates.get(p.id)
      if (evidence) refs.add(p.id)
      if (!refs.has(p.id)) continue
      const count=countOf(p,clip.sceneLine?text.replace(/\s+/gu,''):text)
      // A close-up of one member of a pair cannot change the ledger unit.
      const partOfPair=s.unit==='双' && ['个','只'].includes(count.unit) && count.quantity<=s.quantity*2 && !/总计|仅剩|只剩|剩下/u.test(text)
      if (evidence?.start_quantity!=null && s.quantity!=null && s.quantity!==evidence.start_quantity) fail(`${p.name}起始数量与上一片段不一致`)
      const oneBowl=p.bowls && s.quantity>1 && count.quantity===1 && !/共|总计|剩下|只剩|总数/u.test(text)
      const total=evidence?.quantity ?? evidence?.end_quantity ?? (oneBowl || partOfPair ? undefined : count.quantity)
      if ((total!=null && !/仅见|可见|其中|特写|局部/u.test(text)) || evidence?.quantity!=null || evidence?.end_quantity!=null) {
        if (!Number.isSafeInteger(total) || total<0 || (s.quantity!=null && total!==s.quantity && !(evidence?.quantity_reason && clip.eventIds?.includes(evidence.event_id)))) fail(`${p.name}数量冲突：${s.quantity ?? '未知'}→${total}，需对应剧情事件及原因`)
        else {s.quantity=total;s.unit=s.unit || count.unit || ''}
      }
      const visible=evidence?.visible_quantity ?? (!partOfPair && /仅见|可见|其中|特写|局部/u.test(text)?count.quantity:null)
      if (visible!=null) {
        if (!Number.isSafeInteger(visible) || visible<0 || s.quantity!=null && visible>s.quantity) fail(`${p.name}可见数量与总数冲突`)
        else visibleCount.set(p.id,visible)
      }
      const owner=holderAfter(p,text,actors,speaker)
      if (evidence && Object.hasOwn(evidence,'holder')) {
        const explicit=actors.find(a=>a.id===evidence.holder || a.aliases.includes(evidence.holder))
        if (evidence.holder && !explicit) fail(`${p.name}持有人未登记：${evidence.holder}`)
        else {s.holderId=explicit?.id || null;s.holder=explicit?.name || null}
      } else if (owner && !(p.bowls && s.quantity>1)) {s.holderId=owner.id;s.holder=owner.name}
      const carried=additions?.find(r=>r.id===p.id && r.continuing && r.previous===clips[index-1]?.id)
      if(carried && !evidence && !spatial.lock && !owner && (!before.holderId || before.holderId===carried.holder) &&
        refs.has(carried.holder) && !hidden.has(carried.holder) && actors.some(a=>a.id===carried.holder)){
        s.holderId=carried.holder;s.holder=assets.get(carried.holder).name
      }
      const release=additions?.find(r=>r.id===p.id && r.release)
      const received=additions?.find(r=>r.id===p.id && r.from && r.holder && !r.release)
      if(received && !evidence && !spatial.lock && !owner && before.holderId===received.from &&
        refs.has(received.holder) && !hidden.has(received.holder) && actors.some(a=>a.id===received.holder)){
        s.holderId=received.holder;s.holder=assets.get(received.holder).name
      }
      if(release && !evidence && !spatial.lock && before.holderId===release.holder){
        s.holderId=null;s.holder=null
      }
      if (p.pail && !evidence && /(?:提上|放到|放上|搁在|放在|放回).{0,8}(?:木桌|桌上|桌面)|桶底落/u.test(text)) {s.holderId=null;s.holder=null}
      if (isShoeShot && /鞋/u.test(p.name) && clothed.size===1) {
        s.holderId=[...clothed][0];s.holder=assets.get(s.holderId).name;s.state='穿着'
      }
      if (evidence?.state) s.state=evidence.state
      if (p.pail || p.packet) {
        const opened=p.pail ? /(?:拧开|揭开|掀开|打开|旋开|取下|掀起)[^；。]{0,10}(?:桶|盖)|桶盖(?:打开|掀起|揭开)/u.test(text)
          : /(?:微开|打开|拆开|展开|掀开).{0,8}纸包|纸包.{0,8}(?:微开|打开|展开)|露出.{0,18}(?:零钱|纸币|钞票)/u.test(text)
        const shut=p.pail ? /盖回|重新盖好|扣好桶盖|合上桶盖/u.test(text) : /重新折好|合上纸包|封好纸包/u.test(text)
        const openLabel=p.pail?'开盖':'微开', closedLabel=p.pail?'闭盖':'封合'
        const positive=opened && !/(?:不要|没有|未|禁止|尚未)(?:拧开|揭开|打开|掀开|展开|露出|拆开)/u.test(text)
        const alreadyOpen=before.state===openLabel
        const folded=p.packet && /折好|折叠|叠得|封合|闭合|折合|封口/u.test(text)
        if (!evidence?.state) s.state=shut?closedLabel:positive?openLabel:folded?closedLabel:before.state
        // Use the same master across changes of grip or holder. The state
        // tracks the end of the action; opening a lid starts with it shut.
        s.variantId=null
        if ((s.state===openLabel && !(p.pail && positive && !alreadyOpen)) || alreadyOpen) {
          const contents=source.props?.find(a=>a.id===p.id)?.name.split(/与|内含|装有|和一/u)[1]
          const detail=p.pail?'沿用桶身、盖子与提手，桶口敞开。':`沿用原折痕${contents?'，露出'+contents+'边角':''}，不新增面额、张数或可读编号。`
          const variant=derived(`${p.id}:open`,`${p.name}（${openLabel}）`,'variant',`以${p.name}母图为准，单幅状态参考。${detail}`,{parentId:p.id,state:openLabel})
          s.variantId=variant.id
        }
      } else if (revealable.has(p.id)) {
        const opened=opening.test(text) && mentions(p,text) && !/(?:不|未|没有|尚未|拒绝)(?:打开|解开|松开|掀开|扒开)/u.test(text)
        const initiallyOpen=before.state==='敞开'
        if (!initiallyOpen && !opened && (/(?:露出|看见|显露|看到).{0,5}(?:袋内|袋里|满袋|盒里|箱内|内容物)/u.test(text) || /敞开|已打开/u.test(evidence?.state))) fail(`${p.name}尚未解封，不能提前展示内容物`)
        s.state=opened || initiallyOpen?'敞开':'封口'
        const phase=initiallyOpen?'open':opened?'opening':'sealed'
        const label=initiallyOpen?'敞开':opened?'解封中':'封口'
        const name=p.name.split(/与|和|内含|装有|[（(]/u)[0]
        const variant=derived(`${p.id}:${phase}`,`${name}（${label}）`,'variant',`${name}，${label}，保持同一材质、颜色和尺寸。${phase==='sealed'?'内部不可见，禁止提前展示内容物。':phase==='opening'?'从封口开始解开，打开后才显露内容物。':'沿用揭示后的内容物。'}`,{parentId:p.id,state:label})
        s.variantId=variant.id
      }
      if (before.state!==s.state || before.holderId!==s.holderId || before.quantity!==s.quantity) changes.push({id:p.id,from:before,to:{...s},reason:evidence?.quantity_reason || release?.action || received?.action || text})
    }
    const states=[...state.values()].map(s=>({...s,name:assets.get(s.variantId)?.name || s.name,visible:refs.has(s.id) && visibleCount.get(s.id)!==0,visibleQuantity:visibleCount.get(s.id) ?? null}))
    for (const id of clothed) states.push({id,name:assets.get(id).name,state:'穿鞋',visible:refs.has(id)})
    const chosen=[...refs].filter(id=>visibleCount.get(id)!==0).map(id=>{
      const start=spatial.doorState, scene=assets.get(id)
      if (id===location?.id && gateLayouts.has(id) && Object.hasOwn(doorLabels,start)) {
        const variant=scene.state===doorLabels[start]?scene:derived(`${id}:${start}`,`${scene.name}（${doorLabels[start]}）`,'scene',doorView(scene,gateLayouts.get(id),start),{parentId:id,state:doorLabels[start]})
        states.push({id,name:scene.name,state:doorLabels[start],endState:doorLabels[spatial.doorEnd] || doorLabels[start],variantId:variant.id,visible:true})
        return variant
      }
      return assets.get(state.get(id)?.variantId || id)
    })
    const people=chosen.filter(a=>a.kind==='character')
    if(clip.sceneLine && !spatial.lock)spatial.people=unique([...people.map(a=>a.id),...(clip.modality==='t2v'?[clip.family?.id]:[])])
    const compose=(kind,componentIds,label)=>{
      const stateKey=JSON.stringify([kind,componentIds.slice().sort(),spatial.layout,spatial.doorState,text])
      if(!composites.has(stateKey)) composites.set(stateKey,derived(`${kind}:${clip.id}:${componentIds.length}`,label,kind,
        `${label}，按本镜构图保持${componentIds.map(id=>assets.get(id).name).join('、')}的身份、站位与状态。${text}`,{clipId:clip.id,componentIds}))
      return composites.get(stateKey)
    }
    const mode=options.modality || clip.modality
    const noImages=mode==='t2v' || (!['start_end','i2v'].includes(mode) && vendor?.max_reference_images===0)
    const pair=mode==='start_end'
    const first=mode==='i2v' || pair || (!mode && !noImages && isShoeShot && (!vendor || vendor.modes.includes('i2v')))
    let selected=chosen
    const framing=`${text} ${spatial.camera || ''}`
    const groupVisible = /同框|并排|围坐|合影|全家|一家|众人|站位|三人|四人|五人/u.test(framing) || !!clip.family && refs.has(clip.family.id) && /相拥|拥抱/u.test(text)
    const close=/特写|单人近景|面部近景|局部|手部/u.test(framing) || clip.mode==='on_screen' || isShoeShot
    // A group reference list describes the whole director shot. Do not infer a
    // wide ensemble layout from a single actor's reaction or a prop insert.
    const ensemble = groupVisible || (!close && (people.every(a=>mentions(a,text)) || clip.mode==null))
    if (people.length>=3 && ensemble && !first && !noImages && (!vendor || chosen.length<vendor.max_reference_images)) {
      const posture=/经过|拦住|站起|路过/u.test(text)?'移动':/围坐|坐在|入座/u.test(text)?'坐姿':/站立|并排/u.test(text)?'站立':'按本组起幅位置'
      const key=JSON.stringify([place || lastScene,spatial.layout || '',people.map(a=>a.id).sort(),posture])
      if (!layouts.has(key)) {
        const group=people.map(a=>a.id)
        const plate=derived(`layout:${layouts.size+1}`,`${people.length}人站位合成图`,'layout',`同一画面内${people.map(a=>a.name).join('、')}，保持站位和人物身份，${posture}。${spatial.layout || (place ? assets.get(place).name : '')}`,{clipId:clip.id,componentIds:group})
        layouts.set(key,plate)
        warn(`需审核${people.length}人站位合成图与人物身份`)
      }
      const plate=layouts.get(key)
      selected=[...chosen,plate]
    }
    if (first) {
      const seq=clip.shotIR?.video?.action_sequence || clip.action_sequence || {}
      const composition=[spatial.camera,spatial.layout,spatial.continuity].filter(Boolean).join('，')
      // Each frame is a separate still task, never an extra reference in the video call.
      selected=(pair?['start','end']:['start']).map(boundary=>{
        const begin=boundary==='start'
        const name=begin?(isShoeShot?'穿鞋接触首帧':'合成首帧'):'合成尾帧'
        const pose=stripSpeech((begin?seq.起势||seq.start:seq.落点||seq.end) || '')
        const state=pose || (begin?'只呈现动作开始前一刻，结果尚未发生':'只呈现动作完成后稳定的落点')+'。动作依据为'+text
        const components=chosen.map(a=>a.id)
        const prompt=[name+'，单幅静态画面',composition,chosen.map(a=>a.name).join('、'),state,'保持场内位置、身份、光线和持物关系，不画动作过程、分屏或拼图'].filter(Boolean).join('。')
        return derived('keyframe:'+clip.id+':'+boundary,name,'keyframe',prompt,{clipId:clip.id,componentIds:components,boundary})
      })
      if(pair && spatial.lock?.cuts?.length) fail('首尾帧对不能跨内部切点，请按摄影方案拆镜')
      warn(pair?'按起幅和落幅分别制作并核验两张静帧，不叠加普通参考图':'首帧须核验，不叠加普通参考图')
    } else if(isShoeShot) warn('穿鞋接触高风险，保持指定模态，需复核手脚接触位置')
    if (noImages) selected=[]
    if (!first && vendor && selected.length>vendor.max_reference_images) {
      const plate=compose('layout',chosen.map(a=>a.id),'合并站位及场景参考')
      selected=[plate]
      warn(`素材超出参考上限 ${vendor.max_reference_images}，改用合成参考图，需复核全部身份`)
    }
    let subject=0
    bindings[clip.id]=selected.map((a,i)=>({id:a.id,name:a.name,kind:a.kind,picture:i+1,...(a.boundary?{boundary:a.boundary}:{}),
      ...(a.kind==='character'?{subject:++subject}:{}),aliases:[...a.aliases],parentId:a.parentId,componentIds:a.componentIds}))
    timeline.push({clipId:clip.id,eventIds:list(clip.eventIds),startSec:clip.startSec,endSec:clip.endSec,states,changes})
  }
  const used=new Map()
  for(const [clipId,refs] of Object.entries(bindings)) for(const ref of refs) {
    // A composite may itself reference state variants. Attribute their parent
    // masters to this clip without adding extra slots to the vendor request.
    const dependencies=new Set([ref.id])
    for(const id of dependencies) {
      const row=assets.get(id)
      if(row?.parentId)dependencies.add(row.parentId)
      for(const part of list(row?.componentIds))dependencies.add(part)
      if(!used.has(id)) used.set(id,new Set())
      used.get(id).add(clipId)
    }
  }
  const masters=new Set(base.filter(a=>a.kind!=='detail').map(a=>a.id))
  for(const row of assets.values()) {
    row.clipIds=[...(used.get(row.id) || [])]
    row.required=masters.has(row.id) || row.clipIds.length>0
    row.usage=masters.has(row.id)?'master':row.required?'required':'optional'
  }
  const optionalAssets=[...assets.values()].filter(row=>!row.required)
  return {assets:[...assets.values()].filter(row=>row.required || options.includeOptionalAssets || row.kind==='detail'),optionalAssets,timeline,issues,bindings}
}
