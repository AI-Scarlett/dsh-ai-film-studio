import {createHash} from 'node:crypto'
import {profileRule,profileErrors,profileTerms,limitedRole} from './story-profiles.mjs'
import {clockRule,resolveClock} from './story-clock.mjs'
import {inspectLocks,lockLines} from './visual-lock.mjs'
import {resolveWorldLock} from './world-lock.mjs'

export const bibleRule=`必须同时交付 asset_bible 对象，含 world、characters、scenes、props、timeline。${clockRule}
每个时间点对应一个叙事场次，id 用 T01、T02 等。年龄基准为角色在实际时间最早的出场日。跨日期角色必须给生日，长跨度成长、衰老和季节换装用 changes 明示年龄外观、体型身高、声音、衣着、气象及环境变化；不能把冬景、未来伤痕带入夏天或闪回。人物跨季出场或同一场景跨季重现必须声明 costume 或 weather 的变化，若服装或天气未变则在该时间点 season_reason 中给出具体原因。虚构时间可设计具体日期供确认，不得篡改原文事实。
${profileRule}`
const kinds=['characters','scenes','props']
const keys={characters:['age','height','build','face','hair','costume'],scenes:['size','layout','fixtures'],props:['size','color','material','shape']}
const labels={characters:'人物',scenes:'场景',props:'道具'}
const seasons={春季:'spring',夏季:'summer',秋季:'autumn',冬季:'winter',雨季:'rainy season',旱季:'dry season',干季:'dry season',湿季:'wet season'}
const bad=message=>Object.assign(new Error(message),{code:'ASSET_BIBLE_INVALID',status:400})
function coreLine(kind,item) {
  const role=kind==='characters' && limitedRole(item)
  if(role) return `【人物锁】${[item.name,role.label,...role.keys.slice(1).map(k=>item[k]),role.keys.map(k=>item.en[k]).join(', ')].join('｜')}`
  const zh=keys[kind].map(k=>k==='age'?`${item.age}岁`:item[k])
  const en=[item.en.name,...keys[kind].map(k=>k==='age'?`${item.age} years old`:item.en[k] || item[k])]
  return `【${labels[kind]}锁】${[item.name,...zh,en.join(', ')].join('｜')}`
}
function spec(kind,item,snapshot={}) {
  const state=snapshot.state || {}
  const result={kind,name:item.name,...profileTerms(kind,item,state,snapshot.age),profile:true}
  if(kind==='characters') {
    result.voice=[item.language,item.accent,state.voice?.value || item.voice,item.speech].filter(v=>v && v!=='待确认').join('，')
    result.voice_en=[item.en.language,item.en.accent,state.voice?.en || item.en.voice,item.en.speech].filter(v=>v && v!=='pending').join(', ')
    result.ethnicity=item.ethnicity==='待确认' || item.ethnicity==='不适用'?'':item.ethnicity
    result.cultural_style=item.culture==='待确认'?'':item.culture
    const voice=state.voice?.value || item.voice
    result.rate=/快速|语速快|急促|偏快/.test(voice)?'fast':/缓慢|慢速|语速慢|偏慢/.test(voice)?'slow':'normal'
    result.age=snapshot.age ?? item.age
    if(limitedRole(item)) result.appearance_type=item.appearance_type
  }
  return result
}
const canonical=(_,v)=>v && typeof v==='object' && !Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v
export function prepareBible(bible) {
  const errors=profileErrors(bible)
  const clock=resolveClock(bible)
  errors.push(...clock.errors)
  const plan={errors,frames:clock.frames,lines:[],rows:[],bible}
  if(errors.length) return plan
  const {frames,lines,rows}=plan
  for(const f of frames) {
    if(!/^[a-zA-Z0-9_-]{1,60}$/.test(f.id)) errors.push(`时间点编号格式错误：${f.id}`)
    if(!seasons[f.season] && !/^[a-z ]+$/i.test(f.season)) errors.push(`${f.id}：请明确雨季、旱季或英文季节名`)
  }
  for(const kind of kinds) for(const item of bible[kind]) {
    const dates=frames.filter(f=>kind==='scenes'?f.scene===item.name:f[kind].some(x=>x.name===item.name)).sort((a,b)=>a.date.localeCompare(b.date))
    if(!dates.length) errors.push(`${item.name}没有对应的时间点`)
    const limited=kind==='characters' && limitedRole(item)
    if(kind!=='props' && !limited) for(const [i,frame] of dates.entries()) {
      if(!i || dates[i-1].season===frame.season) continue
      const event=bible.timeline[frames.indexOf(frame)]
      const field=kind==='characters'?'costume':'weather'
      const changed=event.changes?.some(c=>c.kind===kind && c.name===item.name && c.field===field)
      if(!changed && !/^(?!待确认|不详|无$).{3,}/u.test(String(event.season_reason || '').trim())) errors.push(`${frame.id} ${item.name}跨季，请更新${field}或填写不变原因 season_reason`)
    }
    if(kind==='characters' && dates.length && !limited) {
      const age=dates[0].characters.find(x=>x.name===item.name).age
      if(age!==null && age!==item.age) errors.push(`${item.name}在${dates[0].date}应为${age}岁，基准年龄不符`)
      if(age===null && dates[0].date!==dates.at(-1).date) errors.push(`${item.name}跨日期出场，须确认出生日期再计算周岁`)
    }
    lines.push(coreLine(kind,item))
    rows.push(spec(kind,item))
  }
  if(!bible.props.length) lines.push('【道具锁】无')
  errors.push(...inspectLocks(lines).errors)
  plan.version=createHash('sha256').update(JSON.stringify(bible,canonical)).digest('hex').slice(0,20)
  plan.world=resolveWorldLock({...bible.world,exact_era:bible.world.era})
  return plan
}
export function requireBible(bible) {
  const plan=prepareBible(bible)
  if(plan.errors.length) throw bad(plan.errors.join('；'))
  return plan
}
export function marker(f) { return `【时间点】${f.id}｜${f.date}｜${f.season}｜${f.scene}` }
export function timelineBrief(plan) {
  return plan.frames.map(f=>`${marker(f)} ${f.characters.map(c=>c.name+(c.age==null?'':`${c.age}岁`)).join('、')} ${JSON.stringify({人物:f.characters,道具:f.props,环境:f.scene_state})}`).join('\n')
}
export function stampScript(text,plan) {
  // Models write drama, not a second copy of the authoritative profiles.
  const body=text.replace(/^\s*【档案版本】[^\n]*$/gmu,'').trim()
  const prefix=[`【档案版本】${plan.version}`,...(!lockLines(body).length?plan.lines:[])]
  const start=body.search(/^\s*(?:第\s*[一二三四五六七八九十百0-9]+\s*场|场景\s*\d+|【场景(?!锁))/mu)
  const at=start<0?0:start
  return [body.slice(0,at).trim(),...prefix,body.slice(at).trim()].filter(Boolean).join('\n')
}
export function scriptErrors(text,plan) {
  if(!plan) return /【档案版本】|【时间点】/.test(text)?['缺少对应资产圣经，请使用完整交接数据']:[]
  const errors=[]
  if(!text.includes(`【档案版本】${plan.version}`)) errors.push('资产圣经版本与剧本不一致，请按已确认档案重新编剧')
  const tags=text.split(/\r?\n/).map(s=>s.trim()).filter(s=>s.startsWith('【时间点】'))
  if(tags.join('\n')!==plan.frames.map(marker).join('\n')) errors.push('时间点顺序、日期、季节或地点与故事不一致')
  const blocks=text.split(/^[ \t]*【时间点】[^\n]*$/mu).slice(1)
  for(const [i,block] of blocks.entries()) {
    const f=plan.frames[i]
    if(!f) continue
    const lock=block.split('\n').find(s=>s.includes('【状态锁】')) || ''
    const place=lock.match(/地点[：:]\s*([^；;|]+)/)?.[1]?.trim()
    if(place && !place.includes(f.scene)) errors.push(`${f.id}状态锁地点应为${f.scene}`)
    const dates=lock.match(/\d{4}-\d\d-\d\d/g) || []
    const seasons=lock.match(/[春夏秋冬]季/g) || []
    if(dates.some(d=>d!==f.date) || seasons.some(s=>s!==f.season)) errors.push(`${f.id}状态锁日期或季节冲突`)
    for(const c of f.characters) {
      const person=plan.bible.characters.find(a=>a.name===c.name)
      for(const line of block.split('\n')) {
        const tail=line.split(c.name)[1]
        if(!tail) continue
        const age=tail.match(/^[（(，,、\s]*(?:年龄[：:]?|现年|今年)?\s*(\d+)岁/)?.[1]
        if(age && Number(age)!==(c.age??person.age)) errors.push(`${f.id} ${c.name} 周岁冲突`)
      }
    }
  }
  if(lockLines(text).join('\n')!==plan.lines.join('\n')) errors.push('剧本基准设定与故事档案不一致')
  return errors
}
export function assertScript(text,plan) {
  const errors=scriptErrors(text,plan)
  if(errors.length) throw bad(errors.join('；'))
}
export function frameSpecs(plan,f) {
  const rows=[]
  for(const kind of kinds) {
    const list=kind==='scenes'?[{name:f.scene,state:f.scene_state}]:f[kind]
    for(const x of list) rows.push(spec(kind,plan.bible[kind].find(a=>a.name===x.name),x))
  }
  return rows
}

// Models restart their numbering in each chunk. Reconcile local references by
// exact name before merging, without changing IDs already used by other shots.
export function bindChunk(payload,frame,merged,registry={}) {
  const out={...payload,shots:payload.shots.map(s=>({...s,timeline_id:frame.id}))}
  for(const [key,idKey,field] of [['characters','character_id','character_ids'],['items','prop_id','prop_ids'],['scenes','scene_id','scene_id']]) {
    const idOf=x=>String(x?.[idKey] || x?.id || x?.asset_id || x?.name || '')
    const established=registry[key==='items'?'props':key] || []
    const names=new Map([...merged[key],...established].filter(x=>x.name).map(x=>[x.name,idOf(x)]))
    const used=new Set(names.values()), local=new Map()
    const list=payload[key] || (key==='items'?payload.props:null) || []
    out[key]=list.map(item=>{
      const raw=idOf(item)
      let id=names.get(item.name) || raw
      if(!names.has(item.name) && used.has(id)) {
        let n=used.size+1
        do {id=`${key}_${n++}`} while(used.has(id))
      }
      if(local.has(raw) && local.get(raw)!==id) throw bad(`${frame.id} 资产编号重复：${raw}`)
      names.set(item.name,id); used.add(id); local.set(raw,id); local.set(item.name,id)
      return {...item,id,[idKey]:id}
    })
    const resolve=id=>local.get(String(id)) || names.get(id) || id
    if(field==='scene_id') {
      for(const shot of out.shots) shot.scene_id=resolve(shot.scene_id || shot.scene || frame.scene)
      if(Array.isArray(payload.beats)) out.beats=payload.beats.map(b=>({...b,scene_id:resolve(b.scene_id)}))
    } else for(const shot of out.shots) {
      if(Array.isArray(shot[field])) shot[field]=shot[field].map(resolve)
      if(key==='items' && Array.isArray(shot.prop_states)) shot.prop_states=shot.prop_states.map(p=>({...p,prop_id:resolve(p.prop_id)}))
    }
  }
  return out
}
export function applyTimeline(shots,plan,{coverage=false}={}) {
  const seen=new Set(), errors=[]
  let last=-1
  for(const shot of shots) {
    const i=plan.frames.findIndex(f=>f.id===shot.timeline_id)
    if(i<0) {errors.push(`${shot.shot_id} 未关联有效剧情时间点`);continue}
    const f=plan.frames[i], all=frameSpecs(plan,f)
    if(i<last) errors.push(`${shot.shot_id} 时间点与叙事顺序不符`)
    if(last!==-1 && last!==i) {
      shot.independent_start=true
      shot.connect_prev=false
      shot.prev_shot_id=''
      shot.start_frame_ref=''
      shot.frame_continuity='independent'
    }
    last=i
    const terms=[]
    for(const ref of shot.visual_specs || []) {
      if(ref.kind==='time') continue
      const row=all.find(a=>a.kind===ref.kind && a.name===ref.name)
      if(!row) errors.push(`${f.id} 不应出现${ref.name}`)
      else {terms.push(row);seen.add(`${f.id}:${row.kind}:${row.name}`)}
    }
    if(!terms.some(a=>a.kind==='scenes')) errors.push(`${f.id} 缺少场景 ${f.scene}`)
    const date=`${f.date} ${f.season}`
    terms.unshift({kind:'time',name:f.id,zh:date,en:`${f.date} ${seasons[f.season] || f.season}`})
    shot.visual_specs=terms
    shot.story_date=f.date
    shot.season=f.season
    const scene=plan.bible.scenes.find(a=>a.name===f.scene)
    shot.world_defaults={...plan.world,exact_era:f.date.slice(0,4)+'年',lighting:f.scene_state.lighting?.value || scene.lighting,costume:'',ethnicity:'',cultural_style:''}
    shot.global_env_lock={...(typeof shot.global_env_lock==='object'?shot.global_env_lock:{}),location:f.scene,time:date,weather:f.scene_state.weather?.value || scene.weather,lighting:shot.world_defaults.lighting}
    if(shot.dialogue_speaker) {
      const speaker=all.find(a=>a.kind==='characters' && a.name===shot.dialogue_speaker)
      if(speaker) {
        shot.voice_profile={timbre:speaker.voice,timbre_en:speaker.voice_en,speaking_rate:speaker.rate}
        shot.speech_rate=speaker.rate
      }
    }
  }
  if(coverage) for(const f of plan.frames) for(const r of frameSpecs(plan,f)) {
    if(!seen.has(`${f.id}:${r.kind}:${r.name}`)) errors.push(`${f.id} 分镜缺少${r.name}`)
  }
  if(errors.length) throw bad([...new Set(errors)].join('；'))
}
