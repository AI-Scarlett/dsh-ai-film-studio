// Numbered micro-scripts usually lack formal scene cards and cast IDs.
// Use the same source coordinates on every rebuild, including behind a checkpoint.
const list=x=>Array.isArray(x)?x:[]
const unquote=s=>String(s||'').replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu,'')
const place=/[\p{Script=Han}]{0,6}?(?:教室|卧室|客厅|餐厅|面馆|饭馆|食堂|茶馆|厨房|楼道|走廊|活动室|礼堂|康复室|病房|诊室|医院|办公室|图书馆|公交车|站台|车厢|车站|公园|海边|长椅|街口|小巷|店铺|门口|值班亭|工作台|桌前|柜台)/gu
const changeOfScene=/转场|换景|切至|切到|切回|切换|闪回|另一(?:个|处|座|家|间|地点)/u
function location(setting,reads){
  // Only use a common place attested verbatim in the source. A model may
  // add time of day, or describe the same site at different resolutions.
  if(reads.some(r=>typeof r.scene!=='string' || !r.scene.trim() ||
    changeOfScene.test(r.scene) || /不在|不是|待定|未知|不明|无法确认|未交代|[或／/]/u.test(r.scene)))return
  // Preserve a complete venue (e.g. 裁缝铺 or 小剧场后台), not a guessed
  // suffix. Require independent support on every line and the literal
  // opening setting. Dialogue and cast descriptions cannot supply it.
  // A standalone time clause may precede the venue, e.g. 清晨，旧公寓玄关里.
  // Never search arbitrary subsequent cast, costume or prop clauses.
  const [head,second='']=setting.split(/[，,。；;]/u)
  const timeOnly=/^(?:(?:雨后|雪后|入冬|盛夏|初秋|冬日|周[一二三四五六日])的?)?(?:黎明|清晨|早晨|上午|中午|午后|下午|傍晚|黄昏|晚上|夜里|深夜|凌晨)$/u.test(head.trim())
  const venue=(timeOnly?second:head).trim()
  const opening=(timeOnly?venue:venue.split('的').at(-1)).trim().replace(/(?<=玄关|场馆|剧场|公寓|书店|教室|大厅|走廊)[里内]$/u,'')
  if(/^[\p{Script=Han}]{1,15}(?:铺|店|馆|室|厅|院|楼|亭|台|房|场|巷|站|舍|间|园|门廊|门外|门内|门口|车厢|走廊|床边|窗边|桌边|柜台前|栈桥|码头|桥头|安全岛|侧门|正门|后门|玄关)$/u.test(opening) &&
    !/与|和|或|两个|多个|别处|另一|换景|转场|印着|写着|画着|看向|经过|路过|不是|不在|离开|背对/u.test(opening) && reads.every(r=>r.scene.includes(opening)))return opening
  const found=[]
  for(const m of setting.matchAll(place)){
    const words=m[0].split(/的|在|穿过|来到/u).at(-1)
    for(let i=0;i+2<=words.length;i++){
      const part=words.slice(i)
      if(reads.every(r=>r.scene?.includes(part))){found.push(part);break}
    }
  }
  if(found.length===1)return found[0]
  if(found.length>1 && setting.includes(found.join('')))return found.join('')
  if(found.length>1 && reads.every(r=>r.scene===reads[0].scene)){
    const joined=found.join('')
    const phrase=setting.slice(setting.indexOf(found[0]),setting.indexOf(found.at(-1))+found.at(-1).length)
    if(reads[0].scene.includes(joined) && phrase.replace(/落在|停在|旁的|边的|里的|内的/gu,'')===joined)return phrase
  }
}
const person=/^[\p{Script=Han}]{2,6}$/u
export function timedRows(doc){
  return !doc.oii && !doc.scriptScenes && !list(doc.shots).length &&
    doc.aspectRatio && doc.evidence?.toneStyle && list(doc.events).length>0 &&
    doc.events.every(e=>Number.isFinite(e.startSec) && Number.isFinite(e.endSec) && e.endSec>e.startSec && e.action)
}

// An optional trailing asset card can explicitly scope a numbered ledger:
// 【场景A：理发铺】全片同一场景。  A lone inventory entry, a quoted
// location or a matching word in a costume description is not that claim.
// Reuse the registered ID only. Never infer a cast or a camera decision.
function bindDeclaredSite(doc){
  if(doc.scenes.length!==1)return
  const [site]=doc.scenes,events=doc.events
  if(!site.id || !/^[\p{Script=Han}]{2,24}$/u.test(site.name) || !/^全片同一场景。?$/u.test(site.text) ||
    site.line<=events.at(-1).line || doc.evidence.toneStyle.line!==events[0].line-1)return
  const opening=doc.toneStyle.split(/[，,。；;]/u)[0].trim()
  const name=opening.replace(/^(?!的)(?:凌晨|清晨|早晨|早上|上午|中午|午后|下午|黄昏|傍晚|晚上|夜里|夜晚|深夜)?(?:[零一二两三四五六七八九十\d]{1,3}点半?)?的/u,'')
  if(name!==site.name || /另一|两个|多处|待定|未知|或|与|和|转场|内景|外景/u.test(name) ||
     doc.characters.some(c=>c.aliases.includes(name)))return
  if(events.some((e,i)=>e.locationId || e.startSec!==(i?events[i-1].endSec:0) ||
    e.refs?.some(id=>id.startsWith('L'))))return
  const prose=[doc.toneStyle,...events.map(e=>e.action)].map(s=>unquote(s).replaceAll(name,'')).join('\n')
  if(changeOfScene.test(prose) || /另一|场景|内景|外景|转到|来到|走进|进入|赶到|抵达|离开|回到|移至/u.test(prose) ||
    prose.match(place) || /理发铺|照相馆|书店|咖啡厅|街道|广场|商场|超市|学校/u.test(prose))return
  for(const e of events){
    e.locationId=site.id
    e.refs=[...list(e.refs),site.id]
  }
}
// A single person may be present in the room and also on a screen.
// Keep the physical appearance only with separate, positive source evidence.
// Lists alone are insufficient, as are words spoken about the person.
function physicalAndDepicted(name,event){
  if(!person.test(name))return false
  const clauses=unquote(event.action).split(/[。！？；，,;]/u)
  const screen=/屏幕|录像|影像|照片|相片|电视|画中|画里|视频|投影/u
  if(!clauses.some(c=>screen.test(c)))return false
  return clauses.some((c,i)=>{
    const at=c.indexOf(name)
    if(at<0 || screen.test(c))return false
    const body=c.slice(at+name.length)
    return (i===0 || /^(?:床上|床边|床前|桌前|房间里|现场|现实中|镜头前|窗前|沙发上)的$/u.test(c.slice(0,at))) &&
      (at===0 || i>0) && /^(?:按下|按掉|拿起|接过|抬手|抬头|低头|转脸|转头|转身|伸手|站起|抱起|起身)/u.test(body)
  })
}
export function timedEvidence(doc,shots){
  if(!timedRows(doc) || list(doc.scenes).length)return []
  const reads=doc.events.map(e=>shots.filter(r=>r.line===e.line))
  if(reads.some(a=>a.length!==1))return []
  const rows=reads.flat(),setting=unquote(doc.toneStyle)
  const site=doc.events.some(e=>changeOfScene.test(unquote(e.action)))?null:location(setting,rows)
  return rows.map(({line,visible,voiceOnly,depicted},i)=>({
    kind:'timed',line,raw:doc.events[i].text,header:doc.evidence.toneStyle.text,
    visible:list(visible).filter(n=>!list(voiceOnly).includes(n)&& (!list(depicted).includes(n) || physicalAndDepicted(n,doc.events[i]))),
    scene:site
  }))
}
export function applyTimedEvidence(doc,corrections,register){
  if(!timedRows(doc))return
  if(list(doc.scenes).length)return bindDeclaredSite(doc)
  const rows=corrections.filter(c=>c?.kind==='timed')
  const header=doc.evidence.toneStyle
  if(rows.length!==doc.events.length || rows.some((r,i)=>r.line!==doc.events[i].line || r.raw!==doc.events[i].text || r.header!==header.text))return
  const setting=unquote(doc.toneStyle)
  const text=doc.events.map(e=>unquote(e.action))
  const placeName=rows[0].scene
  const site=placeName && setting.includes(placeName) && rows.every(r=>r.scene===placeName)?
    register('scenes',placeName,header.line,placeName):null
  for(const [i,e] of doc.events.entries()){
    const turns=doc.dialogues.filter(t=>e.dialogueIds.includes(t.id))
    const actors=new Set()
    for(const n of list(rows[i].visible)){
      if(!person.test(n) || /^(?:有人|两人|他们|她们|自己|路人|旁人|旁白|画外音)$/u.test(n) ||
        turns.some(t=>t.mode==='voice_over' && t.speaker===n))continue
      const known=doc.characters.filter(c=>c.aliases.includes(n))
      if(known.length>1)continue
      if(!text[i].includes(n) && !(setting.includes(n) && text.some(t=>t.includes(n))))continue
      if(!known.length && (!setting.includes(n) || !text.some(t=>t.includes(n)) ||
        doc.characters.some(c=>c.name.includes(n)||n.includes(c.name))))continue
      const actor=known[0] || register('characters',n,header.line)
      actors.add(actor.id)
    }
    for(const t of turns)if(t.characterId && t.mode==='on_screen')actors.add(t.characterId)
    if(site)e.locationId=site.id
    if(actors.size || site){
      e.ledgerCast=[...actors]
      e.refs=[...actors,...(site?[site.id]:[])]
    }
  }
}
