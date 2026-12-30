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
export function locationSound(design,track,previous,facts){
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
