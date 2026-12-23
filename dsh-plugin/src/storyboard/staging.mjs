// Editorial priors in milliseconds, not vendor guarantees. The motion of the
// performer, the camera and the voice have separate clocks. A new object
// state, support position or destination is a beat; a blink is not a cut.
const costs = [
  ['travel',2200,/推着|推出|走(?=(?:了|约|大约)?\d)|跑(?=(?:了|约|大约)?\d)|找到(?=[^，。；！？,;]{0,12}(?:门前|门口|门边|门外|楼下|街口)(?:[，。；！？,;]|$))|(?:匆匆|快步|疾步|急步|缓步)(?:地)?(?:经过|路过)|飞奔|奔向|追出|走向|走进|走出|走开|走到|走去|走上|走过|跑过|跑向|跑到|跑出|跑去|冲到|冲出|冲进|上前|退后|后退|跨过|迈入|穿过|追上|并肩走|行走中|一边走|边走(?=边)/],
  ['posture',1500,/站起身?|起身|半蹲|下蹲|蹲下|坐下|坐上|弯下?腰|跪下|爬起|摔倒|躺下|躺倒|转过身|转身|鞠躬/],
  ['exchange',2400,/递给|递出|递到|递向|递过|交给|交到|接过|接住|交接|塞给|抱起|扶起|相拥|拥抱|揽住|搂进/],
  ['precision',2700,/解开|套进|系好|系上|拧开|穿上|穿衣|扒[开出]|拉开拉链|拉上拉链|翻找|拆开|扣上|画出|写下/],
  ['mouth',1600,/呕吐(?!物)|吐在(?=[^，。；]{0,10}(?:地|门|路|脚|鞋|身|盆|桶|袋))|咀嚼|吞咽|咽下(?!委屈|苦涩|怒火)|咬下(?!唇)|喝下|喝了?一(?:大|小)?口/],
  ['prop',1500,/取出|掏出|抽出|拿出|拿起|抄起|去捡|捡起|拾起|捡拾|捧起|提起|举起|举机|举至|举到|端起|放下|放回|放进|放在|放到|收起|(?<!舒)展开|甩出|甩在|甩到|抛出|扔下|摔下|推开|拉开|打开|关上|关门|开门|牵住|拦住|夹起|拔出|拍下|按住|扶住|轻磕|碾过|拉过|一插|一扛/],
  ['gesture',1000,/擦去|擦掉|轻擦|擦干|抹去|拭去|擦泪|抹泪|扭过头|抹了?下(?=眼角|眼泪)|按下快门|揉了揉|递近|推了推|转头|回头|挥手|伸手|伸出|指向|张开双臂|抬起[左右双]?手|一拍/],
]
const verbs=new RegExp(costs.map(([, ,p])=>'('+p.source+')').join('|'),'gu')
const masked=s=>s.replace(/“[^”]*”|「[^」]*」|‘[^’]*’|"[^"]*"/gu,t=>' '.repeat(t.length))
const repeated=/一([个件根枚张只颗])一?\1|逐[个件根枚张只颗]|一遍遍|反复/u
const reaction=/泪|笑|震惊|惊讶|愣住|僵住|怔住|错愕|凝视|眼神|瞳孔|哽咽|迟疑|犹豫/u
const detail=/手部|手指|脚部|贴地|微距|道具特写/u
export const detailOnly=framing=>/(?:手部|双手|指尖|脚部|鞋底|贴地|道具|物件|物品|局部)(?:大|极|超)?(?:特写|近景)|微距特写/u.test(framing) &&
  !/脸|面部|口型|嘴|上摇|抬升|跟随|一镜到底/u.test(framing)
const protectedWork=b=>['exchange','precision'].includes(b.kind)
const sec=ms=>ms/1000
const trim=s=>s.replace(/^[，,。；;、\s]+|[，,。；;、\s]+$/gu,'')
export const actionLimit=seconds=>seconds<4?1:seconds<6?2:3
const quotaMs=count=>count>=3?6000:count===2?4000:0

// Keep source offsets, including when a sentence has no punctuation. A
// preparatory reach and its grasp, or both sides of a handover, share a goal.
export function physicalBeats(value,expression='',evidence=[]){
  const text=masked(String(value||'')),out=[]
  let last=0,boundary=0
  for(const m of text.matchAll(verbs)){
    const verb=m[0],at=m.index
    const gap=text.slice(last,at)
    for(const sep of gap.matchAll(/[，,。；;、！？\n]|随后|然后|接着|再(?=[^次])/gu)){
      boundary=last+sep.index+(sep[0].length===1 && sep[0]!=='再'?1:0)
    }
    last=at+verb.length
    const before=text.slice(Math.max(boundary,at-22),at)
    const next=text.slice(last,last+15)
    // A musical beat, a change of expression, weight support and a
    // picture of an action are not separate physical destinations.
    if(verb==='边走' && /一$/u.test(before) ||
      verb==='指向' && /(?:镜筒|镜头|镜头轴线|焦点|目光|视线|方向|箭头|指针|光轴)$/u.test(before) ||
      verb==='提起' && /^(?:过|往事|这件事|此事|话题|从前)/u.test(next) ||
      verb==='一拍' && !/^(?:膝|桌|门|肩|大腿|手|头|胸|后背|椅|栏杆)/u.test(next) ||
      verb==='展开' && /^(?:笑容|笑意|笑脸|眉头|眉眼|神情|对话|讨论)/u.test(next) ||
      verb==='接住' && /^[^，,。；]{0,9}(?:重量|重心|视线|目光|话头|情绪|力道)/u.test(next) ||
      /(?:不|勿|未|禁止|无需|避免)(?:要|用|得|必)?再(?:次)?$/u.test(text.slice(Math.max(0,at-7),at)))continue
    if(/(?:并未|没有|没能|不曾|未曾|不要|不许|不能|禁止|避免|打算|想要|准备|试图|并非|尚未|保持|维持|仍是|仍在|仍然|仍|原地保持|没|未|不|已经|早已|原本|已)(?:再|能|去|要|想|会|敢|曾|继续|主动|真的|把.{1,7}|慢慢|立刻|伸手)*$/u.test(before) ||
      /^(?:旁边|一旁|背景|前景|身后|脚边|一侧)/u.test(before) ||
      /^(?:着|状态|姿势|姿态|时的)/u.test(next) && verb!=='咀嚼' ||
      /^(?:镜头|画面|摄影机).{0,8}$/u.test(before) && /推出|走向|穿过/u.test(verb))continue
    if(/画中|粉笔画|简笔画|照片中|画里的|雕塑|石像/u.test(before) && verb==='张开双臂' ||
      verb==='放下' && /^所有|^(?:傲慢|尊严|成见|心事)/u.test(next) ||
      /^(?:出来|来|去|出去|过来|过后|过)?的/u.test(next) ||
      verb==='咬下' && /^唇/u.test(next))continue
    const [kind,base]=costs[m.slice(1).findIndex(Boolean)]
    let ms=base
    const prev=out.at(-1)
    // Physical process and landing can name the same movement. Require
    // an explicit reference to that movement, not just a repeated verb.
    if(prev?.verb===verb && (/随(?:着|同)?$/u.test(before) ||
      /^(?:落稳|到位|完成|的动作|的姿态)/u.test(next) && !/再|又|重新|第二/u.test(before)))continue
    let start=prev?Math.max(prev.end,boundary):0
    if(prev && start===prev.end){
      const prefix=gap.match(/(?:将|把|向|朝|与|和|随即|并且|并|又|双手|单手|用|从|向前|转而)[^，,；。]{0,22}$/u)
      start=prefix?at-prefix[0].length:at
    }
    const connected=prev && !/[；;。]|随后|然后|接着|再(?:次)?|转而/u.test(gap)
    // A bracing hand can support the other hand's retrieval. Require
    // opposite hands and one continuous operation on the same container.
    if(connected && prev.kind==='travel' && /^(?:一?边走|行走中)$/u.test(verb))continue
    const brace=connected && /扶住|按住/u.test(prev.verb) && /掏出|取出|拿出|抽出/u.test(verb) &&
      /包口|袋口|箱盖|盒盖|抽屉|柜门|拉链/u.test(gap) && /左手.{1,15}右手|右手.{1,15}左手|另一只手/u.test(text.slice(Math.max(prev.start,prev.end-6),at))
    const switchedHand=prev && (/左手$/u.test(prev.verb) && /右手|右掌/u.test(gap) ||
      /右手$/u.test(prev.verb) && /左手|左掌/u.test(gap))
    const reach=connected && !switchedHand && gap.length<=24 && (
      /^(?:伸手|伸出|抬起[左右双]?手|弯下?腰)$/u.test(prev.verb) && (['prop','precision','exchange'].includes(kind) || /指向|鞠躬|擦去|擦掉|擦干|轻擦|抹去|拭去|擦泪|抹泪|抹了?下/u.test(verb)) ||
      prev.verb==='举起' && /手/u.test(gap) && /^递/u.test(verb))
    const incidental=connected && (
      prev.kind==='travel' && kind==='gesture' && /一边|同时|边走边|回头|指向/u.test(gap+verb) ||
      prev.kind==='prop' && verb==='接住' && /左手|右手|另一只手/u.test(gap) ||
      prev.kind==='posture' && /挥手/u.test(verb))
    if(incidental){prev.end=last;continue}
    const exchange=connected && /^(?:递|交|塞)/u.test(prev.verb) && /^接/u.test(verb) &&
      !/另一|别的|第二/u.test(gap)
    const travel=connected && prev.kind==='travel' && /推着|并肩走|行走中|一边走/u.test(prev.verb) && kind==='travel'
    const repeatedStroke=connected && prev.verb===verb && /画出|捡起|拾起/u.test(verb) && repeated.test(gap)
    if(brace || reach || exchange || travel || repeatedStroke){
      start=prev.start
      ms=Math.max(ms,prev.ms,exchange?2600:reach?1800:repeatedStroke?3000:0)
      out.pop()
    }
    if(/缓慢|慢慢|小心翼翼|艰难|慢吞吞/u.test(before))ms+=500
    out.push({start,end:last,verb,kind,ms})
  }
  if(evidence.length){
    const boundary=at=>Math.max(0,...[...text.slice(0,at).matchAll(/[，。；！？,;\n]/gu)].map(m=>m.index+1))
    for(const {cue,kind} of evidence){
      const at=text.indexOf(cue),cost=costs.find(c=>c[0]===kind)
      if(at<0 || at!==text.lastIndexOf(cue) || !cost)continue
      const start=boundary(at)
      // A second destination in the same clause is independent. Reject
      // overlapping evidence, including a paraphrase of a merged reach.
      if(!cue || out.some(b=>at<b.end && at+cue.length>b.end-b.verb.length) ||
        physicalBeats(cue).length || /(?:没|不|未|不要|准备|打算|试图|没有|尚未)(?:再|去|要)?$/u.test(text.slice(start,at)))continue
      out.push({start,end:at+cue.length,verb:cue,kind,ms:cost[1]+(/缓慢|慢慢|小心翼翼|艰难/u.test(text.slice(start,at+cue.length))?500:0)})
    }
    out.sort((a,b)=>a.end-b.end)
    for(const [i,b] of out.entries()){
      if(!i)b.start=0
      else if(b.start<out[i-1].end)b.start=Math.max(out[i-1].end,boundary(b.end-b.verb.length))
    }
  }
  for(const [i,b] of out.entries()){
    const body=text.slice(b.start,out[i+1]?.start)
    if(/捡起|拾起|捡拾|取出|拿起|画出/u.test(b.verb) && repeated.test(body+expression))b.ms=Math.max(b.ms,3000)
    if(b.kind==='travel'){
      // Only use an explicit path length attached to this verb. Lens,
      // subject height and distances to unrelated landmarks are irrelevant.
      const metres=body.match(/(?:走|跑|冲|前进|后退|走过|跑过|走出|跑出|走了|跑了)(?:约|近|大约)?(\d{1,3}(?:\.\d+)?)米(?!高|宽|长|外)/u)
      if(/一步[一又]?步|一步接一步|几步|数步/u.test(body))b.ms=Math.max(b.ms,2200)
      else if(/半步|一步/u.test(body))b.ms=1300
      if(metres){
        const speed=/慢|蹒跚|艰难/u.test(body)?0.8:/跑|冲/u.test(metres[0])?3:1.4
        b.ms=Math.max(b.ms,Math.ceil(Number(metres[1])*1000/speed))
      }
    }
  }
  return out
}

export function countActions(shot={}){
  const action=String(shot.action||'').trim()
  const items=Array.isArray(shot.actions)?shot.actions:[]
  const structured=items.reduce((n,a)=>n+Math.max(1,physicalBeats(typeof a==='string'?a:a?.verb||a?.motion).length),0)
  return Math.max(structured,physicalBeats(action).length,action?1:0)
}

const motions=[
  ['orbit',/环绕|绕拍|\borbit\b/iu,5000],
  ['crane',/升降|拉升|摇臂|航拍|\b(?:crane|aerial|drone)\b/iu,4500],
  ['tilt',/[上下]摇|垂直摇|\btilt\b/iu,2200],
  ['pan',/微摇|横摇|[左右]摇|水平摇|摇向|往返摇摄|\bpan\b/iu,2500],
  ['follow',/跟拍|跟随|前跟|后跟|平移跟|\b(?:handheld_track|follow|tracking)\b/iu,2800],
  ['track',/横移|平移|滑轨|\b(?:track|slider|dolly)\b(?!\s*(?:in|out))/iu,3000],
  ['push',/前推|缓推|微推|推近|推进|推镜|(?:slow_|fast_)?push|dolly[ -]?in/iu,3000],
  ['pull',/拉远|后拉|缓拉|拉镜|\bpull\b|dolly[ -]?out/iu,3000],
  ['zoom',/变焦|\bzoom\b/iu,3000],
  ['rack_focus',/移焦|焦点转移|rack_focus/iu,2000],
  ['static',/固定|定机|静止|定格|static|locked|fixed/iu,0],
]
// Negation ends with its own list. A positive move in the next clause
// must still be checked against the declared camera.
const moveWords='(?:推进|前推|推近|缓推|环绕|拉远|缓拉|横移|平移|上摇|下摇|左摇|右摇|跟拍|跟随|变焦|移焦|摇摄)'
const negativeMove=new RegExp('(?:禁止|避免|不得|勿|不|无)(?:再|做|作|用|进行|跟着|随[^，。；,;]{0,12}?)?(?:镜内|缓慢|快速)?'+moveWords+'(?:(?:或|、|及|和)'+moveWords+')*','gu')
export const positiveMotionText=value=>String(value||'').replace(negativeMove,'')
export function movementOf(value){
  const text=positiveMotionText(value)
  return motions.find(([,re])=>re.test(text))?.[0]
}
// Bind a move to the beat that motivates it. Never replay the original
// tracking path on a subsequent detail, or push in twice after a split.
export function moveIndex(parts,move,evidence){
  const key=movementOf(move)
  if(!key || key==='static' || parts.length<2)return 0
  const marked=parts.flatMap((p,i)=>[...positiveMotionText(p).matchAll(/(?:镜头|摄影机|机位)([^，。；！？,;]{1,16})/gu)]
    .some(m=>movementOf(m[1])===key)?[i]:[])
  if(marked.length===1)return marked[0]
  if(key==='push')return Math.max(0,parts.findLastIndex(p=>reaction.test(p)))
  const kind=key==='tilt'?'posture':'travel'
  const at=parts.findIndex(p=>physicalBeats(p,'',evidence).some(b=>b.kind===kind))
  if(at<0 && ['follow','pan'].includes(key)){
    return Math.max(0,parts.findIndex(p=>/前倾|俯身|后仰|移步|转头|转身/u.test(p)))
  }
  return Math.max(0,at)
}
const cameraTime=key=>motions.find(([id])=>id===key)?.[2]||0
const moveNames={static:'固定机位',follow:'同向跟拍',track:'平稳横移',pan:'水平摇摄',tilt:'随主体垂直摇摄',push:'缓慢推近',pull:'平稳拉远',orbit:'环绕',crane:'升降',zoom:'变焦',rack_focus:'移焦'}
const sum=items=>items.reduce((n,b)=>n+b.ms,0)

// Score only contiguous groups. Prefer a cut on arrival before a change
// of attention, never inside a reach, contact, or transfer of ownership.
export function planGroups(action,{maxSec,maxActions,sourceSec,continuous,expression,framing,sourceMove,evidence}){
  const beats=physicalBeats(action,expression,evidence)
  if(continuous || beats.length<2)return [action]
  const horizon=Math.min(maxSec,sourceSec>0?sourceSec:maxSec)
  const limit=Math.min(actionLimit(horizon),maxActions)
  const best=[{score:0}]
  const moveBeat=moveIndex(beats.map((b,i)=>action.slice(b.start,beats[i+1]?.start)),sourceMove,evidence)
  for(let end=1;end<=beats.length;end++){
    for(let start=end-1;start>=Math.max(0,end-limit);start--){
      const group=beats.slice(start,end)
      if(group.length>1){
        if(Math.max(quotaMs(group.length),sum(group)+600)>horizon*1000)break
        // Score the actual move before choosing a cut. E.g. standing up
        // and a subsequent tracking shot cannot use the same time.
        const candidate=stagePerformance({action:action.slice(group[0].start,beats[end]?.start),
          framing,windowSec:horizon,expression,evidence,sourceMove:start<=moveBeat && moveBeat<end?sourceMove:''})
        if(candidate.minimumSec>horizon)continue
      }
      const travel=group.some(b=>b.kind==='travel')
      const shift=travel && group.some(b=>b.kind==='exchange' || b.kind==='precision' && !/穿上|穿衣/u.test(b.verb))
      const cutPenalty=group.length===3?0.6:0
      const score=best[start].score+1+cutPenalty+(shift?1.4:0)+
        (travel && group.some(b=>b.kind==='prop')?0.4:0)
      if(!best[end] || best[end].score>score)best[end]={start,score}
    }
  }
  const parts=[]
  for(let i=beats.length;i>0;){
    const start=best[i].start
    parts.push(trim(action.slice(beats[start].start,beats[i]?.start)))
    i=start
  }
  return parts.reverse()
}

function cameraChoice({beats,action,framing,sourceMove,speaking,windowMs,locked}){
  const walk=beats.find(b=>b.kind==='travel')
  const travel=!!walk
  const fine=beats.some(protectedWork) || detail.test(framing)
  const reactionShot=reaction.test(action) && !beats.some(b=>b.kind!=='gesture')
  const explicit=movementOf(sourceMove)
  let primary='static',reason='保留主体与环境关系，起落构图稳定'
  if(!locked && /(?:或|\/)固定|固定(?:镜头)?(?:或|\/)/u.test(sourceMove)){
    reason='原镜允许固定，保留稳定观察时间'
  }else if(explicit){
    primary=explicit
    reason='延续原镜指定运动与视线方向'
  }else if(fine){
    reason='接触点与物件归属保持可见'
  }else if(travel && walk.ms>1300 && !/特写/u.test(framing) &&
    (!speaking && windowMs>=sum(beats)-walk.ms+Math.max(walk.ms,cameraTime('follow'))+600 ||
      /入场|行进|跟随|动作顺切/u.test(framing) && /走进|跑向|走向|冲出|冲进/u.test(action) && !locked)){
    primary='follow';reason='同向跟随位移，保留前进空间，到位停稳'
  }else if(speaking){
    reason='保留口型、眼线与听者反应'
  }else if(reactionShot && windowMs>=4100 && !/大特写|极特写/u.test(framing)){
    primary='push';reason='表情变化后再靠近，停在反应上'
  }
  // At a transfer, finish the travelling move *before* the hands meet.
  const contact=beats.findIndex(protectedWork)
  const stop=primary!=='static' && contact>=0 && !(primary==='track' && detail.test(framing))?contact:-1
  if(stop>=0)reason='先完成取景并停稳，完整保留手部操作与接触结果'
  let frame='起态与落点都在画内'
  if(fine)frame=speaking?'保留口型，接触点与物件同时可见':'接触点与物件同框，留出操作空间'
  else if(travel)frame=speaking?'保留移动方向与口型，人物到位后停稳':'保留移动方向与到达位置'
  else if(speaking)frame='说话者口型和视线清楚'
  else if(beats.some(b=>b.kind==='prop'))frame='保留操作的手、物件和最终位置'
  else if(reactionShot)frame='保留表情变化与视线落点'
  // Anchor a following move to its subject. A stand-up or pickup
  // before departure must finish before the camera starts travelling.
  const subject=primary==='tilt'?'posture':['follow','pan','track'].includes(primary)?'travel':''
  const anchor=beats.findIndex(b=>b.kind===subject)
  return {primary,reason,frame,stop,anchor:stop<0 || anchor<stop?anchor:-1}
}

// A single shared lead and landing handle. Motion that follows a performer
// can overlap; a reaction push starts after the cue. The edit pays for both.
export function stagePerformance({action,evidence,framing='',sourceMove='',expression='',sequential=false,speaking=false,speaker='',cast=[],locked=false,windowSec,maxActions=3,speechSec=0,countdown=false,voiceCue=false}){
  const beats=physicalBeats(action,expression,evidence)
  const windowMs=Math.round(windowSec*1000)
  const camera=cameraChoice({beats,action,framing,sourceMove,speaking,windowMs,locked})
  const {primary,reason,frame}=camera
  const anchor=sequential?-1:camera.anchor,stop=sequential && primary!=='static' && beats.length?0:camera.stop
  const lead=250,tail=beats.some(protectedWork)?500:350
  const motion=cameraTime(primary)
  const delay=primary==='push' && reaction.test(action)?500:0
  const spoken=Math.max(Math.round(speechSec*1000),countdown?2500:0)
  const script=masked(String(action||''))
  const speechFirst=spoken>0 && /(?:说完|话音落下|说罢|喊完|听完)(?:后|才|这才|以后|，)/u.test(script)
  const suffix=script.slice(beats.at(-1)?.end??0)
  const speaksAfter=/(?:后|才|随即|再|然后|接着)(?:才|又)?(?:开口|说道|问道|喊道|说话|发问|回答|哭喊|大喊)/u.test(suffix)
  const facesAfter=speaking && /[，,。；;](?:面向|转向|仰着|抬头|正对|对着)[^，,。；;]{0,22}(?:开口|说道|问道|喊道|发问|回答|哭喊|大喊)/u.test(suffix)
  const actionFirst=spoken>0 && !speechFirst && beats.length && (speaksAfter || facesAfter && !/同时|一边|边.{1,8}边/u.test(script))
  // Matched travel and tilt share the slower clock. In a continuous
  // take the subject arrives before the next action, not halfway through it.
  const onset=lead+(speechFirst?spoken:0)
  const moveStart=onset+delay+(anchor>0?sum(beats.slice(0,anchor)):0)
  const moveEnd=moveStart+Math.max(motion,beats[anchor]?.ms||0)
  let cursor=onset
  const timeline=beats.map((b,i)=>{
    if(i===stop)cursor=Math.max(cursor,moveEnd+250)
    const start=cursor
    cursor+=b.ms
    if(i===anchor)cursor=moveEnd
    return {kind:b.kind,cue:b.verb,startSec:sec(start),endSec:sec(cursor)}
  })
  // Only a visible speaker needs a free mouth. Use the nearest named
  // subject before the cue, never the addressee later in the sentence.
  const mouth=speaking && !speechFirst?beats.findLastIndex(b=>{
    if(b.kind!=='mouth')return false
    const prefix=script.slice(0,b.end)
    const last=prefix.lastIndexOf(speaker)
    return !speaker || !cast.some(name=>name && !speaker.includes(name) && prefix.lastIndexOf(name)>last)
  }):-1
  const free=mouth<0?0:Math.round(timeline[mouth].endSec*1000)+250
  const speechStart=Math.max(free,actionFirst?cursor:voiceCue?0:lead)
  const minimum=Math.max(quotaMs(beats.length),Math.max(cursor,moveEnd)+tail,
    spoken?speechStart+spoken+(countdown?500:250):0,beats.length?0:reaction.test(action)?1800:1250)
  const span=Math.max(windowMs,minimum)
  if(!beats.length && reaction.test(action)){
    cursor=Math.max(onset,span-(countdown?500:tail))
    timeline.push({kind:'reaction',cue:countdown?'随倒数完成表情变化':'表情反应',startSec:sec(onset),endSec:sec(cursor)})
  }
  // The remaining time belongs to the performance, not a command to
  // freeze on the last gesture while the actor is still speaking.
  const end=primary==='static'?span:anchor>=0 || stop>=0?moveEnd:Math.min(span-tail,Math.max(moveEnd,cursor))
  return {windowSec,minimumSec:sec(minimum),limit:Math.min(maxActions,actionLimit(windowSec)),timeline,
    camera:{primary,label:moveNames[primary],startSec:primary==='static'?0:sec(moveStart),endSec:sec(end),reason,frame:free?frame+'，口部动作结束后再发声':frame},
    ...(spoken?{speech:{startSec:sec(speechStart),endSec:sec(speechStart+spoken),
      ...(speechFirst && beats.length?{limitSec:timeline[0].startSec}:{})}}:{}),
    settleSec:sec(span-Math.max(cursor,speechStart+spoken,primary==='static'?0:end))}
}

// The DP can spend an existing quiet interval on a motivated change of
// emphasis. Leave the actor/voice clocks identical for the parallel cast job.
export function cameraOption(stage,{action,framing,sourceMove,locked,speaking}){
  if(locked || stage.camera.primary!=='static' || movementOf(sourceMove) ||
    detail.test(framing) || /特写|保持构图|不动|不推|不要移动|一镜到底/u.test(framing+' '+sourceMove))return
  const {timeline,windowSec}=stage
  if(timeline.length>1 || !speaking)return
  const first=timeline[0]
  if(first?.kind==='travel' && first.endSec-first.startSec>=cameraTime('follow')/1000){
    return {primary:'follow',label:moveNames.follow,startSec:first.startSec,endSec:first.endSec,
      reason:'沿人物原方向等速随行，到位停稳，不绕轴',frame:'保留口型和前方空间，终点可见'}
  }
  if(first && !['reaction','gesture'].includes(first.kind) || !reaction.test(action))return
  const cue=first?.kind==='gesture'?first.endSec:first?.startSec||0
  const start=Math.max(1000,Math.round(cue*1000)+500)
  const end=start+cameraTime('push')
  if(end+750>Math.round(windowSec*1000))return
  return {primary:'push',label:moveNames.push,startSec:sec(start),endSec:sec(end),
    reason:'先让表情发生，再轻推至反应，停稳留口型',frame:'沿原轴保留嘴部、眼线与听者方向'}
}

export function bindCamera(stage,motion){
  if(!stage?.cameraOption)return stage
  const {cameraOption,...base}=stage
  return movementOf(motion?.primary)===cameraOption.primary?{...base,camera:cameraOption}:base
}

// Only compare an explicit, shot-relative move with the selected track.
// A hold can extend past the move. Distances and actor cues are not clocks.
function cameraPathDefect(stage,primary,path){
  const chosen=bindCamera(stage,{primary}).camera
  const range=/(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*[-–—~至到]\s*(\d+(?:\.\d+)?)\s*(?:秒|s)/iu
  for(const section of positiveMotionText([primary,path].join('；')).split(/[；;。,\n，]|随后|接着|然后|再(?=缓|慢|推|拉|横移|环绕|跟拍)/u)){
    const move=movementOf(section)
    if(!move || move==='static')continue
    const time=section.match(range)
    if(!time && !movementOf(primary))continue
    if(move!==chosen.primary)return '运镜路径含'+moveNames[move]+'，仅使用'+chosen.label+'，'+chosen.reason
    if(!time)continue
    const start=Number(time[1]),end=Number(time[2])
    if(end<=start || start<chosen.startSec || end>chosen.endSec){
      return '运镜路径 '+time[0]+' 与预排冲突，'+chosen.label+'限于镜内 '+chosen.startSec+'–'+chosen.endSec+' 秒，'+chosen.reason
    }
  }
}

export function actionDemand(staging,action){
  const beats=physicalBeats(action,'',staging.timeline.filter(b=>b.cue && b.kind!=='reaction'))
  const first=beats[0]
  // An initial support state is evidence for continuity. A change into
  // that posture must still be budgeted when the source calls for it.
  if(first?.verb==='半蹲' && !staging.timeline.some(b=>b.kind==='posture') &&
    /^(?:[^，,；。]{1,20}在[^，,；。]{1,15}|[^，,；。]{0,8})半蹲(?:在|[，,。])/u.test(action) &&
    !/屈膝|落成|变成|转为|随即|缓缓|再|突然/u.test(action.slice(0,first.end)))beats.shift()
  const required=sum(beats)+(beats.some(protectedWork)?750:600)
  return {beats,required,minimumSec:sec(Math.max(required,quotaMs(beats.length)))}
}

// Each department describes the same take. Inspect one version at a time,
// never add the director, performer, and final prose counts together.
export function stagingDefects(staging,{action,primary,secondary,path,microTimeline}){
  if(!staging)return []
  const {windowSec,limit,camera}=staging
  const problems=[]
  if(action){
    const {beats,required}=actionDemand(staging,action)
    if(beats.length>limit){
      problems.push('取用 '+windowSec+' 秒，独立动作 '+beats.map(b=>b.verb).join(' → ')+' 超出 '+limit+' 个落点。按本片动作顺序收拢表演，不复演邻镜或删原事件')
    }else if(beats.length && required>Math.round(windowSec*1000)){
      problems.push('取用 '+windowSec+' 秒，'+beats.map(b=>b.verb).join(' → ')+' 连同起落幅至少需 '+sec(required)+' 秒。按本片调度核对路径、重复次数和接触过程')
    }
  }
  if(Array.isArray(microTimeline)){
    for(const row of microTimeline){
      const range=String(row?.time||'').match(/^\s*(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*[-–—~至]\s*(\d+(?:\.\d+)?)/u)
      if(!range || Number(range[1])<windowSec)continue
      const text=row.action||row.motion||''
      if(physicalBeats(text).length && !/延续|维持|保持|收势|不再|余量|静止/u.test(text)){
        problems.push('取用 '+windowSec+' 秒，'+range[1]+' 秒后只留收势，须把新动作放回本片取用段')
        break
      }
    }
  }
  const move=movementOf(primary)
  if(secondary && movementOf(secondary)!==move)problems.push('每片只安排一种主运镜，收势停稳写入路径')
  if(staging.cameraOption && move===staging.cameraOption.primary){
    if(!String(path||'').trim())problems.push('采用备选运镜时须注明路径和停稳落点，保留口型与眼线')
  }else if(move && move!==camera.primary){
    problems.push('取用 '+windowSec+' 秒，按预排使用'+camera.label+'，'+camera.reason+'，'+camera.frame)
    return problems
  }
  if(primary){
    const defect=cameraPathDefect(staging,primary,path)
    if(defect)problems.push(defect)
  }
  return problems
}

// The renderer owns the short performance cue. Reviewers still receive
// the entire compiled prompt and must compare the timing with the edit.
export const takeInstruction=(seconds,dialogue,en=false)=>en?
  `Complete the beat and any speech within ${seconds} seconds, then hold the final pose`:
  `前${seconds}秒完成本镜动作${dialogue?'和对白':''}，余下时间保持收势`
export const reviewTiming='程序依据 edit_sec 为取用短于素材的镜头添加一句表演指令，见 render_cue。核对其秒数、动作和对白是否匹配。单次正确的收势指令应保留。重复、数字矛盾、截词或内部数据泄漏仍须指出。逐镜对照实际投喂全文和原动作，若新增了递接、人物、物件去向或必须按先后完成的操作，指出镜号及新增原句，退回核实授权和重排时间。背景同步反应不串加时长。'
