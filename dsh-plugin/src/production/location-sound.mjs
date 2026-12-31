// A director may place a diegetic cue beside a quoted line. Copy only
// recognised cues. The source event and the current cut must both support
// the action. Never carry a preceding cut's foley or quote into this one.
const unquote=s=>String(s||'').replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu,' ')
const ambient=/^((?:晴朗|阴雨|雨后|雪后)?(?:清晨|早晨|上午|中午|午后|下午|黄昏|傍晚|夜晚|深夜)?)(公交站台|站台|车站|候车室|车厢|码头|广场|街道|公园|走廊|操场|教室|图书馆)环境声(自然|低位|轻微)?延续$/u
const quiet=/若|如果|建议|假设|可能|待定|仅在|前提|否则|取消|关闭|停止|改为|淡出|禁止|消除|无需|不要|不保留|不延续|不添加|静音|无声|静默|(?:没有|无|不加|禁止|别加|不设|只留|仅留|不许|去掉|不需要|勿加|不应|不做|拒绝)[^。；，]{0,10}(?:脚步声|现场声|环境声|音效|拟音)|只保留|仅保留|不得|不设音效/u
const steps=/脚步声与(两人|二人|人物|角色)?(?:移动|步伐|脚步|动作)同步/u
function walkCount(text){
  return (unquote(text).match(/迈出|走到|走向|走过|走了|上前|退后|退了|前行|挪过|挪了?(?:半|一|两|几)步/gu)||[]).length
}
// A positive request for room tone may share its clause with separately
// recorded action sounds. Only return the room layer, never the entire cue.
function interiorLayer(raw,track,previous,facts){
  if(track.dialogue || unquote(raw)!==raw)return ''
  const noise=/环境(?:底声|音|声)|底噪/u
  const parts=raw.split(/[。；;\n]/u).map(x=>x.trim()).filter(s=>noise.test(s))
  if(parts.length!==1)return ''
  const joint=parts[0].match(/^(?:仅|只)?保留与画内([\p{Script=Han}]{2,6}(?:、[\p{Script=Han}]{2,6}){0,3})动作同步的(?:轻微)?现场声(?:及|和|与)([\p{Script=Han}]{1,6}(?:室|厅|房|店|馆|间|楼道|车厢))环境底声$/u)
  const follow=parts[0].match(/^延续([\p{Script=Han}]{1,6}(?:室|厅|房|店|馆|间|楼道|车厢))环境底声$/u)
  const room=joint?.[2] || follow?.[1]
  if(!room || /不|无|若|假|仅|说|留|未|看|禁/u.test(room))return ''
  const setting=unquote(facts.setting).split(/[，,。；;]/u)[0]
  const blocked=/建议|如果|假如|若|可能|停止|取消|静音|无声|关闭|不再|禁止|去掉|中断|切断|淡出|移除|不要|不保留|不延续|待定|拒绝|仅在|改为|不加|不许|勿加/u
  if(!setting.includes(room) || /不在|远离|不是|离开|看向|并非|望向|外面/u.test(setting) ||
    [raw,setting,facts.action,...facts.events,...(facts.notes||[])].some(s=>blocked.test(s)))return ''
  const bed=room+'环境底声'
  if(joint){
    if(!facts.first || track.sfxRoute!=='native' || typeof track.sfx!=='string' ||
      noise.test(track.sfx) || /只留|仅保留|只保留|仅有|只有|无|不|未|没/u.test(track.sfx) || blocked.test(track.sfx))return ''
    const active=s=>!/(?:未|并没|没有|不曾|假装|准备)/u.test(s)
    const matches=joint[1].split('、').some(verb=>track.sfx.includes(verb) && unquote(facts.action).includes(verb) &&
      active(facts.action) && facts.events.some(e=>active(e) && unquote(e).includes(verb)))
    return matches ? bed : ''
  }
  if(facts.first || track.sfx || !['none',undefined].includes(track.sfxRoute) ||
    previous?.sfxRoute!=='native' || typeof previous.sfx!=='string' || blocked.test(previous.sfx) ||
    ['mute','silent','silent_for_dubbing','post'].includes(previous.mode))return ''
  const beds=previous.sfx.split(/[。；;]/u).map(x=>x.trim()).filter(s=>noise.test(s))
  return beds.length===1 && beds[0]===bed?bed:''
}
// A ban on new action foley does not cancel an explicit ambient bed.
// Do not invent an ambience from the location alone or carry from another cut.
function explicitBed(design,track,facts){
  if(typeof design!=='string' || unquote(design)!==design || !facts?.scene || !facts.events?.length ||
     !facts.action || !facts.sceneName || !['none','native',undefined].includes(track.sfxRoute) ||
     track.sfx && (track.sfxRoute!=='native' || /环境|底噪|静音|仅|只有|只留|禁止|无声/u.test(track.sfx)))return ''
  const forbidden=/假如|如果|假设|建议|可能|待定|若|取消|关闭|停止|中断|改为|淡出|禁止|消除|无需|不要|未保留|不保留|不延续|不添加|静音|无声|静默|仅保留|只保留|不需要|不应|不得|不设|无环境|没有环境|去掉|只留|勿加|不加|不许|严禁|不配/u
  if([design,facts.setting,...(facts.notes||[]),...facts.events,facts.action].some(x=>forbidden.test(x)))return ''
  const candidates=design.split(/[。；;\n]/u).map(x=>x.trim()).filter(x=>/环境(?:底声|声|音)|现场同步声|底噪/u.test(x))
  if(candidates.length!==1)return ''
  const cue=candidates[0]
  if(/^保留现场同步声意图，不新增(?:明确|具体)音源或动作声$/u.test(cue))return cue.replace('声意图','声')
  if(/^保留(?:同步现场环境声|现场同步声意图)$/u.test(cue))
    return cue.endsWith('意图')?'保留现场同步声，不新增音源':'保留同步现场环境声'
  const site=cue.match(/^(?:保留)?(?:轻微|微弱|远处)?(街边|街道|路边|巷口|街口|市集|广场|公园|站台|走廊|操场|教室|候车室)环境(?:底声|声)(?:持续|平稳延续|延续|轻而连续|压低但不断)?(?:，(?:画外空间声、远而平稳|画外、远|画内外空间自然延续、远|不覆盖对白|无新增声源|留自然反应余量))?$/u)?.[1]
  if(!site || !facts.sceneName.includes(site) || /远离|离开|不在|并非|不是|望向|看向|室内/u.test(facts.sceneName))return ''
  return cue
}

// If a reviewed sound direction is the only source, project the audible
// part only. A relative mix level never starts a new effect. An adjacent
// sound bridge also needs matching source action and a real native bed.
function directedSound(design,track,previous,facts){
  if(!facts?.scene || !facts.events?.length || !facts.action || track.sfx || track.dialogue ||
    ![undefined,'none'].includes(track.sfxRoute) || typeof design!=='string' || unquote(design)!==design)return ''
  const pieces=design.split(/[。；;\n]/u).map(s=>s.trim()).filter(s=>s && !/^(?:无对白(?:，不添加其他声源)?|无台词|不添加其他声源)$/u.test(s))
  if(pieces.length!==1 || [facts.action,...facts.events,facts.setting,...(facts.notes||[])].some(s=>
    /静默|无声|静音|禁止|取消|关闭|去掉|淡出|中断|停止|不再|没有掌声|不添加|不保留|拒绝|假设|如果|不配|不延续/u.test(s)))return ''
  const [cue]=pieces
  const bed=/^(?:仅|只)?保留((?:轻微|自然)?现场底噪)(?:，不添加无依据的(?:掌声或)?其他声源)?$/u.exec(cue)
  if(bed)return bed[1]
  const paper=/^(?:收纳动作|收起时|放入时)只保留实际发生的((?:轻微)?纸张(?:与|和)衣料声)(?:，不额外强化或添加声源)?$/u.exec(cue)
  const pocket=s=>/(?:收进|收回|放入|放进|装进|塞进)[^，。；]{0,8}(?:衣袋|口袋|内袋)/u.test(s) &&
    /纸|记录单|票据|信封|信件|车票/u.test(s) && !/未|没有|并不|打算|准备|不要/u.test(s)
  if(paper && pocket(facts.action) && facts.events.some(pocket))return '收纳时只保留实际发生的'+paper[1]+'，不额外强化'
  const room=/^([\p{Script=Han}]{2,8})空间声保持克制(?:，CLIP_\d+的画外掌声此镜不提前进入)?$/u.exec(cue)
  if(room && facts.sceneName?.endsWith(room[1]) && !/不|无|未|若|勿|禁止|取消/u.test(room[1]))
    return '仅限已有'+room[1]+'空间声保持克制，不额外添加声源'
  const applause=/^画外(?:观众)?掌声(?:从前镜)?(?:连续|持续)?延续(?:，远处宽阔)?(?:[，、]与[\p{Script=Han}]{1,14}动作同步)?$/u
  const continued=s=>!/(?:未|没|不|无|并非|没有|假设|设想|想象|如果)[^，。；]{0,6}掌声|掌声[^，。；]{0,5}(?:不|未|无|没)/u.test(s) && /掌声[^。；]{0,8}(?:持续|延续|仍从|接续)/u.test(unquote(s))
  if(applause.test(cue) && !/不|未|停止|结束|中断|取消|关闭/u.test(cue) && continued(facts.action) && facts.events.some(continued) &&
     previous?.sfxRoute==='native' && !['mute','silent','silent_for_dubbing','post'].includes(previous.mode) &&
     /^画外(?:观众)?(?:起立)?(?:鼓掌声|掌声)(?:延续|持续)?(?:；远处宽阔)?[。.]?$/u.test(previous.sfx))
    return '画外观众掌声延续'+(cue.includes('远处宽阔')?'；远处宽阔':'')
  return ''
}

export function locationSound(design,track,previous,facts){
  const directed=directedSound(design,track,previous,facts)
  if(directed)return directed
  // Keep only the bed. Conditional foley in a separate clause is not
  // proof of an audible event. The caller supplies only same-scene audio.
  if(facts?.scene && facts.events?.length && facts.action && typeof facts.sceneName==='string' &&
    typeof design==='string' && unquote(design)===design && !track.sfx && [undefined,'none'].includes(track.sfxRoute)){
    const parts=design.split(/[。；;\n]/u).map(s=>s.trim()).filter(Boolean)
    const cue=parts.filter(t=>/环境|底噪/u.test(t))
    const clean=parts.every(t=>t===cue[0] || /^(?:无对白|无台词|动作声若现场自然产生则与动作同步，不额外指定声源|[\p{Script=Han}]{1,6}动作声若现场自然产生则与动作同步，不额外指定声源)$/u.test(t))
    if(clean && cue.length===1 && ![facts.setting,facts.sceneName,facts.action,...facts.events,...(facts.notes||[])].some(t=>/取消|静音|无声|去掉|关闭|中断|淡出|禁止|不保留|不延续|不在|离开|并非/u.test(t))){
      const m=/^(?:仅|只)?保留与([\p{Script=Han}]{1,8}(?:通道|走廊|教室|大厅|候车室))相符的(轻微|微弱)环境底声(?:，不突出具体声源)?$/u.exec(cue[0])
      if(m && facts.sceneName.endsWith(m[1]))return m[1]+'的'+m[2]+'环境底声'
      if(/^环境底声延续(?:上一镜|前镜)?(?:，不新增明确声源)?$/u.test(cue[0]) && previous?.sfxRoute==='native' &&
        !['mute','silent','silent_for_dubbing','post'].includes(previous.mode)){
        const prior=/^([\p{Script=Han}]{1,8}(?:通道|走廊|教室|大厅|候车室))的(?:轻微|微弱)环境底声$/u.exec(previous.sfx)
        if(prior && facts.sceneName.endsWith(prior[1]))return previous.sfx
      }
    }
  }
  const bedCue=explicitBed(design,track,facts)
  if(bedCue)return bedCue
  if(!facts?.scene || !facts.events.length || !facts.action || !facts.setting)return ''
  if(typeof design==='string' && design.includes('环境底声'))return interiorLayer(design,track,previous,facts)
  if(track.sfx || !['none',undefined].includes(track.sfxRoute))return ''
  const action=unquote(facts.action),source=facts.events.map(unquote),setting=unquote(facts.setting).split(/[，,。；;]/u).slice(0,2).join('，')
  // Replace quoted text with a delimiter, not a join between unrelated cues.
  const raw=unquote(design)
  if([raw,setting,...source,action,...(facts.notes||[]).map(unquote)].some(x=>quiet.test(x)))return ''
  const parts=raw.split(/[。；;，,：:！!？?\n]/u).map(x=>x.trim()).filter(Boolean)
  const beds=parts.filter(x=>/环境声|环境音|底噪/u.test(x))
  const bed=beds.length===1 && beds[0].match(ambient)
  if(!bed)return ''
  const [,period,site,level]=bed
  if(!setting.includes(site) || period && !setting.includes(period) || /(?:不是|不在|远离|离开|看向|并非)[^，。；]{0,7}$/u.test(setting.split(site)[0]))return ''
  if(!facts.first){
    if(previous?.sfxRoute!=='native' || typeof previous.sfx!=='string' ||
       ['mute','silent','silent_for_dubbing','post'].includes(previous.mode) || quiet.test(previous.sfx))return ''
    const before=previous.sfx.split(/[；;。]/u).filter(x=>x.includes('环境声'))
    if(before.length!==1 || before[0].match(ambient)?.[2]!==site)return ''
  }else if(level!=='自然')return ''
  const layers=[bed[0]]
  for(const part of parts){
    const foot=part.match(steps)
    if(foot && part===foot[0] && !track.dialogue){
      const count=['两人','二人'].includes(foot[1])?2:1
      if(facts.actors>=count && walkCount(action)>=count && source.some(s=>walkCount(s)>=count) &&
         ![action,...source].some(s=>/没有|并未|不再|还没|原地不动|坐着|轮椅|假装/u.test(s)))layers.push(part)
    }
    const foley=part.match(/^衣物与(画板|书包|背包|纸袋|纸箱|挎包|琴盒|外套)随动作产生的轻微现场声与动作同步$/u)
    if(foley && !track.dialogue){
      const moves=s=>s.includes(foley[1]) && /侧过身|转身|背起|抱起|挎上|抬起|取下|放下/u.test(s) &&
        !/没有|并未|不再|还没|假装/u.test(s)
      if(moves(action) && source.some(moves))layers.push(part)
    }
  }
  if(new Set(layers).size!==layers.length)return ''
  return layers.join('；')
}

// Preserve a single director cue's local onset only when two independent
// fields name the same sound at the same instant inside the retained cut.
export function directorOnset(audio,track,dir,seconds,mode){
  const fx=audio.sfx
  if(mode!=='native_sync' || track.sfx || ![undefined,'none'].includes(track.sfxRoute) ||
     audio.sfxRoute!=='native' || ['silent','mute','post','silent_for_dubbing'].includes(audio.mode) ||
     !Number.isFinite(seconds) || typeof fx!=='string' || dir.sfx?.replace?.(/[。.]$/u,'')!==fx)return fx
  const source=fx.match(/^(?:画外|画内)?(?:台下|门外|楼上|远处)?(?:观众|人群)?(?:的)?(掌声|鼓掌声|脚步声|敲门声|门铃声|铃声|钟声|敲击声|哨声|汽笛声)$/u)?.[1]
  if(!source)return fx
  function cue(text){
    if(typeof text!=='string' || unquote(text)!==text || quiet.test(text) ||
      /不|未|没|勿|无|假如|可选|或|结束|消失|减弱|持续至|上一镜|下一镜|全片|绝对|[：:]/u.test(text) ||
      text.split(source).length!==2)return
    const part=text.split(/[。；;\n]/u).find(s=>s.includes(source))
    const m=part?.match(/^(约?)(\d+(?:\.\d+)?)秒起[，,]([^，,。；;]+)/u)
    if(!m || !m[3].includes(source) || (part.match(/秒/gu)||[]).length!==1 ||
       /[、和与]|以及|(?:画内.*画外|画外.*画内)/u.test(m[3]) ||
       /画内/u.test(fx+m[3]) && /画外/u.test(fx+m[3]))return
    const named=m[3].match(/鼓掌声|掌声|脚步声|敲门声|门铃声|铃声|钟声|敲击声|哨声|汽笛声/gu)
    if(named?.length===1 && named[0]===source && +m[2]>0 && +m[2]<seconds)return m[1]+m[2]
  }
  const start=cue(dir.sound_design)
  return start && start===cue(dir.info_change)?start+'秒起，'+fx:fx
}
