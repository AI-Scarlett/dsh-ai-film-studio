// Read-only review aids. Do not persist offsets, grant patch permissions or
// count any match here as proof of a motive, a speaker or a payoff.
const clean=value=>typeof value==='string'?value.trim():''
const list=value=>Array.isArray(value)?value:[]
const first=(s,n)=>Array.from(s.slice(0,n*2)).slice(0,n).join('')
const last=(s,n)=>Array.from(s.slice(-n*2)).slice(-n).join('')

function currentBody(draft,rendered){
  if(typeof draft.body==='string')return draft.body
  // In a reference-locked review the events contain dialogue IDs. Use the
  // host's rendering of this revision, never the input document or ending.
  if(!list(draft.events).length)return ''
  if(typeof rendered==='string')return rendered
  if(!Array.isArray(rendered)||rendered.length!==draft.events.length ||
    rendered.some((r,i)=>!Array.isArray(r)||r[0]!==i||!clean(r[2])))return ''
  return rendered.map(r=>r[2]).join('\n')
}

function pressure(row,bios){
  const same=(a,b)=>!!clean(a) && clean(a)===clean(b)
  const flags=[]
  if(same(row.choice,row.behavior)||same(row.choice,row.inner))flags.push('取舍与行为或心理同文')
  const peer=bios.findIndex(b=>b!==row && ['A','B'].includes(b?.tier) && same(row.choice,b.choice))
  if(peer>=0)flags.push('与C'+(peer+1)+'取舍同文')
  if([row.inner,row.choice].some(v=>/(?:出身|家境|职业|从小|自幼|家庭).{0,24}(?:注定|天生|必然|只能是|理所当然)/u.test(clean(v))))
    flags.push('核实是否由身份断定性格')
  return flags
}

function moments(body,bios){
  const rows=[]
  for(const [i,row] of bios.entries()){
    if(!['A','B'].includes(row?.tier))continue
    const cue=clean(row.evidence)
    if(cue.length<2 || cue.length>120)continue
    const start=body.indexOf(cue)
    if(start<0)continue
    const flags=pressure(row,bios),id='C'+(i+1)
    if(start!==body.lastIndexOf(cue))rows.push({id,flags:[...flags,'引文多处出现，先辨归属']})
    else{
      const before=last(body.slice(0,start).trimEnd(),18),after=first(body.slice(start+cue.length).trimStart(),20)
      rows.push({id,before,after,...(flags.length?{flags}:{})})
    }
    if(rows.length===8)break
  }
  return rows
}

// Index only the last two sentences against earlier, non-adjacent sentences.
// Prefer known prop names (including short ones) and longer verbatim phrases.
// A repeated name, grammatical fragment or adjacent repetition is weak evidence.
export function storyEchoes(body,bios=[],props=[]){
  if(typeof body!=='string'||body.length>120000)return []
  const sentences=(body.match(/[^。！？!?\r\n]+[。！？!?]*[”」』’]*/gu)||[]).map(clean).filter(Boolean)
  if(sentences.length<3)return []
  const names=list(bios).map(b=>clean(b?.name)).filter(Boolean)
  const items=new Set(list(props).map(p=>clean(p?.name)).filter(v=>Array.from(v).length>=2 && v.length<=16 && !/[\r\n]/u.test(v)).slice(0,64))
  const rows=[]
  for(let i=sentences.length-1;i>=Math.max(2,sentences.length-2);i--){
    const end=last(sentences[i],120),candidates=[...items].filter(v=>end.includes(v))
    for(const text of end.match(/[\p{Script=Han}]{3,}/gu)||[]){
      const token=Array.from(text)
      for(let n=Math.min(10,token.length);n>=3;n--)for(let j=0;j<=token.length-n;j++){
        const v=token.slice(j,j+n).join('')
        if(!/^(?:他|她|他们|她们|自己|然后|这个|那个|于是|还是|已经|这时候|这时|大家|原来|最后|过了|没有)|[的了一把就又着和在]$/u.test(v))candidates.push(v)
      }
    }
    const prior=sentences.slice(0,i-1).join('\n')
    for(const key of [...new Set(candidates)].sort((a,b)=>Number(items.has(b))-Number(items.has(a))||b.length-a.length)){
      if(names.some(v=>key.includes(v)||v.includes(key)) || rows.some(r=>r.key.includes(key)||key.includes(r.key)))continue
      if(!prior.includes(key))continue
      const excerpt=(source,k)=>last(source.slice(0,k),10)+key+first(source.slice(k+key.length),10)
      const earlier=sentences.find(v=>v.includes(key))
      rows.push({key,earlier:excerpt(earlier,earlier.indexOf(key)),later:excerpt(end,end.lastIndexOf(key))})
      break
    }
  }
  return rows
}

export function storyFocus(draft,rendered){
  const body=currentBody(draft||{},rendered)
  if(!body || body.length>120000)return
  const bios=list(draft.character_bios)
  const choices=moments(body,bios)
  const echoes=storyEchoes(body,bios,draft.asset_bible?.props)
  const end=last(body.trimEnd(),80)
  const coda=/(?:这(?:就)?是|这才(?:是|明白)|原来|终于懂得|让(?:我们|所有人)明白).{0,14}(?:爱|亲情|温暖|幸福|人生|意义|道理)|(?:泪如雨下|泪流满面|热泪盈眶|感动不已)/u.test(end)
  if(!choices.length && !echoes.length && !coda)return
  return {...(choices.length?{choices}:{}),...(echoes.length?{echoes}:{}),...(coda?{coda:end}:{})}
}
