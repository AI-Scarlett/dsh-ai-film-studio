import {base,canon} from './asset-readback.mjs'
import {auditEvents} from './event-contract.mjs'

const cells=s=>s.trim().slice(1,-1).split('|').map(v=>v.trim())
const table=lines=>lines.filter(s=>s.trim().startsWith('|')).map(cells)
const key=s=>base(canon(s?.match(/(?:CHAR|SCENE|SC|PROP)_\d+[A-Z]?/u)?.[0]))
const name=s=>s.replace(/@?(?:CHAR|SCENE|SC|PROP)_\d+_?/gu,'').replace(/\s+/gu,'')
const dangerous=s=>/(?:拉起|拉好|拉紧|先拉|启动|启用)(?:手刹|驻车制动)(?:(?!松开|解除|放下|停车后重新).){0,135}(?:把车[^。]{0,8}靠|打方向盘|驶向路边|继续行驶)/u.test(s)
function inventory(project,add){
  const cards=new Map()
  for(const line of project.section(7)){
    if(!/^(?:#{3,6} |-\s*@|\|\s*@?(?:CHAR|SC|SCENE|PROP)_)/u.test(line))continue
    const id=key(line)
    if(!id)continue
    const label=line.split(/[｜|]/u).map(x=>x.trim()).filter(Boolean)[1]||line.split('_').at(-1)
    const old=cards.get(id)
    cards.set(id,{label:old?.label||label,aux:old?.aux||/辅助道具|辅助角色|随身物|非核心|依附于|[BC]级|[BC]档/u.test(line)})
  }
  const caps=project.fields['资产上限']?.split('/').map(Number)||[]
  const counted={}
  for(const [i,[prefix,field]] of [['CHAR_','A级角色'],['SCENE_','核心场景'],['PROP_','核心道具']].entries()){
    const declared=(project.fields[field]||'').split(/[、，,]/u).map(key).filter(Boolean)
    const actual=[...cards].filter(([id,x])=>id.startsWith(prefix)&&(!x.aux||declared.includes(id))).map(([id])=>id)
    counted[field]=actual
    if(actual.length>caps[i])add('asset_cap','09',field+'登记 '+actual.length+'，超出 '+caps[i]+'，请核对 '+actual.filter(id=>!declared.includes(id)).join('、')+' 或明确标注辅助归属')
    for(const id of declared)if(actual.length&&!cards.has(id))add('asset_missing','10','项目声明的 '+id+' 未在资产卡找到',null,'review')
  }
  return {cards,counted}
}
const periods=[/清晨|晨光|破晓|黎明|MORNING|DAWN/iu,/黄昏|傍晚|暮色|DUSK|EVENING/iu,/深夜|午夜|NIGHT/iu]
function sceneCheck(script,units,add){
  const scenes=script.split(/^### (?=第.+?场)/mu).filter(s=>/^第/u.test(s))
  for(const c of units)for(const t of c.turns||[]){
    if(!t.text)continue
    const candidates=scenes.filter(s=>s.includes(t.text))
    if(candidates.length!==1)continue
    const title=candidates[0].split('\n')[0]
    const actual=periods.filter(r=>r.test(c.editRecord?.light||''))
    const expected=periods.filter(r=>r.test(title))
    if(actual.length===1&&expected.length===1&&actual[0]!==expected[0]&&
      !/声桥|跨场|画外|闪回/u.test(c.metadata)&&!t.voiceOver)
      add('speech_scene','02',title+' 的对白「'+t.text+'」落到 '+c.editRecord.light,c.id)
  }
}
function states(c,cards,brief,add){
  const prompt=name(c.prompt),action=name(c.phases.map(p=>p.body).join('。'))
  for(const row of c.editRecord?.states||[]){
    if(!row?.after||!row?.before||typeof row.id!=='string'||!row.id.startsWith('PROP_'))continue
    const item=row.id.split('_')[2]||cards.get(key(row.id))?.label||''
    if(item.length<2)continue
    const noun=item.slice(-2)
    const side=row.after.position?.match?.(/([左右])手$/u)?.[1]
    if(side)for(const m of action.matchAll(/([左右])手(?:拎起|拿起|抓住|提起|接住|捡起|握住|举起)([^。；，]{1,20})/gu)){
      if(m[1]!==side&&m[2].includes(noun)&&!/换手|转交|倒手|另只手|转到/u.test(action))
        add('hand_side','06',item+' 台账落在'+side+'手，动作写「'+m[0]+'」',c.id)
    }
    const single=brief.split(/[，。；、]/u).some(s=>/唯一一[件把只张条枚本辆个封袋]/u.test(s)&&s.includes(noun))
    if(single||row.before.count===1&&row.after.count===1){
      for(const m of action.matchAll(/([两二三四五六七八九十]|[2-9]\d*)[件把只张条枚本辆个封袋][^，。；]{0,15}/gu))
        if(m[0].includes(noun))add('prop_count','09',item+' 限定一件，正文写「'+m[0]+'」',c.id)
    }
    const holder=row.after.holder
    if(holder&&holder!=='无'&&holder===row.before.holder){
      for(const [id,x] of cards)if(id.startsWith('CHAR_')&&x.label&&x.label!==holder&&id!==holder&&
        prompt.split(/[。；]/u).some(s=>s.includes(x.label+'，手持')&&s.includes(noun)))
        add('prop_holder','09',item+' 台账始终为 '+holder+'，正文明确由 '+x.label+' 手持',c.id)
    }
  }
}
function inspectShot(c,board,cards,brief,add){
  const p=c.prompt||'',action=c.phases.map(x=>x.body).join('。')
  states(c,cards,brief,add)
  if(dangerous(action))add('movement_order','04','驻车制动在车辆靠边或继续行驶之前，请核对停车顺序',c.id)
  if(/只拍手部|仅拍双手|只见双手/u.test(p)&&/(?:对焦|焦点)[：:]?[^，。；\n]{0,12}(?:眼睛|双眼|眼睑)/u.test(p)&&!/转焦|移焦|摇至|抬镜/u.test(p))
    add('focus_outside','05','手部限定构图的焦点落在眼睛',c.id)
  if(/驾驶|开车|驶入/u.test(board)&&/方向盘|驾驶座/u.test(p)&&/站立/u.test(p)&&!/站起|起身/u.test(p))
    add('driver_posture','04','核对驾驶者站姿与驾驶动作是否属于同一人',c.id,'review')
  for(const [label,re] of [['光圈',/f\s*\/\s*(\d+(?:\.\d+)?)/giu],['色温',/(\d{4,5})\s*K/giu]]){
    const values=text=>new Set([...text.matchAll(re)].map(m=>Number(m[1])))
    const a=values(c.metadata),b=values(p)
    if(a.size===1&&b.size===1&&![...a].some(v=>b.has(v))&&!/渐变|调整光圈|色温变化/u.test(p))
      add('optics_conflict','05',label+' 摄影记录 '+[...a]+' 与正文 '+[...b]+' 冲突',c.id)
  }
  for(const [id,x] of cards)if(id.startsWith('CHAR_')&&x.label){
    const who=x.label
    if(p.includes(who+'，手持')&&[board,action].some(s=>s.split(/[。；]/u).some(v=>v.includes(who)&&/双手捂脸|双手抱头|两手捂脸/u.test(v))))
      add('hands_full','06',who+' 双手已占用，同时声明手持道具',c.id)
    for(const m of board.matchAll(/([\p{Script=Han}]{1,6})扶[着住]?([^，。；]{2})/gu)){
      if(!m[1].endsWith(who))continue
      for(const [ref,y] of cards)if(ref.startsWith('CHAR_')&&y.label!==who&&action.split(/[，。；]/u).some(s=>s.includes(y.label)&&s.includes('扶')&&s.includes(m[2])))
        add('actor_changed','11',board.slice(0,70)+'，分段动作改由 '+y.label+' 扶'+m[2],c.id)
    }
  }
}
function productionNotes(project,units,post,add){
  const lights=new Map()
  for(const c of units){
    const tag=c.editRecord?.light
    if(!tag||/调光依据|灯光变化依据|光向变化依据|色温变化|白平衡调整|lighting_change/u.test(c.metadata))continue
    const k=c.metadata.match(/色温[：:=]\s*(\d{4,5})K/iu)?.[1]||c.prompt.match(/(\d{4,5})K/iu)?.[1]
    if(!k)continue
    if(!lights.has(tag))lights.set(tag,new Map())
    const map=lights.get(tag)
    if(!map.has(k))map.set(k,c.id)
  }
  for(const [tag,map] of lights)if(map.size>1){
    add('temperature_change','05',tag+' 同灯态有多组色温 '+[...map].map(([k,id])=>id+' '+k+'K').join('、')+'，请核对实际光源或白平衡变化',null,'review')
  }
  for(const m of post.matchAll(/(U\d+)\s*(?:至|到|→|[-–])\s*(U\d+)[^。\n]{0,15}?(\d+(?:\.\d+)?)\s*秒[^。\n]{0,5}叠化/gu)){
    const a=units.find(u=>u.id===m[1]),b=units.find(u=>u.id===m[2])
    if(!a||!b)continue
    const tail=a.editRecord.takes?.at(-1)?.[1],head=b.editRecord.takes?.[0]?.[0]
    if((a.durationSec-tail)+head+(a.endSec-b.startSec)<Number(m[3])-.0001)
      add('edit_handles','04',m[1]+' 至 '+m[2]+' 叠化 '+m[3]+' 秒缺取用余量，请补素材或重算成片',m[1],'review')
  }
  const f=project.fields
  if(f.画幅==='9:16'&&/单幅横向|横版构图|横屏构图/u.test(project.section(7).join('\n')))
    add('asset_aspect','10','竖屏任务使用横向素材，请核对裁切安全区',null,'review')
  if(/新闻|报道|引自|https?:/u.test(f.故事来源)&&!/改编|创作|虚构|设定|化名|另拟/u.test(f.改编边界))
    add('provenance','00','引用报道需分列已核事实、用户设定与创作补充',null,'review')
  const voice=units.filter(c=>new Set(c.turns?.map(t=>t.speaker)).size>1)
  if(voice.length&&/(?:全片|全部|每镜|每单元)[^。\n]{0,12}(?:单一声源|单人发声|单声源)/u.test(post))
    add('voice_owners','11','单声源声明与同镜多位发言人不符 '+voice.map(c=>c.id).join('、'))
}
export function auditStages(project,clips,task,original){
  const issues=[],section=n=>project.section(n).join('\n')
  const add=(code,role,message,unit,severity='blocker')=>issues.push({code,role,message,unit,severity})
  const script=section(4),post=section(9),brief=[project.fields['改编边界'],section(1),script].join('\n')
  const {cards,counted}=inventory(project,add)
  const units=clips.filter(c=>!c.postOnly)
  const board=new Map(table(project.section(6)).map(r=>[r[0],r[4]||'']))
  productionNotes(project,units,post,add)
  const story=Object.values(project.bible?.five_act_narrative||{}).join('\n')
  const events=auditEvents({events:task?.events,clips,script,story,beats:section(3),board:section(6),post,source:[project.fields['改编边界'],section(1).split('###')[0],typeof original==='string'?original:''].join('\n')})
  issues.push(...events.issues)
  if(dangerous(script))add('movement_script','02','剧本先拉驻车制动再靠边，需在剧本和分镜同时修正')
  sceneCheck(script,units,add)
  for(const row of table(project.section(2)))if(row[1]==='PASS'&&/缺少行动|全由口头解释|完全靠对白|明显违反|预算超限|存在安全隐患/u.test(row[3]))
    add('gate_contradiction','00',row[0]+' 判为通过，说明却写「'+row[3].slice(0,50)+'」')
  for(const c of units)inspectShot(c,board.get(c.id)||'',cards,brief,add)
  const claims=section(11)
  if(/(?:已实投成功|渠道已通过|实投通过|已获平台批准)/u.test(claims))
    add('provider_claim','12','渠道结果仅有自述，需核验请求与返回凭证',null,'review')
  if(issues.length&&/(?:issues?\s*[:：=]?\s*0\b|评分\s*[:：=]?\s*99|全部通过|零问题)/iu.test(claims))
    add('review_conflict','12','交付结论与当前回读发现冲突，旧评分不可沿用',null,'review')
  const reviewRows=table(project.section(5)).filter(r=>/^U\d+$/u.test(r[0]))
  const quoted=units.filter(c=>reviewRows.some(r=>r[0]===c.id&&[...r.join('').matchAll(/「([^」]+)」/gu)].some(m=>c.prompt.includes(m[1])))).length
  return {events,inventory:counted,review:{quoted,units:units.length,judgement:'unverified',independent:'unverified'},issues}
}
