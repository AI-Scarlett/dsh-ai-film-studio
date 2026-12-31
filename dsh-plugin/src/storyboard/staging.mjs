import {leavingDoorway,maskDoorContact,deniedDoorRelease} from './doorway.mjs'
import {performanceRange} from '../production/performance-time.mjs'

// Editorial priors in milliseconds, not vendor guarantees. The motion of the
// performer, the camera and the voice have separate clocks. A new object
// state, support position or destination is a beat; a blink is not a cut.
const costs = [
  ['travel',2200,/推着|推出|走(?=(?:了|约|大约)?\d)|跑(?=(?:了|约|大约)?\d)|找到(?=[^，。；！？,;]{0,12}(?:门前|门口|门边|门外|楼下|街口)(?:[，。；！？,;]|$))|(?:匆匆|快步|疾步|急步|缓步)(?:地)?(?:经过|路过)|飞奔|奔向|追出|(?<!遣)走向|走进|走出|走开|走到|走去|走上|走过|跑过|跑向|跑到|跑出|跑去|冲到|冲出|冲进|上前|退后|后退|跨过|迈入|穿过|追上|并肩走|行走中|一边走|边走(?=边)/],
  ['posture',1500,/站起身?|起身|半蹲|下蹲|蹲下|坐下|坐上|弯下?腰|跪下|爬起|摔倒|躺下|躺倒|转过身|转身|鞠躬/],
  ['exchange',2400,/递进(?=(?:一|两|这|那)?(?:张|封|枚|个)?(?:钞票|纸币|钱|车票|船票|信封|证件|卡片|硬币))|递给|递出|递到|递向|递过|交给|交到|接过|接住|交接|塞给|抱起|扶起|相拥|拥抱|揽住|搂进/],
  ['precision',2700,/解开|套进|系好|系上|拧开|穿上|穿衣|扒[开出]|拉开拉链|拉上拉链|翻找|拆开|扣上|画出|写下/],
  ['mouth',1600,/呕吐(?!物)|吐在(?=[^，。；]{0,10}(?:地|门|路|脚|鞋|身|盆|桶|袋))|咀嚼|吞咽|咽下(?!委屈|苦涩|怒火)|咬下(?!唇)|喝下|喝了?一(?:大|小)?口/],
  // A literal cause and its door-opening result have one destination.
  // Match the entire phrase so a second operation remains independent.
  ['prop',1500,/(?:推开?|拉开?|打开)门(?:扇)?[，,]?(?:使|让)门(?:扇)?(?:缓缓|慢慢)?(?:开启|打开)(?=[，,。；;！？、\s]|并|后|再|随后|然后|$)|推过(?=桌面|桌沿|台面|柜台)|取出|掏出|抽出|拿出|拿起|抄起|去捡|捡起|拾起|捡拾|捧起|提起|举起(?![双左右]?手(?:臂|掌)?(?:[，。、；,;]|$))|举机|举至|举到|端起|放下|放回|放进|放在|放到|收起|(?<!舒)展开|甩出|甩在|甩到|抛出|扔下|摔下|推开|拉开|打开|关上|掀开(?=门房)|关门(?!房)|开门(?!房)|牵住|拦住|夹起|拔出|拍下|按住|扶住|轻磕|碾过|拉过|一插|一扛/],
  ['gesture',1000,/擦去|擦掉|轻擦|擦干|抹去|拭去|擦泪|抹泪|扭过头|抹了?下(?=眼角|眼泪)|按下(?:快门(?:键|按钮)?|自拍键|拍照键|自拍按钮)(?!键|按钮|不放|并保持|并按住)|揉了揉|递近|推了推|转头|回头|挥手|伸手|伸出|指向|张开双臂|举起[双左右]?手(?:臂|掌)?(?=[，。、；,;]|$)|抬起[左右双]?手|一拍/],
]
const verbs=new RegExp(costs.map(([kind,,p])=>
  '('+(kind==='travel'?leavingDoorway.source+'|':'')+p.source+')').join('|'),'gu')
// Written inserts are still present in the shot and its reading window.
// Preserve UTF-16 offsets for the verbs before and after each insert.
export function motionText(s){
  if(!s.includes('〈'))return s
  const visible=s.replace(/〈[^〈〉\r\n]+〉/gu,m=>'。'.repeat(m.length))
  return /[〈〉]/u.test(visible)?s:visible
}
const masked=s=>motionText(s).replace(/“[^”]*”|「[^」]*」|『[^』]*』|‘[^’]*’|"[^"]*"/gu,t=>' '.repeat(t.length))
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

// A gaze at an existing handoff or a description of its steady hold is
// not another transfer. Keep the actual completion and any new delivery.
function handoffDetail(prev,before,next){
  if(!prev || !/^(?:递给|递出|递到|递向|递过|交给|交到|接过|接住|交接|塞给)$/u.test(prev.verb))return false
  if(/另|再|又|重新|第|下一|新一|换手/u.test(before))return false
  if(/^(?:点|处|位置|接触点)(?=[，,。；;、！？\s]|$)/u.test(next) &&
    /(?:目光|视线|焦点|注意力)(?:一同|同时|均|都|始终|共同)?(?:落到|落在|停在|移到|转向|看向|对准)(?:[\p{Script=Han}]{1,8}(?:与|和|及))?$/u.test(before))return true
  if(/^接触点/u.test(next) && /(?:目光|视线|焦点|注意力).{0,8}(?:落到|落在|移到|转向|看向|对准)$/u.test(before))return true
  return !before && /^(?:保持连续|不中断|落在(?:双方|两人|二人)共同托(?:住|稳))(?=[，,。；;、！？\s]|$)/u.test(next)
}

// Keep source offsets, including when a sentence has no punctuation. A
// preparatory reach and its grasp, or both sides of a handover, share a goal.
// Receipt validation needs every observed cue. Only the scheduler
// combines simultaneous cues into one time and cut window.
export function physicalBeats(value,expression='',evidence=[]){
  return collectBeats(value,expression,evidence,false)
}
function scheduledBeats(value,expression='',evidence=[]){
  return collectBeats(value,expression,evidence,true)
}
// A shared walk has two observable cues but one time window. Use the same
// boundary for evidence review, scheduling and the minimum duration.
export function supportedWalk(text,beat){
  if(beat?.kind!=='travel' || !/^走[上进出向到]$/u.test(beat.verb))return
  const prefix=text.slice(0,beat.end-beat.verb.length).split(/[，。；！？,;\n]/u).at(-1)
  const match=/搀扶着([\p{Script=Han}·]{1,12})$/u.exec(prefix)
  if(!match || /然后|随后|松开|放开|接着|转身|独自|才|再|离开|搀扶/u.test(match[1]) ||
    /未|没有|拒绝|禁止|打算|准备|假如|如果|想要|试图|不曾|不再|别|不要|[「“]/u.test(prefix))return
  return beat.end-beat.verb.length-match[0].length
}
function collectBeats(value,expression,evidence,schedule){
  const text=masked(String(value||'')),out=[]
  // Scope “不抢先转开视线或蹲下” and “不再改变姿势或重复蹲下”
  // to a short alternative in the same clause, never a subsequent action.
  const notYet=at=>{
    const prefix=text.slice(Math.max(0,at-22),at)
    return /(?:不(?:要|能|可)?|未|避免|禁止)(?:抢先|先|提前|再)(?:(?:(?!随后|然后|接着|改为|而|但|却|才|再|后)\p{Script=Han}){1,10}或(?:者|是)?(?:重复|再次)?)?$/u.test(prefix)
  }
  let last=0,boundary=0
  for(const m of maskDoorContact(text).matchAll(verbs)){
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
    // In 拎起身边的包 the verb ends before 身边. Do not consume
    // the position as a second change of posture.
    if(/(?:不|未|无需|禁止|避免)(?:额外|另行|再)?(?:增加|新增|添加|重复|安排|发生)(?:新的|额外的?)?$/u.test(text.slice(Math.max(0,at-15),at)))continue
    // Stopping an ongoing task does not start a second instance. A later
    // explicit restart in another clause is still processed independently.
    if(notYet(at) || /(?:停止|暂停|不再)$/u.test(before))continue
    // Direction, travel and the final frame may name the same move.
    // Require an explicit move and the same subject in the preceding clause.
    if(/^(?:走出|走进|跑出|跑进)$/u.test(verb)){
      if(/[向沿朝]$/u.test(before) && next.startsWith('方向行进并'+verb))continue
      const actor=before.match(/^(?:本镜止于|收幅停在|画面停在)([\p{Script=Han}A-Za-z0-9_]{1,12})$/u)?.[1]
      const prior=out.at(-1)
      if(actor && prior?.verb===verb && /^后的落点(?:[，,。；;！？\n]|$)/u.test(next) &&
         /^[^，,。；;！？\n]{0,12}[，,。；;]$/u.test(text.slice(prior.end,boundary))){
        const clause=text.slice(Math.max(0,prior.end-80),prior.end-verb.length).split(/[，,。；;！？\n]/u).at(-1)
        if(clause===actor || clause.startsWith(actor+'从') && clause.endsWith('方向行进并'))continue
      }
    }
    if(verb==='离开' && /(?:距|不愿|不肯|不想|不忍|目光|视线|眼神|镜头|摄影机|画面|焦点)(?:仍然|缓缓|慢慢|逐渐|始终|依然|地)*$/u.test(before))continue
    // An exchanged look or a conversational turn has no prop handoff.
    // Keep a following object (话筒, 话剧票) and any separate catch.
    // Only scope an explicit exclusion to a short noun list. The
    // separator 、 can span nouns, but a new clause or action cannot.
    if(verb==='交接' && /(?<!不能|不得|并非|不是|不可|并无|没有|不)(?:不|没有|未|无需|避免|禁止)(?:演示|展示|呈现|安排|发生|进行)(?:(?:交易对象|钱物|钱款|货物|物品|交易过程)(?:、|或|和|及)){0,3}(?:实物|物理|钱物|物品)?$/u.test(text.slice(Math.max(0,at-36),at)))continue
    if(verb==='交接' && /(?:目光|眼神|视线)(?:在空中)?(?:短暂|短暂地|瞬间|刚刚)?$/u.test(before) &&
      /^(?:[，,。；;！？]|$|后|时|片刻|一瞬)/u.test(next))continue
    if((verb==='接过' || verb==='接住') &&
      /^(?:[\p{Script=Han}]{1,6}的)?(?:赞许|赞赏|称赞|夸奖)(?=[，,。；;！？]|$|后|时)/u.test(next))continue
    if((verb==='接过' || verb==='接住') &&
      /^(?:其|他|她|[\p{Script=Han}]{1,6}的)?(?:话头|话茬|话锋|话题|问话|促请|话)(?=[，,。；;！？]|$|后|时|(?:随即|开始|继续|接着|立刻|便|就|又)?(?:回应|回答|应答|答道|开口|说|问道|反问))/u.test(next))continue
    // Existing contact is a location, not a new transfer. Preserve any
    // explicit second delivery and the source's own exchange cue.
    if(verb==='交接' && !evidence.some(t=>t.cue==='交接') &&
       !/另|再|又|第二|重新|下一|新一|换手|完成|开始/u.test(before) &&
       /^(?:接触点|接点|接触状态|状态|位置|区域)/u.test(next) &&
       (/(?:沿用?|承接|接续|延续|从)(?:上|前)(?:一)?镜.{0,9}$/u.test(before) ||
        out.at(-1)?.kind==='exchange' && /(?:停在|保持在|停于|止于|落在)(?:双方|两人|双手|手部|尚未接稳|未完成|的){0,3}$/u.test(before)))continue
    if(verb==='交接' && handoffDetail(out.at(-1),before,next))continue
    if(verb==='交接' && out.some(b=>b.kind==='exchange') &&
      /^(?:动作|过程|接点|状态)(?:已|逐渐)?(?:落稳|收势|保持|停稳)/u.test(next) && !/另|再|又|下一/u.test(before))continue
    // A gaze following a gesture has no physical hand-off. Do not
    // suppress a catch by the hands or another catch in the next clause.
    if(verb==='接住' && /(?:目光|视线)(?:已|正|稳稳地?)?$/u.test(before) &&
      /^[\p{Script=Han}]{0,8}(?:手势|动作)(?:所在的?方向)?(?=[，,。；;！]|$)/u.test(next))continue
    if(verb==='接住' && /(?:从|承接)(?:上|前)(?:一)?镜$/u.test(before) &&
      /^[^，,；;。]{0,10}的(?:姿势|状态|接点)起幅/u.test(next))continue
    if(verb==='交接' && /^(?:过程|状态|接点|位置|区域|落点|画面)/u.test(next) &&
      /(?:的|处于|停在|止于|保持|仍在)$/u.test(before) && out.some(b=>b.kind==='exchange'))continue
    // Timing instructions can exclude an action or describe breath control.
    // Match the whole phrase so a later real swallow or catch still counts.
    if(verb==='吞咽' && /(?:不|不要|禁止|避免)(?:把|将)$/u.test(before) &&
      /^(?:动作)?(?:并入|加入|放进|混入)(?:发声|说话|台词)(?:段|中|时)?(?:[，。；,;！]|$)/u.test(next))continue
    if(verb==='放在' && /(?:手|手臂|掌心|手掌)(?:仍|仍然|依然|始终)(?:自然|安静)(?:地)?$/u.test(before) &&
      /^(?:身侧|腿上|膝上|桌面|桌上)(?:或(?:身侧|腿上|膝上))?(?:[，。；,;！]|$)/u.test(next))continue
    if(verb==='接住' && /^(?:(?:话落|话音落下|台词结束)(?:后)?的)?(?:气息|呼吸)(?:[，。；,;！]|$)/u.test(next))continue
    if(verb==='吞咽' && /(?:避免|禁止|不要|不能|不|没|未)(?:额外|另行|另行?[作做]|再|边说边|同时|出现|做出)*$/u.test(before))continue
    if(verb==='起身' && /(?:拎|拿|提|抱|拾|捡|捧|拉|举|扶|抓|扛|背|扯|抄|端|托|捞|收|带|卷|夹|抬)$/u.test(before) && /^(?:边|旁|后|前|上|下|侧)/u.test(next) ||
      verb==='边走' && /一$/u.test(before) ||
      verb==='指向' && /(?:镜筒|镜头|镜头轴线|焦点|目光|视线|方向|箭头|指针|光轴)$/u.test(before) ||
      verb==='提起' && /^(?:过|往事|这件事|此事|话题|从前)/u.test(next) ||
      verb==='一拍' && !/^(?:膝|桌|门|肩|大腿|手|头|胸|后背|椅|栏杆)/u.test(next) ||
      verb==='展开' && /^(?:笑容|笑意|笑脸|眉头|眉眼|神情|对话|讨论)/u.test(next) ||
      verb==='接住' && /^[^，,。；;]{0,9}(?:重量|重心|视线|目光|话头|情绪|力道)/u.test(next) &&
        !/^[^，,。；;]{1,7}(?:后|时|随后|同时|并|便|又)(?:视线|目光|情绪)/u.test(next) ||
      /(?:不|勿|未|禁止|无需|避免)(?:要|用|得|必)?再(?:次)?$/u.test(text.slice(Math.max(0,at-7),at)))continue
    if(/(?:并未|没有|没能|不曾|未曾|不要|不许|不能|禁止|避免|打算|想要|准备|试图|并非|尚未|保持|维持|仍是|仍在|仍然|仍|原地保持|没|未|不|已经|早已|原本|已)(?:再|能|去|要|想|会|敢|曾|继续|主动|真的|把.{1,7}|慢慢|立刻|伸手)*$/u.test(before) ||
      /^(?:旁边|一旁|背景|前景|身后|脚边|一侧)/u.test(before) ||
      /^(?:着|状态|姿势|姿态|时的)/u.test(next) && verb!=='咀嚼' ||
      /^(?:镜头|画面|摄影机).{0,8}$/u.test(before) && /推出|走向|穿过/u.test(verb))continue
    if(/画中|粉笔画|简笔画|照片中|画里的|雕塑|石像/u.test(before) && verb==='张开双臂' ||
      verb==='放下' && /^所有|^(?:傲慢|尊严|成见|心事)/u.test(next) ||
      /^(?:出来|来|去|出去|过来|过后|过)?的/u.test(next) ||
      verb==='咬下' && /^唇/u.test(next))continue
    // A small object can pass through a service window without its
    // handler walking. Keep carts and people on the travel clock.
    if(verb==='推过' && !/(?:把|将)[^，。！？；]{0,14}(?:书本|本子|练习本|纸张|信封|票据|纸条|车票|卡片|单据|硬币)(?:轻轻|缓缓|慢慢)?$/u.test(before))continue
    const onTable=verb==='推出' && /(?:把|将)(?:一|两|这|那)?(?:张|封|枚|本|份)?(?:游船票|船票|车票|票根|钞票|纸币|证件|卡片|信封|本子|练习本|单据|硬币)(?:(?:从|沿|顺着)(?:小?窗口|桌面|台面|柜台))?(?:轻轻|缓缓|慢慢)?$/u.test(before)
    const [kind,base]=onTable?costs.find(c=>c[0]==='prop'):costs[m.slice(1).findIndex(Boolean)]
    let ms=base
    const prev=out.at(-1)
    // Physical process and landing can name the same movement. Require
    // an explicit reference to that movement, not just a repeated verb.
    if(['递向','递给','递出','递到'].includes(verb) && ['递向','递给','递出','递到'].includes(prev?.verb) &&
      /继续(?:稳稳|缓慢|缓缓|慢慢|小心)?(?:地)?$/u.test(before) && gap.length<48 && !/重新|另|再递|第二|换手/u.test(gap) &&
      !/^(?:另|第二|新的)/u.test(next))continue
    if(prev?.verb==='伸出' && verb==='伸手' && /手/u.test(gap) &&
       /随(?:着|同)?$/u.test(before) && !/[。！？]|再|又|另|对方/u.test(gap))continue
    // A seated observer can follow someone else's rise with their eyes.
    // Keep a second performer standing up, including “随她起身，再看”.
    if(kind==='posture' && prev?.verb===verb && /^(?:起身|站起身?)$/u.test(verb) &&
      /随(?:着)?(?:他|她|对方)$/u.test(before) && /^(?:把|将)?(?:目光|视线)(?:移|抬|落|转|跟)/u.test(next) &&
      !/[。！？]|重新|又|再次|第二次/u.test(gap))continue
    // The performer has already straightened up in the previous
    // interval. A new interval may date a reaction from that landing.
    // Require the same subject (or no new subject) and a completed pose.
    if(verb==='起身' && prev?.verb===verb && /^(?:之)?后(?:[，,]|呼吸|目光|视线|肩部|眉)/u.test(next)){
      const subject=before.match(/^([\p{Script=Han}]{0,6})直$/u)?.[1]
      const preceding=text.slice(0,prev.end).split(/[，,。；;、！？\n]/u).at(-1)
      const landed=text.slice(prev.end,at-before.length)
      if(subject!=null && !/又|重新|再|随后|第二|接着|然后/u.test(subject) &&
        (!subject || preceding===subject+'直起身' || preceding===subject+'平稳直起身') &&
        /^[，,](?:回到站立姿态|恢复站姿|站稳|保持站立)[，,。；;]+$/u.test(landed))continue
    }
    // The previous posture can be the origin or the completed state
    // of the next beat. Keep a new subject or an explicit repetition.
    if(kind==='posture' && prev?.verb===verb && (
      before==='从' && /^(?:(?:的)?落点|中(?:直|缓缓|慢慢)?起身)/u.test(next) ||
      !before && /^(?:(?:过程)?中|后(?:继续|保持|维持|仍然|仍在))/u.test(next) ||
      before==='与' && /^动作(?:并行|同时)/u.test(next) ||
      /^(?:按预排)?(?:再完成|完成)$/u.test(before) && /^(?:[，,；。]|$)/u.test(next) &&
        /按预排[^。；]{0,20}$/u.test(text.slice(Math.max(0,at-24),at)) ||
      !before && /^已(?:经)?完成(?:并|[，,；。]|$)/u.test(next)))continue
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
      const cost=costs.find(c=>c[0]===kind)
      if(!cost || typeof cue!=='string' || !cue)continue
      let at=text.indexOf(cue)
      // A denied early action or a pause plus a restart leaves one live cue.
      // Never assign a cue when two live occurrences remain ambiguous.
      if(at>=0 && at!==text.lastIndexOf(cue)){
        const last=text.lastIndexOf(cue)
        if(text.indexOf(cue,at+1)!==last)continue
        if(!notYet(last)){
          if(!notYet(at) && !(/(?:停止|暂停|停下)$/u.test(text.slice(0,at)) &&
            /(?:重新|再次|继续|恢复)$/u.test(text.slice(0,last))))continue
          at=last
        }
      }
      if(at<0 || notYet(at) || deniedDoorRelease(text,at,cue.length))continue
      const start=boundary(at)
      // Model evidence can name the support within an already timed
      // shared walk. Do not split a transitive verb from its passenger.
      if(schedule && kind==='exchange' && /^(?:搀扶着|搀扶)$/u.test(cue)){
        const walk=out.find(b=>supportedWalk(text,b)===at)
        if(walk){walk.ms=Math.max(4800,walk.ms);continue}
      }
      // A second destination in the same clause is independent. Reject
      // overlapping evidence, including a paraphrase of a merged reach.
      if(!cue || out.some(b=>at<b.end && at+cue.length>b.end-b.verb.length) ||
        physicalBeats(cue).length || /(?:没|不|未|不要|准备|打算|试图|没有|尚未|停下|停止|暂停)(?:再|去|要)?$/u.test(text.slice(start,at)))continue
      out.push({start,end:at+cue.length,verb:cue,kind,ms:cost[1]+(/缓慢|慢慢|小心翼翼|艰难/u.test(text.slice(start,at+cue.length))?500:0)})
    }
    out.sort((a,b)=>a.end-b.end)
    for(const [i,b] of out.entries()){
      if(!i)b.start=0
      else if(b.start<out[i-1].end){
        const prior=out[i-1],at=b.end-b.verb.length
        // A reader-supplied eating cue can follow a recognized pickup in
        // the same clause. The utensil belongs to the pickup. Keep the
        // verb's original offsets for timing and evidence verification.
        const object=text.slice(prior.end,at)
        const meal=b.kind==='mouth' && prior.kind==='prop' &&
          /^(?:拿起|端起|捧起|举起|取出|拿出|夹起)$/u.test(prior.verb) &&
          /^(?:一[双只把个杯碗])?(?:筷子|筷|汤匙|勺子|汤勺|叉子|刀叉|碗|饭碗|面碗|汤碗|杯子|茶杯|水杯|玻璃杯|水瓶|面包|馒头)$/u.test(object)
        b.start=meal?at:Math.max(prior.end,boundary(at))
      }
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
  const beats=scheduledBeats(action,expression,evidence)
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
      // Prefer a clause break over splitting a pickup from its use
      // when both arrangements satisfy the same shot/time budget.
      const inlineUse=start>0 && group[0].kind==='mouth' && beats[start-1].kind==='prop' &&
        group[0].start===group[0].end-group[0].verb.length && group[0].start>beats[start-1].end &&
        !/[，。；！？,;\n]/u.test(action.slice(beats[start-1].end,group[0].start))
      const cutPenalty=(group.length===3?0.6:0)+(inlineUse?0.2:0)
      const score=best[start].score+1+cutPenalty+(shift?1.4:0)+
        (travel && group.some(b=>b.kind==='prop')?0.4:0)
      if(!best[end] || best[end].score>score)best[end]={start,score}
    }
  }
  // A leading screen location belongs with its following display,
  // not the preceding actor. Only shift a bare locative after a full stop.
  const cutAt=i=>{
    const at=beats[i]?.start
    if(!i || at==null)return at
    const header=action.slice(0,at).match(/(?:[。！？])((?:手机|电脑|电视|平板|监控)?(?:屏幕|荧幕)(?:上|里|中)[，,]\s*)$/u)
    return header && at-header[1].length>=beats[i-1].end?at-header[1].length:at
  }
  const parts=[]
  for(let i=beats.length;i>0;){
    const start=best[i].start
    parts.push(trim(action.slice(cutAt(start),cutAt(i))))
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
    reason='保留说话者口型与眼线，按本镜预排名单取景'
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

// Location nouns such as 身边 and 书架边 do not establish simultaneity.
// The two parts of 边…边 may share a comma, never a sentence boundary.
export function simultaneousAction(text,span=16){
  if(/同时|一边|一面/u.test(text))return true
  return [...text.matchAll(/(?<!脚|手|身|旁|门|窗|路|桌|床|河|岸|海|墙|椅|柜|台|嘴|耳|左|右|架|箱|池|树|桥|船)边([^。！？；;!?边]{1,16})边(?=[\p{Script=Han}])/gu)]
    .some(m=>m[1].length<=span)
}

// Chinese compact scripts often omit “然后” after a completed motion.
// Use only an already budgeted beat before the quoted line. The verb alone
// is insufficient for ongoing actions, other speakers or explicit overlap.
function completedBeforeSpeech(script,beats,boundary,speaker,cast){
  const lead=script.slice(0,boundary??script.length).replace(/[，。；,;：:\s]+$/u,'')
  const cue=lead.match(/(?:轻声|低声|小声|轻轻|微笑着|笑着|缓缓)?(?:开口说|说道|说|问道|问|答道)$/u)
  if(!cue)return -1
  const i=beats.findLastIndex(b=>b.end<=cue.index)
  if(i<0)return -1
  const b=beats[i],start=b.end-b.verb.length
  const clause=lead.slice(lead.lastIndexOf('。',start)+1,cue.index).replace(/[，,\s]+$/u,'')
  if(speaker && !clause.includes(speaker) && cast.some(name=>name && clause.includes(name)))return -1
  if(simultaneousAction(clause) || /正在|持续|仍在|说着|话音未落|(?:期间|过程中|并|(?<!脚|手|身|旁|门|窗|路|桌|床|河|岸|海|墙|椅|柜|台|嘴|耳|左|右)边|着|时)$/u.test(clause))return -1
  const rest=lead.slice(b.end,cue.index)
  // A completed change of posture may lead directly into “笑着说”.
  if(b.kind==='posture' && /^(?:下|上)?(?:来|去)?$/u.test(rest) &&
     /(?:蹲下|坐下|站起身?|起身|跪下)$/u.test(b.verb))return i
  if(!/^[^，。；,;]{0,18}[，,]\s*(?:(?:望着|看着|看向|望向|面向|对着)[^，。；,;]{1,18})?$/u.test(rest))return -1
  const completed=/(?:放[在到下回进]|收[回起]|扣[好上]|系好|合上|关上|坐下|站起|蹲下|(?:侧|转|挪)了(?:侧|转|挪)身|转过身|走到|拿起|接过|递给)/u
  return completed.test(b.verb)?i:-1
}

// A single shared lead and landing handle. Motion that follows a performer
// can overlap; a reaction push starts after the cue. The edit pays for both.
export function stagePerformance({action,evidence,beforeQuote,afterQuote,framing='',sourceMove='',expression='',sequential=false,speaking=false,speaker='',cast=[],locked=false,windowSec,maxActions=3,speechSec=0,countdown=false,voiceCue=false}){
  const beats=scheduledBeats(action,expression,evidence)
  // The assisting and supported performer move at the same time. Reserve
  // one longer walking window for their coordinated start and landing.
  const script=masked(String(action||''))
  if(beats.length===1 && supportedWalk(script,beats[0])!==undefined)
    beats[0].ms=Math.max(beats[0].ms,4800)
  const windowMs=Math.round(windowSec*1000)
  const camera=cameraChoice({beats,action,framing,sourceMove,speaking,windowMs,locked})
  const {primary,reason,frame}=camera
  const anchor=sequential?-1:camera.anchor,stop=sequential && primary!=='static' && beats.length?0:camera.stop
  const lead=250,tail=beats.some(protectedWork)?500:350
  const motion=cameraTime(primary)
  const delay=primary==='push' && reaction.test(action)?500:0
  const spoken=Math.max(Math.round(speechSec*1000),countdown?2500:0)
  const speechFirst=spoken>0 && /(?:说完|话音落下|说罢|喊完|听完)(?:后|才|这才|以后|，)/u.test(script)
  const suffix=script.slice(beats.at(-1)?.end??0)
  const speaksAfter=/(?:后|才|随即|再|然后|接着)(?:才|又)?(?:开口|说道|问道|喊道|说话|发问|回答|哭喊|大喊)/u.test(suffix)
  const facesAfter=speaking && /[，,。；;](?:面向|转向|仰着|抬头|正对|对着)[^，,。；;]{0,22}(?:开口|说道|问道|喊道|发问|回答|哭喊|大喊)/u.test(suffix)
  // Compact scripts often end a completed beat with a bare reply cue
  // (e.g. 护住包答). A concurrent action or a voice-over has its own clock.
  const replyAfter=speaking && !voiceCue && /^[，,\s]*(?:后|再|才|随后)?(?:答|回答|答道|回道)[：:\s]*$/u.test(suffix) &&
    !simultaneousAction(script) && !/着[，,]?(?:答|回答)|并[，,]?(?:答|回答)/u.test(script)
  const boundary=spoken && Number.isInteger(afterQuote) && afterQuote>=0 && afterQuote<script.length?afterQuote:null
  const response=boundary==null?-1:beats.findIndex(b=>b.end-b.verb.length>=boundary)
  const delayedReaction=boundary!=null && !beats.length && reaction.test(script.slice(boundary))
  const actionFirst=response<0 && spoken>0 && !speechFirst && beats.length && (speaksAfter || replyAfter || facesAfter && !simultaneousAction(script,8))
  // Matched travel and tilt share the slower clock. In a continuous
  // take the subject arrives before the next action, not halfway through it.
  const onset=lead+(speechFirst?spoken:0)
  let moveStart=onset+delay+(anchor>0?sum(beats.slice(0,anchor)):0)
  let moveEnd=moveStart+Math.max(motion,beats[anchor]?.ms||0)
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
    if(b.kind!=='mouth' || boundary!=null && b.end-b.verb.length>=boundary)return false
    const prefix=script.slice(0,b.end)
    const last=prefix.lastIndexOf(speaker)
    return !speaker || !cast.some(name=>name && !speaker.includes(name) && prefix.lastIndexOf(name)>last)
  }):-1
  const free=mouth<0?0:Math.round(timeline[mouth].endSec*1000)+250
  // When the speaker is interrupted mid-task, the source describes the
  // work as already in progress. Preserve its full allowance and defer the
  // answer until the observed stop, never an earlier voiceover.
  const stopped=speaking && !speechFirst && !voiceCue && beats[0]?.kind==='precision' &&
    /正(?:在|给)?[^，。；]{0,18}$/u.test(script.slice(0,beats[0].end)) &&
    /^[，,](?:闻言|听到[^，。；]{1,10}|听见[^，。；]{1,10})(?:手上|手里|手中|手头)?(?:动作一顿|停手|停下|停住)/u.test(script.slice(beats[0].end))
  if(stopped)timeline[0]={...timeline[0],kind:'reaction',cue:'从正在'+timeline[0].cue+'的状态闻言即停，承接原文反应'}
  const ordered=speaking && spoken && !speechFirst && !voiceCue?completedBeforeSpeech(script,beats,boundary,speaker,cast):-1
  const preceding=spoken && Number.isInteger(beforeQuote) && !speechFirst?
    beats.findLastIndex(b=>b.end<=beforeQuote):-1
  const prior=Math.max(preceding,ordered)
  const priorEnd=prior<0?0:Math.round(timeline[prior].endSec*1000)
  const speechStart=Math.max(priorEnd,free,stopped?Math.round(timeline[0].endSec*1000):0,actionFirst?cursor:voiceCue?0:lead)
  // Shift only the suffix and its anchored camera. Never compress the
  // measured speech or the physical work to hide a source-window overflow.
  const heard=speechStart+spoken
  if(response>=0){
    const wait=Math.max(0,heard-Math.round(timeline[response].startSec*1000))
    if(wait){
      for(const row of timeline.slice(response)){
        row.startSec=sec(Math.round(row.startSec*1000)+wait)
        row.endSec=sec(Math.round(row.endSec*1000)+wait)
      }
      cursor+=wait
      if(anchor>=response){moveStart+=wait;moveEnd+=wait}
    }
  }
  const minimum=Math.max(delayedReaction?heard+1000+tail:0,quotaMs(beats.length),Math.max(cursor,moveEnd)+tail,
    spoken?speechStart+spoken+(countdown?500:250):0,beats.length?0:reaction.test(action)?1800:1250)
  const span=Math.max(windowMs,minimum)
  if(!beats.length && reaction.test(action)){
    cursor=Math.max(onset,span-(countdown?500:tail))
    timeline.push({kind:'reaction',cue:countdown?'随倒数完成表情变化':'表情反应',startSec:sec(delayedReaction?Math.max(onset,heard):onset),endSec:sec(cursor)})
  }
  // The remaining time belongs to the performance, not a command to
  // freeze on the last gesture while the actor is still speaking.
  const end=primary==='static'?span:anchor>=0 || stop>=0?moveEnd:Math.min(span-tail,Math.max(moveEnd,cursor))
  return {windowSec,minimumSec:sec(minimum),limit:Math.min(maxActions,actionLimit(windowSec)),timeline,
    ...(ordered>=0?{timingNote:'完成 timeline 第'+(ordered+1)+'项后再开口。minimumSec 是含起落幅与动作的整镜最短时长，对照 windowSec。对白估时为 speech.endSec 减 speech.startSec。'}:{}),
    camera:{primary,label:moveNames[primary],startSec:primary==='static'?0:sec(moveStart),endSec:sec(end),reason,frame:free?frame+'，口部动作结束后再发声':frame},
    ...(spoken?{speech:{startSec:sec(speechStart),endSec:sec(speechStart+spoken),
      // A source-ordered listener response is just as binding as an
      // explicit “说完后”. Extra recorded speech cannot run over it.
      ...(speechFirst && beats.length?{limitSec:timeline[0].startSec}:
        response>=0?{limitSec:timeline[response].startSec}:delayedReaction?{limitSec:timeline[0].startSec}:{})}}:{}),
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
  const range=/(?<![\d.])-?(?:\d+[:：]){0,2}\d+(?:\.\d+)?\s*(?:秒|s)?\s*[-–—~～至到]\s*-?(?:\d+[:：]){0,2}\d+(?:\.\d+)?(?:\s*(?:秒|s))?/giu
  const declared=movementOf(primary)
  let cursor=0
  for(const section of positiveMotionText([primary,path].join('；')).split(/[；;。,\n，]|随后|接着|然后|再(?=缓|慢|推|拉|横移|环绕|跟拍)/u)){
    const times=[...section.matchAll(range)].filter(t=>/[:：秒s]/iu.test(t[0]))
    // “推近 1–4 秒 停稳 4–8 秒” and “1–4 秒推近 4–8 秒停稳”
    // use opposite orders. Never carry a preceding move into a hold.
    const parts=times.map((t,i)=>section.slice(i?times[i-1].index+times[i-1][0].length:0,t.index))
    const last=times.at(-1)
    parts.push(last?section.slice(last.index+last[0].length):section)
    const first=movementOf(parts[0])
    const before=first && first!=='static'
    for(const [i,part] of parts.entries()){
      const move=movementOf(part)
      if(!move || move==='static')continue
      const time=times[before?i:i-1]
      if(!time && !declared)continue
      if(move!==chosen.primary)return '运镜路径含'+moveNames[move]+'，仅使用'+chosen.label+'，'+chosen.reason
      if(!time)continue
      const span=performanceRange(time[0])
      if(!span || span.start<cursor || span.end<=span.start ||
        span.start<Math.round(chosen.startSec*1000) || span.end>Math.round(chosen.endSec*1000)){
        return '运镜路径 '+time[0]+' 与预排冲突，'+chosen.label+'限于镜内 '+chosen.startSec+'–'+chosen.endSec+' 秒，'+chosen.reason
      }
      cursor=span.end
    }
  }
}

// A director may restate the final hold after the reach. Only collapse
// adjacent clauses naming the same actor, hand and object when the plan
// budgets one press. A release, hand change or a new target still counts.
function samePressHold(timeline,action,prev,b){
  const planned=timeline.filter(t=>t.cue?.includes('按住') && t.kind!=='reaction')
  if(planned.length!==1 || planned[0].kind!=='prop' || planned[0].cue!=='按住')return false
  const actor=action.slice(0,prev.end-2).match(/(?:^|[，,。；;、！？\n])\s*([\p{Script=Han}]{1,8}?)(?:伸手)?$/u)?.[1]
  const hold=action.slice(prev.end,b.end-2).match(/^([\p{Script=Han}]{1,10})[，,。；;]+\s*([\p{Script=Han}]{1,8})(?:继续|持续|始终|依旧|一直)(?:稳稳地?)?$/u)
  if(!hold || actor!==hold[2] || /另|第二|换手|再|重新|松开|松手/u.test(actor+hold[1]))return false
  return action.slice(b.end).match(/^([\p{Script=Han}]{1,10})(?=[，,。；;、！？\n]|$)/u)?.[1]===hold[1]
}

// The original departure and its on-screen description may occur in
// either order. Keep the longer duration and any separate destination.
function sameDeparture(timeline,action,prev,b,description){
  const cue=description.verb
  if(!/^离开[\p{Script=Han}]{1,8}而归$/u.test(cue) ||
    /随后|再|又|接着|然后|另|转往|到达/u.test(cue) ||
    timeline.filter(t=>t.kind==='travel').length!==1 ||
    !timeline.some(t=>t.kind==='travel' && t.cue===cue))return false
  const gap=action.slice(prev.end,b.end-b.verb.length)
  const rest=action.slice(b.end)
  return description===b?
    /^(?:画外|画面|镜头|取景)[，,](?:以此)?(?:表现|呈现)其$/u.test(gap) && /^(?:[，,。；;！？]|$)/u.test(rest):
    /^[，,；;]画面仅(?:记录|呈现)(?:他|她|其)从原位离开并$/u.test(gap) &&
      /^(?:画外|画面|镜头|取景)(?=[，,。；;！？]|$)/u.test(rest)
}

// Count contact at the end of one planned offer only once. Preserve
// another transfer, a completed reception or a separately timed source cue.
function offerDetail(timeline,text,first,beat){
  if(!/^递[向出给到过]$/u.test(first?.verb) || timeline.length!==1 ||
    timeline[0].kind!=='exchange' || !/^递[向出给到过]$/u.test(timeline[0].cue))return false
  const before=text.slice(first.end,beat.end-beat.verb.length),after=text.slice(beat.end)
  if(before.length>100 || /再次|又|再递|再交|另一|另一次|第二|下一|新一|换手|重新|随即|转而|完成|结束|接稳后|松手后|放手后|已接稳|接走/u.test(before))return false
  if(beat.verb==='交接'){
    if(/^(?:完成|结束|完毕|成功|给|到|后|了|另一)/u.test(after))return false
    return /^(?:点|处|位置|接触点|接触处|接触状态|接点|区域)(?![，,、]?(?:再|又|完成交接))/u.test(after) &&
      /(?:手|双方|两人|抵达|触及|接触|停在|停于|落在|在|到|至|靠近|于|的)$/u.test(before) ||
      /^(?:接触|处接触)(?:时|状态|后)?[，,。；;\s]/u.test(after) && /手部|双方|两人/u.test(before) &&
      /(?:尚未|仍未|还未|没有)接稳/u.test(after.slice(0,38))
  }
  return beat.verb==='递出' && /(?:保持|维持|停在|仍是|处于|停留在)(?:原来|原有|先前|刚才|原)?的?$/u.test(before) &&
    /^(?:的)?(?:姿态|姿势|状态|手势|动作末端|位置)(?=[，,。；;\s]|$)/u.test(after)
}
export function actionDemand(staging,action){
  const beats=scheduledBeats(action,'',staging.timeline.filter(b=>b.cue && b.kind!=='reaction'))
  while(beats.length>1 && offerDetail(staging.timeline,action,beats[0],beats[1]))beats.splice(1,1)
  // A landing can repeat an already budgeted handoff in the full-shot
  // description. Never remove a source beat or merge different hands.
  for(let i=beats.length-1;i>0;i--){
    const b=beats[i],prev=beats[i-1]
    if(prev.kind==='travel' && b.kind==='travel' && (prev.verb==='走出' || b.verb==='走出')){
      const description=prev.verb==='走出'?b:prev
      if(sameDeparture(staging.timeline,action,prev,b,description)){
        prev.ms=Math.max(prev.ms,b.ms)
        beats.splice(i,1)
        continue
      }
    }
    if(prev.verb==='按住' && b.verb==='按住' && samePressHold(staging.timeline,action,prev,b)){
      prev.ms=Math.max(prev.ms,b.ms)
      beats.splice(i,1)
      continue
    }
    if(b.verb==='交接' && /[，,。；;、！？\s]$/u.test(action.slice(0,b.end-2)) &&
      /^(?:尚未|还未|仍未)(?:完全)?(?:落稳|完成|结束)(?=[，,。；;、！？\s]|$)/u.test(action.slice(b.end)) &&
      prev.kind==='exchange' && /^(?:递[给出到向过]|交[给到接]|接[住过]|塞给|.{1,8}手托住)$/u.test(prev.verb) &&
      !staging.timeline.some(t=>t.cue==='交接'))beats.splice(i,1)
    // A continuous reach into an already timed button press is one
    // landing. A pause, another hand or a separate reach is still a beat.
    if(prev.verb==='伸手' && /^(?:按掉|按停|按灭|按下|点开|点亮)/u.test(b.verb) &&
      ['prop','precision'].includes(b.kind) && staging.timeline.some(t=>t.cue===b.verb && t.kind===b.kind) &&
      !staging.timeline.some(t=>t.cue?.includes('伸手')) &&
      /^(?:去|轻轻|直接|随即)?$/u.test(action.slice(prev.end,b.end-b.verb.length))){
      b.ms=Math.max(1800,prev.ms,b.ms)
      b.start=prev.start
      beats.splice(i-1,1)
      continue
    }
    const hold=b.kind==='exchange' && b.verb.match(/^([\p{Script=Han}]{1,6}[左右]手)托住$/u)
    if(!hold || prev.verb!=='伸出' || staging.timeline.some(t=>t.cue?.includes('伸出')))continue
    const gap=action.slice(prev.end,b.end-b.verb.length)
    const prefix=action.slice(Math.max(0,prev.start-18),prev.end)
      .replace(/随(?:势|递送)(?:连续)?伸出$/u,'伸出')
      .replace(/(?:看向|望向|看着)[^，。；]{1,8}，(?=[左右]手伸出$)/u,'')
    const support=gap.match(/^(?:并)?托住([^，；。]{0,6})[，。]/u)
    const touching=gap.match(/(?:双方|两人|二人)继续接触([^，；。]{1,12})，$/u)
    if(prefix.endsWith(hold[1]+'伸出') && support && touching &&
      (!support[1] || touching[1]===support[1]) &&
      !/再|又|另|随后|第二|换手|松开|放下/u.test(gap.replace(/不另停/gu,''))){
      b.ms=Math.max(prev.ms,b.ms)
      b.start=prev.start
      beats.splice(i-1,1)
    }
  }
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
export function stagingDefects(staging,{action,primary,secondary,path,microTimeline},onOverrun){
  if(!staging)return []
  const {windowSec,limit,camera}=staging
  const problems=[]
  if(action){
    const {beats,required}=actionDemand(staging,action)
    if(onOverrun && (beats.length>limit || beats.length && required>Math.round(windowSec*1000))){
      onOverrun({reason:beats.length>limit?'count':'duration',count:beats.length,limit,windowMs:Math.round(windowSec*1000),
        requiredMs:required,beats:beats.slice(0,16).map(b=>[costs.some(([k])=>k===b.kind)?b.kind:'other',b.ms])})
    }
    if(beats.length>limit){
      problems.push('取用 '+windowSec+' 秒，独立动作 '+beats.map(b=>b.verb).join(' → ')+' 超出 '+limit+' 个落点。按本片动作顺序收拢表演，不复演邻镜或删原事件')
    }else if(beats.length && required>Math.round(windowSec*1000)){
      problems.push('取用 '+windowSec+' 秒，'+beats.map(b=>b.verb).join(' → ')+' 连同起落幅至少需 '+sec(required)+' 秒。按本片调度核对路径、重复次数和接触过程')
    }
  }
  if(Array.isArray(microTimeline)){
    for(const row of microTimeline){
      const range=performanceRange(row?.time)
      if(range && range.end<range.start){
        problems.push('表演时间段 '+row.time+' 倒置，请核实本人的动作与发声起止')
        continue
      }
      if(!range || range.start<Math.round(windowSec*1000))continue
      const text=row.action||row.motion||''
      if(physicalBeats(text).length && !/延续|维持|保持|收势|不再|余量|静止/u.test(text)){
        problems.push('取用 '+windowSec+' 秒，'+range.start/1000+' 秒后只留收势，须把新动作放回本片取用段')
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
export const reviewTiming='按本镜 staging.timeline 与 speech 复算前后关系，核对06的 acting_evidence 起止姿态、动作与口型。原文没有逐秒规定时，符合原文并已在本镜预排和表演中一致记录的动作衔接有制作依据。若收幅、下镜起幅、持物或朝向互相矛盾仍须退回。程序依据 edit_sec 为取用短于素材的镜头添加一句表演指令，见 render_cue。核对其秒数、动作和对白是否匹配。单次正确的收势指令应保留。重复、数字矛盾、截词或内部数据泄漏仍须指出。逐镜对照实际投喂全文和原动作，若新增了递接、人物、物件去向或必须按先后完成的操作，指出镜号及新增原句，退回核实授权和重排时间。背景同步反应不串加时长。'
