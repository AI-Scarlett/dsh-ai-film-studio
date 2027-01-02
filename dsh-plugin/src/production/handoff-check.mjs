import {isReading} from './reading-pack.mjs'
import {dialogueLines} from './dialogue-lines.mjs'
import {GATE0_RULES, ACT_KEYS, namedActs} from './story-acts.mjs'
import {precheckStoryBible,findBible,scriptLocks} from './story-precheck.mjs'
import {precheckScript} from './script-precheck.mjs'
import {splitUnits} from './import-units.mjs'

const sections={
  故事圣经:/故事圣经|story[-_ ]bible/iu,
  独立审查:/^(?:[一二三四五六七八九十0-9]+[、. ]\s*)?(?:gate\s*0|独立审查)|gate0-reviewer/iu,
  节拍或大纲:/节拍|大纲/u,
  场次剧本:/^(?!.*(?:质检|审核|复盘|附录)).*(?:场次剧本|分场剧本|拍摄剧本|screenwriter|(?:^|、)剧本(?:正文)?$)/iu,
  剧本质检:/剧本质检|剧本逻辑质检|script-qc/iu,
  资产清单:/资产(?:表|清单|提取|登记)|asset-lead/iu,
  双语提示:/双语|生图提示/u,
  分镜:/分镜|storyboard/iu,
}
const clean=s=>s.replace(/[*\x60]/gu,'').trim()
function gateCheck(lines,bible,failures,warnings){
  const sources=[]
  const collect=v=>{
    if(typeof v==='string')sources.push(v)
    else if(v && typeof v==='object')Object.values(v).forEach(collect)
  }
  for(const [key,value] of Object.entries(bible??{}))
    if(!['state_transitions','character_bios','story_body'].includes(key))collect(value)
  const acts=namedActs(bible?.five_act_narrative)
  const scope={DRAMA_SLOW_OPENING:ACT_KEYS[0],DRAMA_FLAT_ENDING:ACT_KEYS[4]}
  const seen=new Set(),invalid=[]
  let evidence=-1,verified=0
  for(const raw of lines){
    if(!raw.trim().startsWith('|'))continue
    const cells=raw.trim().split('|').map(clean)
    const header=cells.findIndex(c=>/evidence|证据|依据|支撑原文/iu.test(c))
    const rule=cells.find(c=>GATE0_RULES.includes(c))
    if(!rule){if(header>=0)evidence=header;continue}
    if(seen.has(rule))warnings.push('Gate 0 重复规则 '+rule)
    seen.add(rule)
    if(cells.includes('FAIL'))failures.push('Gate 0 '+rule+' 明确未通过')
    else if(!cells.includes('PASS'))warnings.push('Gate 0 '+rule+' 未给出有效结论')
    const value=cells[evidence]||''
    const strings=scope[rule]?[acts?.[scope[rule]]]:sources
    if([...value].length<2 || [...value].length>60 || !strings.some(s=>typeof s==='string' && s.includes(value)))
      invalid.push(rule)
    else verified++
  }
  const absent=GATE0_RULES.filter(id=>!seen.has(id))
  if(absent.length)warnings.push('Gate 0 缺少规则 '+absent.join('、'))
  if(invalid.length)warnings.push('Gate 0 证据需从单个原文字段连续摘录 2–60 字，说明另列。请复核 '+invalid.join('、'))
  return {rules:seen.size,verified}
}

function verifyBodies(lines,bible,warnings,failures){
  const marks=lines.flatMap((s,i)=>{
    const m=s.match(/^(?:#{2,5}\s+|\*\*)第\s*([一二三四五六七八九\d]+)\s*幕/u)
    return m?[{i,n:'一二三四五'.indexOf(m[1])+1||Number(m[1])}]:[]
  })
  if(!marks.length){warnings.push('未识别可与附录核对的五幕正文');return 0}
  if(marks.length!==5 || marks.some(({n},i)=>n!==i+1))failures.push('正文五幕缺项、重复或顺序不正确')
  const acts=namedActs(bible?.five_act_narrative)
  let verified=0
  for(const {i,n} of marks){
    let body=''
    for(let j=i+1;j<lines.length;j++){
      if(/^(?:\*\*第|##|---|[-*]\s+\*{0,2}(?:节拍表|节拍清单|大纲))/u.test(lines[j]))break
      body+=lines[j].trim()
    }
    if(!body)failures.push('第'+n+'幕正文为空')
    else if(acts?.[ACT_KEYS[n-1]] && body!==acts[ACT_KEYS[n-1]].replace(/\r?\n/gu,''))
      warnings.push('第'+n+'幕正文与故事 JSON 不一致')
    else if(acts?.[ACT_KEYS[n-1]])verified++
  }
  return verified
}

// --full also accepts a standalone production pack. --all explicitly asks
// for the upstream stages, even if the document has lost its headings.
export function checkHandoff(input,parsed,all,failures,warnings,spec){
  if(typeof input!=='string'){
    if(all)failures.push('全案检查需要含章节和故事附录的 Markdown，结构化制片包请使用 --full')
    return
  }
  const {visible}=parsed??splitUnits(input.split(/\r?\n/u))
  const heads=visible.flatMap((raw,i)=>/^#{1,3}\s+/u.test(raw)?[{i,title:clean(raw.replace(/^#+\s+/u,''))}]:[])
  const find=re=>heads.find(h=>re.test(h.title))
  const gate=find(sections.独立审查)
  if(!all && !gate && !find(sections.故事圣经) && !find(/全案交付包|全量交付包/u))return
  for(const [name,re] of Object.entries(sections)){
    if(name==='双语提示' && spec?.assets>0 && spec.bilingual>=spec.assets && !spec.missingBilingual?.length)continue
    if(!find(re))failures.push('全案缺少章节 '+name)
  }
  const bible=findBible(input)
  const story=bible?precheckStoryBible(bible):null
  if(!story)warnings.push('全案缺少可解析的故事圣经 JSON，无法核验五幕及审查依据')
  else for(const error of story.failures)failures.push('故事 '+error.rule+' '+error.detail)
  const storyHead=find(sections.故事圣经)
  const storyEnd=heads.find(h=>h.i>storyHead?.i && /^##\s/u.test(visible[h.i]))?.i
  const verifiedActs=verifyBodies(storyHead?visible.slice(storyHead.i,storyEnd):[],bible,warnings,failures)
  const lists=heads.filter(h=>/^(?:[一二三四五六七八九十\d]+[、.]\s*)?(?:逐句台词|对白清单|台词清单|逐句对白|对白汇总)(?:$|[（(：:])/u.test(h.title))
  if(lists.length && find(sections.场次剧本)){
    const turns=dialogueLines(input)
    for(const h of lists){
      const end=heads.find(next=>next.i>h.i)?.i
      const ledger=dialogueLines(visible.slice(h.i+1,end).join('\n'))
      if(!ledger.length)warnings.push('未识别可比对的台词清单，请核对场次剧本')
      else if(ledger.length!==turns.length || ledger.some((t,i)=>t.speaker!==turns[i].speaker ||
        t.text!==turns[i].text || !!t.voiceOver!==!!turns[i].voiceOver))
        warnings.push('台词清单与场次剧本逐句内容、声源或顺序不符，按场次剧本计数')
    }
  }
  const script=precheckScript(input,{
    ...scriptLocks(bible),
    allowSilent:!!find(/剧本.*(?:无对白|无声剧本)|^无对白剧本$/u),
  })
  for(const row of script.failures)failures.push('剧本 '+(row.line?'L'+row.line+' ':'')+row.rule+' '+row.detail)
  for(const row of script.warnings)warnings.push('剧本 L'+row.line+' '+row.rule+' '+row.detail)
  const end=heads.find(h=>h.i>gate?.i && /^##\s/u.test(visible[h.i]))?.i
  const gate0=gateCheck(gate?visible.slice(gate.i,end):[],bible,failures,warnings)
  return {story:story?.ok??null,...(isReading(input)?{actSource:'正文回读',readActs:verifiedActs,verifiedActs:0}:{verifiedActs}),gate0,script:script.ok,speech:script.speechCount,literaryQuestions:script.literaryQuestions||[]}
}
