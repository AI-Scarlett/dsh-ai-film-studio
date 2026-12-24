import {speech} from './production/source.mjs'

const list=x=>Array.isArray(x)?x:[]
const clean=x=>String(x??'').trim()
const key=x=>clean(x).normalize('NFC').replace(/[\s\p{P}]/gu,'')
const schema={characters:['character_id','char_id'],props:['prop_id'],scenes:['scene_id']}

// Only the saved registry or a unique name in the locked visual bible can
// establish an identity. A reference inside a shot is never an authority.
export function productionInputs(source={},extracted={}){
  const bible=source.story_development?.bible || source.bible || {}
  const world=bible.world_and_assets || {}
  const archive=source.asset_bible || bible.asset_bible || {}
  const knownAssets={},conflicts=[]
  for(const [kind,keys] of Object.entries(schema)){
    const index=new Map(),names=new Map(),aliases=new Map()
    const identity=row=>clean([...keys,'id','asset_id'].map(k=>row?.[k]).find(Boolean))
    function add(row,proposed=false){
      const id=identity(row),name=clean(row?.name || row?.display_name)
      if(!id)return
      const prior=index.get(id)
      if(prior && name && prior.name && prior.name!==name && !aliases.get(id)?.has(name)){
        conflicts.push('asset_conflict:'+kind+'/'+id)
        return
      }
      if(!proposed && list(row.aliases).length)aliases.set(id,new Set([...aliases.get(id)||[],...row.aliases.map(clean)]))
      if(name && names.has(name) && names.get(name)!==id){
        conflicts.push('asset_name_conflict:'+kind+'/'+name)
        return
      }
      if(proposed && !prior && (!name || !confirmed.has(name)))return
      if(!prior || (!prior.name && name))index.set(id,{id,name})
      if(name)names.set(name,id)
    }
    const profiles=list(archive[kind])
    const confirmed=new Set(profiles.map(x=>clean(x?.name)).filter(Boolean))
    const fromProject=kind==='characters'?source.characters:kind==='scenes'?source.locations:source.items||source.props
    for(const group of [source.knownAssets?.[kind],source.known_assets?.[kind],source.assets?.[kind],fromProject,world[kind==='characters'?kind:'core_'+kind],profiles]){
      for(const item of list(group))add(item)
    }
    const proposals=new Set()
    for(const row of list(extracted[kind==='props'?'items':kind])){
      const id=identity(row)
      if(id && proposals.has(id))conflicts.push('duplicate_asset:'+kind+'/'+id)
      if(id)proposals.add(id)
      add(row,true)
    }
    knownAssets[kind]=[...index.values()]
  }
  return {knownAssets,asset_conflicts:[...new Set([...list(source.asset_conflicts),...conflicts])],
    visual_events:list(bible.visual_events || source.visual_events)}
}

function splitTurns(line){
  // A terminal mark followed by an explicit speaker label starts a new
  // utterance. Keep punctuation, quoted dialogue and the original line id.
  if(!speech(line))return [line]
  return line.split(/(?<=[。！？!?」”])\s*(?=[\p{L}\d·]{1,12}(?:[（(][^）)]{1,12}[）)])?[：:])/u)
}

export function sourceTurns(body){
  const lines=String(body||'').split(/\r?\n/u)
  const first=lines.findIndex(x=>/^\s*(?:#{1,5}\s*)?(?:第\s*[一二三四五六七八九十\d]+\s*场|场景\s*\d+|INT\.|EXT\.)/iu.test(x))
  const turns=[]
  for(const [i,raw] of lines.entries()){
    if(i<first)continue
    const line=raw.trim().replace(/[*#]/gu,'').replace(/^(?:人物)?(?:对白|台词)[：:]\s*/u,'')
    if(/^(?:【(?:时间点|状态锁|档案版本|人物锁|道具锁|场景锁|世界锁)|项目信息|故事梗概|情绪|备注|结尾|版本|第.{1,5}场|承接上一场状态)/u.test(line))continue
    for(const fragment of splitTurns(line)){
      const parsed=speech(fragment)
      if(parsed)turns.push({...parsed,id:'D'+(turns.length+1),line:i+1})
    }
  }
  return turns
}

export function protectedSpeechErrors(seed,body,request={}){
  const sequences=[list(request.locked_dialogues).map(s=>clean(s?.text||s)).filter(Boolean)]
  if(/保留|逐字|不得改|原句|原话/.test(request.requirement||'')){
    const quoted=[...String(seed||'').matchAll(/[“「"]([^”」"\n]+)[”」"]/gu)].map(m=>m[1])
    sequences.push(quoted,sourceTurns(seed).map(t=>t.text))
  }
  // Explicit locks and source extracts can refer to the same occurrence.
  // Enforce order and repeated occurrences independently in each sequence.
  const errors=new Set()
  for(const sequence of sequences){
    let cursor=0
    for(const text of sequence){
      const at=body.indexOf(text,cursor)
      if(at===-1)errors.add('缺少锁定原句：'+text)
      else cursor=at+text.length
    }
  }
  return [...errors]
}

// At the screenplay boundary there are named speakers. Story prose may
// still quote speech without a dialogue label, so only apply this here.
export function screenplaySpeechErrors(seed,body,request={}){
  const explicit=list(request.locked_dialogues)
  const preserve=/保留原句|原话|逐字|不得改.*(?:台词|对白)/u.test(request.requirement||'')
  const expected=explicit.length?explicit:preserve?sourceTurns(seed):[]
  const errors=protectedSpeechErrors(seed,body,request)
  if(!expected.length)return errors
  const turns=sourceTurns(body)
  let cursor=0
  for(const row of expected){
    const text=clean(row?.text||row)
    if(!text)continue
    const at=turns.findIndex((t,i)=>i>=cursor && t.text===text &&
      (!row.speaker || row.speaker===t.speaker || row.alias===t.speaker) && (!row.mode || row.mode===t.mode))
    if(at<0)errors.push('锁定发言的说话人、声源、顺序或原句不符：'+[row.speaker,text].filter(Boolean).join(' '))
    else cursor=at+1
  }
  return errors
}

export function compareTurns(document){
  const original=document.screenplay?.body
  const rows=original?sourceTurns(original):list(document.dialogues)
  const pieces=[],missing=[],extra=[],matches=[]
  for(const shot of list(document.shots)){
    for(const line of clean(shot.dialogue?.text || shot.dialogue?.line || shot.dialogue).split(/\n/u).flatMap(splitTurns)){
      if(!line || /^(?:无|无对白|无台词|—|静默)$/u.test(line))continue
      const tagged=speech(line)
      const who=clean(shot.dialogue_speaker||shot.dialogue?.speaker||shot.speaker)
      const speaker=who||tagged?.speaker||''
      const text=key(tagged?.text||line)
      if(!text)continue
      const mode=shot.dialogue_mode || tagged?.mode
      pieces.push({speaker,text,mode,shot:shot.shot_id||shot.id,conflict:who&&tagged&&who!==tagged.speaker})
    }
  }
  let i=0,offset=0
  for(const row of rows){
    const target=key(row.text)
    let pos=0,j=i,start=offset
    const ids=[]
    while(pos<target.length && j<pieces.length){
      const p=pieces[j]
      if(p.conflict || (row.speaker && row.speaker!=='未标注' && (original || p.speaker) && p.speaker!==row.speaker))break
      const off=/voice_over|画外|旁白|独白|\bOS\b|\bVO\b/iu.test(p.mode||p.speaker)
      if(row.mode==='voice_over' && !off || row.mode==='on_screen' && off)break
      const take=Math.min(p.text.length-start,target.length-pos)
      if(p.text.slice(start,start+take)!==target.slice(pos,pos+take))break
      ids.push(p.shot)
      pos+=take;start+=take
      if(start===p.text.length){j++;start=0}
    }
    if(!target || pos!==target.length){missing.push(row);continue}
    i=j;offset=start
    matches.push({id:row.id,line:row.line,speaker:row.speaker,shots:ids})
  }
  if(original)for(const p of pieces.slice(i))extra.push(p.shot)
  return {rows,missing,extra,matches}
}

export function anchorMatches(body,shot){
  const anchor=clean(shot.script_anchor||shot.source_text)
  if(!anchor)return false
  if(!body)return true
  let source=body
  if(shot.timeline_id && /【时间点】/u.test(body)){
    const parts=body.split(/^[ \t]*【时间点】/mu).slice(1)
    const match=parts.filter(p=>p.trim().split(/[｜|\s]/u)[0]===shot.timeline_id)
    if(match.length!==1)return false
    source=match[0]
  }
  return /[\p{L}\p{N}]/u.test(anchor) && anchor.split(/\r?\n/u).every(s=>source.includes(s.trim()))
}
