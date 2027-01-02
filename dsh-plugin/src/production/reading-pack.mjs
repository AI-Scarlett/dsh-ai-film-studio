import {auditReading} from './reading-contract.mjs'
import {ACT_KEYS,GATE0_RULES} from './story-acts.mjs'
import {splitUnits} from './import-units.mjs'

export const readingMark='> 全量包阅读版 1.0'
export const chapters=['一、项目与改编边界','二、故事圣经与人物小传','三、独立审查（Gate 0）','四、节拍与大纲',
  '五、场次剧本','六、剧本质检','七、导演分镜表','八、资产清单与双语生图提示词','九、逐单元视频提示词',
  '十、声音与剪辑后期','十一、负面提示词与使用说明','十二、交付核验']
export const projectFields=['故事来源','改编边界','渠道档案','画幅','模态','片型','集数','单集目标秒','成片总时长','时代地点','资产上限','A级角色','核心场景','核心道具','时代禁物','禁用词']
export const boardColumns=['单元','源镜号','成片入出','取用时长','画面与表演','声音与切点']
export const soundColumns=['单元','发声人','声音路线','素材窗','成片窗']
export const gateNames=['开场','动作叙事','伏笔','结尾','资产预算','物理动作','材质逻辑','安全','年代']
export const isReading=text=>/^> 全量包阅读版/mu.test(text)
const cells=s=>s.trim().slice(1,-1).split('|').map(x=>x.trim())
const list=text=>!text || text==='无'?[]:text.split('、').map(x=>x.trim())
const ids=text=>list(text).map(id=>({id}))
const good=s=>s && !/^(?:待填|待补(?:充)?|未知|同上|略|未提供|[-—…]+|TBD)$/iu.test(s)
export function machineData(input){
  const s=input.replace(/&quot;|&#34;/giu,'"').replace(/&#123;|&#x7b;/giu,'{').replace(/&lt;/giu,'<')
  return /(?:\x60{3,}|~{3,})\s*(?:application\/)?json|<!--|<details\b|\{\s*(?:\}|["'“]|[\p{L}_][\w\p{L}.-]*\s*[:：])|\[\s*(?:\]|"(?:[^"\\]|\\.)*"\s*[,\]]|(?:-?\d+(?:\.\d+)?|true|false|null)\s*[,\]])/iu.test(s)
}
export function readProject(text,failures=[]){
  const visible=splitUnits(text.split(/\r?\n/u)).visible
  const heads=visible.flatMap((line,i)=>line.startsWith('## ')?[{line,i}]:[])
  const section=n=>{
    const index=heads.findIndex(h=>h.line==='## '+chapters[n])
    return index<0?[]:visible.slice(heads[index].i+1,heads[index+1]?.i)
  }
  const fields={}
  for(const key of projectFields){
    const rows=section(0).filter(s=>s.startsWith('- '+key+'：'))
    const value=rows[0]?.slice(key.length+3).trim()
    if(rows.length!==1||!good(value))failures.push('项目字段缺失、重复或空白 '+key)
    fields[key]=value
  }
  const story=section(1),acts={}
  let active
  for(const line of story){
    if(/^###/u.test(line)){
      active=ACT_KEYS['一二三四五'.indexOf(line.match(/^### 第([一二三四五])幕/u)?.[1])]
      if(active)acts[active]=''
    }else if(active)acts[active]+=line.trim()
  }
  const bios=story.flatMap(line=>{
    const m=line.match(/^- (CHAR_\w+)｜([^｜]+)｜(.+)$/u)
    return m?[{char_id:m[1],name:m[2],bio:m[3]}]:[]
  })
  const budget=(fields.资产上限||'').split('/').map(Number)
  const world={characters:ids(fields.A级角色),core_scenes:ids(fields.核心场景),core_props:ids(fields.核心道具)}
  const setup={format_type:fields.片型==='连续剧'?'serial':'single',episode_count:Number(fields.集数),
    duration_per_episode_sec:Number(fields.单集目标秒),budget_lock:{a_tier_characters:budget[0],core_scenes:budget[1],core_props:budget[2]}}
  const bible={project_setup:setup,world_and_assets:world,character_bios:bios,five_act_narrative:acts,
    era_env_lock:{exact_era:fields.时代地点,era_tech_rules:{anachronism_blacklist:list(fields.时代禁物)},era_dialogue_rules:{forbidden_modern_slang:list(fields.禁用词)}}}
  return {bible,fields,visible,heads,section}
}

export function checkReading(text,clips,failures,warnings=[]){
  if(typeof text!=='string'){failures.push('阅读版须提交 Markdown');return}
  const fieldErrors=[]
  const doc=readProject(text,fieldErrors)
  const {bible,fields,visible,heads,section}=doc
  if(!isReading(text)&&heads.filter(h=>chapters.includes(h.line.slice(3))).length<5){
    failures.push('全量包缺少阅读版标记和十二章结构，请保留旧稿并迁移副本。未执行依赖章节的检查')
    return
  }
  failures.push(...fieldErrors)
  auditReading(doc,clips,failures,warnings)
  if(visible.filter(s=>s===readingMark).length!==1 || visible.filter(s=>/^# /u.test(s)).length!==1)failures.push('阅读版缺少唯一片名或版本行')
  if(machineData(text))failures.push('阅读版含机器数据、隐藏回执或折叠附件，请改为中文字段和表格')
  if(/〔[^〕\n]+〕|（待补全）|^> (?:草稿|待补)|^缺项[：\s]/mu.test(text))failures.push('阅读版仍有草稿、缺项或模板占位')
  if(heads.length!==chapters.length)failures.push('全量包只允许十二个规定的二级章节')
  for(const [n,name] of chapters.entries()){
    if(heads[n]?.line!=='## '+name)failures.push('章节缺失、重复或顺序错误 '+name)
    if(!section(n).some(s=>!/^\s*(?:#|$|\|[\s:|-]+$)/u.test(s)&&good(s.trim())))failures.push('空章节 '+name)
  }
  const count=bible.project_setup.episode_count
  if(!['单片','连续剧'].includes(fields.片型)||!Number.isSafeInteger(count)||count<1||fields.片型==='单片'&&count!==1||
    !/^\d+\/\d+\/\d+$/u.test(fields.资产上限)||!/^\d+(?:\.\d+)?秒$/u.test(fields.成片总时长))failures.push('片型、集数、成片总时长或资产上限格式错误')
  const goal=count*bible.project_setup.duration_per_episode_sec
  const duration=parseFloat(fields.成片总时长)
  if(Number.isFinite(goal+duration)&&Math.abs(goal-duration)>.0005)warnings.push('目标 '+goal+' 秒，成片 '+duration+' 秒，须核实差额 '+Math.abs(goal-duration)+' 秒')
  if(!section(4).some(line=>/^(?:### )?第\s*[一二三四五六七八九十0-9]+\s*场/u.test(line)))failures.push('第五章缺少可读场次')
  if(!section(3).some(s=>/^\|\s*节拍\s*\|/u.test(s))||section(3).filter(s=>s.startsWith('|')).length<3)failures.push('第四章缺少节拍表或事件行')
  if(!section(9).includes('### 剪辑执行'))failures.push('第十章缺少剪辑执行')
  const assets=section(7).join('\n')
  for(const [k,re] of [['A级角色',/^CHAR_\d+$/u],['核心场景',/^SC(?:ENE)?_\d+$/u],['核心道具',/^PROP_\d+$/u]]){
    const names=list(fields[k])
    if(names.length!==new Set(names).size||names.some(id=>!re.test(id)))failures.push(k+' 编号重复或无效')
    for(const id of names){
      if(re.test(id)&&!new RegExp('\\b'+id+'(?!\\d)','u').test(assets))failures.push('资产清单缺少 '+id)
      if(k==='A级角色'&&bible.character_bios.filter(b=>b.char_id===id&&good(b.bio)).length!==1)failures.push('人物小传缺失或重复 '+id)
    }
  }
  const gate=section(2).filter(s=>s.startsWith('|')).map(cells)
  for(const id of GATE0_RULES){
    const rows=gate.filter(r=>r[0]===id)
    if(rows.length!==1||rows[0].length!==4||!rows[0].every(good)||rows[0][1]!=='PASS')failures.push('独立审查缺少已通过的证据或说明 '+id)
  }
  const board=section(6).filter(s=>s.startsWith('|')).map(cells)
  const rows=board.filter(r=>/^U\d+$/u.test(r[0]))
  if(!board.some(r=>r.join('|')===boardColumns.join('|'))||!clips.length||rows.length!==clips.length||
    rows.some((r,i)=>r.length!==boardColumns.length||!r.every(good)||r[0]!==clips[i].id))
    failures.push('导演分镜表须按顺序覆盖每个单元，含后期卡')
  const voices=clips.flatMap(c=>(c.editRecord?.speech||[]).map(r=>({id:c.id,r,w:c.speechWindows?.[r.line-1]})))
  const sound=section(9).filter(s=>s.startsWith('|')).map(cells)
  const entries=sound.filter(row=>/^U\d+$/u.test(row[0]))
  const same=(value,range)=>Array.isArray(range)&&value?.replace(/\s|秒/gu,'')===range.join('–')
  if(voices.length&&(!sound.some(r=>r.join('|')===soundColumns.join('|'))||entries.length!==voices.length))failures.push('第十章逐句声音表未覆盖全部发声')
  for(const [i,{id,r,w}] of voices.entries()){
    const row=entries[i],route={post:'后配',bridge:'跨切',sync:'同步'}[r.route]
    if(r.route==='sync'&&w&&row?.[2]!== (w.voiceOver?'画外同步':'画内同步'))
      failures.push(id+' 第 '+r.line+' 句 '+w.speaker+' 应为'+(w.voiceOver?'画外':'画内')+'同步，声音表为 '+(row?.[2]||'缺失'))
    if(!row||row[0]!==id||w?.speaker&&row[1]!==w.speaker||!row[2]?.includes(route)||
      r.route!=='post'&&!same(row[3],r.source)||!same(row[4],r.program))
      failures.push(id+' 第 '+r.line+' 句声音表与单元的发声人、路线或时窗不符')
  }
  const block=text.split('## '+chapters[8])[1]?.split('## '+chapters[9])[0]||''
  if((block.match(/^`{3}text\s*$/gmu)||[]).length!==clips.length)failures.push('每单元须有一份独立投喂正文或后期说明')
  const headers=new Set(section(8))
  for(const [i,c] of clips.entries()){
    if(!c.unit || !headers.has(c.header))failures.push(c.id+' 须在第九章按 U 编号交付')
    if(c.postOnly)continue
    if(!c.origin || rows[i]?.[1]!==c.origin)failures.push(c.id+' 源镜号缺失或与分镜表不符')
    if(!c.explicitEdit||!c.editRecord?.takes?.length||!c.editRecord?.sourceVersion)failures.push(c.id+' 缺少成片取用、素材内取用或剪辑版本')
    if(c.vendor!==fields.渠道档案||c.modality!==fields.模态)failures.push(c.id+' 渠道或模态与项目不一致')
    if(!c.editRecord?.states?.length)failures.push(c.id+' 缺跨镜状态')
    if(!c.editRecord?.light)failures.push(c.id+' 缺灯态编号')
    if((c.turns?.length||0)!==(c.editRecord?.speech?.length||0))failures.push(c.id+' 缺逐句声音映射')
    if(!/挂图清单|nativeRef/u.test(c.metadata||''))failures.push(c.id+' 缺挂图清单')
  }
}
