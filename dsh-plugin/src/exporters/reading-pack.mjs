import {groupMessages} from '../production/reading-contract.mjs'
// Read-only projection. Only public creative fields enter this document.
// The original prompt, signed audit material and technical files stay intact.
import {chapters,readingMark,projectFields,boardColumns,soundColumns,gateNames,machineData} from '../production/reading-pack.mjs'
import {GATE0_RULES,ACT_KEYS,namedActs} from '../production/story-acts.mjs'
import {editSegments} from '../production/edit-map.mjs'
import {editNotes,renderDub} from '../production/reading-edit.mjs'
import {precheckDelivery} from '../production/delivery-precheck.mjs'
import {precheckScript} from '../production/script-precheck.mjs'
import {scriptLocks} from '../production/story-precheck.mjs'
import {parsePack} from '../production/audit.mjs'
import {shotOptics} from '../production/optics.mjs'

const list=x=>Array.isArray(x)?x.filter(v=>v!=null):[]
const str=v=>typeof v==='string'||typeof v==='number'?String(v).trim():''
const field=v=>Array.isArray(v)?v.map(str).filter(Boolean).join('、'):str(v)
const join=items=>items.map(field).filter(Boolean).join(' ｜ ')
const table=(head,rows)=>[head,head.map(()=>'---'),...rows].map(r=>'| '+r.map(v=>(field(v)||'〔待补〕').replaceAll('|','｜').replace(/\r?\n/gu,' ')).join(' | ')+' |').join('\n')
const clock=t=>{
  const ms=Math.round(t*1000)
  return String(Math.floor(ms/60000)).padStart(2,'0')+':'+(ms%60000/1000).toFixed(3).padStart(6,'0')
}
const keys=rows=>rows.map(r=>r.character_id||r.char_id||r.scene_id||r.prop_id||r.id||str(r))
const safe=text=>machineData(text)?'缺项　该段含技术数据，须从原始记录提取可读内容。':text
const section=(text,title,end)=>text.split(title)[1]?.split(end)[0]?.trim()||''
const arrayText=v=>Array.isArray(v)?field(v)||'无':''
function lens(shot){
  const c=shotOptics(shot)
  const labels={shot_size:'景别',focal_length:'焦距',aperture:'光圈',camera_height:'机高',camera_angle:'角度',
    camera_motion:'运镜',composition:'构图',framing_must_include:'必入画',focus_target:'焦点',depth_of_field:'景深',
    lighting:'主光',color_temperature:'色温',lighting_contrast:'反差',light_quality:'光质',shadow_detail:'阴影'}
  return join(Object.entries(labels).map(([k,name])=>{
    const v=field(c[k]?.primary||c[k]?.key_light||c[k])
    return v?name+'='+v:''
  }))
}

export function renderReadingPack({title,story,script,source,boundary,options={},beats,links=[],markdown='',shots=[],issues=[],version,review,task}){
  const b=story?.bible||{},setup=b.project_setup||{},budget=setup.budget_lock||{},era=b.era_env_lock||{}
  const world=b.world_and_assets||{},people=list(world.characters).filter(c=>!c.tier||c.tier==='A')
  const acts=namedActs(b.five_act_narrative),checks=list(story?.review?.checks)
  const clean=markdown.split('\n## 独立场记回溯（文字草稿）')[0]
  const clips=parsePack(clean),board=[],units=[],sound=[],lights=new Map()
  const first=clips[0],stop=clips.at(-1)?.endSec
  const cap=[budget.a_tier_characters??budget.max_a_tier_characters,budget.core_scenes??budget.max_core_scenes,budget.core_props??budget.max_core_props]
  const serial=setup.format_type??story?.input?.format_type??(budget.series!=null?(budget.series?'serial':'single'):null)
  const data=[setup.inspiration_source||source,boundary,first?.vendor||options.vendor,options.aspect_ratio,first?.modality||options.modality,
    serial==='serial'?'连续剧':serial==='single'?'单片':'',setup.episode_count??budget.episodes??story?.input?.episode_count,
    setup.duration_per_episode_sec??story?.input?.duration_per_episode_sec??options.targetSec,Number.isFinite(stop)?stop+'秒':'',era.exact_era,
    cap.every(Number.isInteger)?cap.join('/'):'',keys(people),keys(list(world.core_scenes)),keys(list(world.core_props)),
    arrayText(era.era_tech_rules?.anachronism_blacklist),arrayText(era.era_dialogue_rules?.forbidden_terms??era.era_dialogue_rules?.forbidden_modern_slang)]
  const about='- 生成工具：DSH 影视工作室 1.18.27\n'+projectFields.map((k,i)=>'- '+k+'：'+(field(data[i]).replace(/\r?\n/gu,' ')||'〔待补〕')).join('\n')
  const bios=list(b.character_bios).map(r=>{
    const id=r.char_id||r.character_id||keys(list(world.characters).filter(p=>p.name===r.name))[0]||r.tier
    return '- '+[id,r.name,r.bio||join([r.background,r.portrait,r.inner,r.relationships,r.choice,r.behavior])].join('｜')
  })
  const storyText=[setup.logline,era.visual_tone,'### 人物小传',bios.join('\n')||'〔待补〕',
    ...ACT_KEYS.flatMap((k,i)=>['### 第'+'一二三四五'[i]+'幕',acts?.[k]||'〔待补〕'])].filter(Boolean).join('\n\n')
  const gate=table(['规则 ID','状态','证据','说明'],GATE0_RULES.map((id,i)=>{
    const rows=checks.filter(r=>r.rule_id===id),r=rows.length===1?rows[0]:null
    return [id,r?.status||'待核',r?.evidence,join([gateNames[i],r?.fix_instruction||r?.explanation])]
  }))
  const outline=list(story?.structure?.episode_outlines).map(o=>join([o.episode_no,o.summary,o.ending_cliffhanger]))
  const rhythm=list(story?.structure?.beat_sheet??beats).map(r=>{
    const mapped=new Set(list(links).filter(l=>l.beat_id===r.beat_id||list(r.event_ids).includes(l.event_id)).flatMap(l=>list(l.source_ids)))
    const units=list(shots).flatMap((s,i)=>r.beat_id&&s.beat_id===r.beat_id||list(s.eventIds).some(id=>mapped.size?mapped.has(id):list(r.event_ids).includes(id))?['U'+String(i+1).padStart(2,'0')]:[])
    return [r.beat_id,units,join([r.key_event||r.description||r.summary||str(r),r.cliffhanger]),join([r.involved_scene_id,r.involved_prop_ids])]
  })
  const body=str(script).replace(/^#{1,2} /gmu,'### ')
  const qc=precheckScript(body,scriptLocks(b))
  const report=['对白 '+qc.dialogueCount+' 句，画外 '+qc.voiceOverCount+' 句，锁定 '+qc.lockedCount+' 句。',
    '本地剧本检查有 '+qc.failures.length+' 项阻断，'+qc.warnings.length+' 项待核。',
    ...[...qc.failures,...qc.warnings].map(r=>'- '+join([r.line,r.detail])),str(review?.summary)].filter(Boolean).join('\n\n')
  const assets=section(clean,'## 一、素材资产提示词','## 二、视频生成提示词')||'缺项　未取得资产清单。'
  const negative=section(clean,'## 三、通用负面提示词','## 四、使用说明')
  const post=section(clean,'<summary>制作附录：图片、声音与剪辑（不复制到视频正文）</summary>','</details>')
  const masks=section(clean,'### 后期遮罩秒数表','\n#').split('<details>')[0].trim()
    .replace(/\[([\d., ]+)\]/gu,(_,s)=>'对角坐标（'+s.replaceAll(',','，')+'）')
  const byId=new Map(list(shots).map(s=>[s.id||s.shot_id,s]))
  for(const [i,c] of clips.entries()){
    const original=byId.get(c.id)||{},shot=original.shotIR?.director||original
    const id='U'+String(i+1).padStart(2,'0'),time=clock(c.startSec)+'–'+clock(c.endSec)
    const record=c.editRecord||{},scene=shot.scene_id||original.spatial?.sceneId
    const optics={...shot,...original.shotIR?.camera}
    const light=record.light||optics.lighting_id
    if(light&&scene)lights.set(scene+' '+light,[scene,light,optics.lighting?.key_light||optics.lighting,optics.color_temperature,optics.lighting_contrast,optics.light_quality,optics.shadow_detail])
    const cue=join([shot.sound_design||original.audio?.sfx,shot.edit_cue||original.spatial?.transition])
    const origin=original.sourceShotId||c.id
    board.push([id,origin,time,Number((c.endSec-c.startSec).toFixed(3))+'秒',shot.action||original.action||c.title,cue])
    const refs=c.metadata?.match(/^- 挂图清单：.*$/mu)?.[0]
    const notes=editNotes({...record,light,sourceVersion:record.sourceVersion??(str(version)||undefined),
      takes:record.takes??(c.durationSec===c.endSec-c.startSec?[[0,c.durationSec]]:undefined)})
    const line=c.audio?.speechRoute==='post'?renderDub([c.audio.speaker,c.audio.dialogue]):''
    const window=c.speechWindow
    const voice=window?'剪入后 '+window.startSec+'–'+window.endSec+'秒':''
    if(window||line||original.audio?.dialogue||c.dialogue){
      const route=line?'后配':c.mode==='voice_over'?'画外同步':'画内同步'
      const span=window&&[window.startSec,window.endSec]
      const program=span?.map(v=>Number((v+c.startSec).toFixed(3)))
      const segment=editSegments(c,()=>{}).find(s=>program && s.program[0]<=program[0]&&s.program[1]>=program[1])
      const source=segment&&program.map(v=>Number((v-segment.program[0]+segment.source[0]).toFixed(3)))
      const speaker=c.audio?.speaker||original.audio?.speaker||original.speaker
      sound.push([id,speaker,route,line?'无':source?.join('–'),program?.join('–')])
      if(program&&(source||line))notes.push(...editNotes({speech:[{line:1,route:line?'post':'sync',source:line?undefined:source,program}]}))
    }
    const prompt=c.copy_prompt||c.prompt
    units.push(['### '+id+' ['+c.durationSec+'s] [vendor='+str(c.vendor)+'] [modality='+str(c.modality)+'] 原镜 '+origin,
      '- 成片取用 '+time,...notes,refs,'- 摄影参数：'+(lens(optics)||'〔待补〕'),
      '- 状态继承：'+(join([shot.prop_handoff,shot.spatial_lock?.match_in,shot.spatial_lock?.match_out])||'〔待补〕'),
      voice&&'- 发声预排：'+voice,line,
      c.draft||c.unitIssues?.length?'**待修复草稿，勿投喂**':'**投喂正文**',
      prompt&&!machineData(prompt)?'\x60\x60\x60text\n'+prompt+'\n\x60\x60\x60':'缺项　没有可读投喂正文。'].filter(Boolean).join('\n'))
  }
  const voiceTable=sound.length?table(soundColumns,sound):'未读到发声记录，须与剧本核实。'
  const registry=table(['场景 ID','灯态','主光','色温','反差','光质','阴影'],[...lights.values()])
  const sections=[about,storyText,gate,[...outline,rhythm.length?table(['节拍','单元','事件与变化','场景和道具'],rhythm):'缺项　缺少节拍表。'].join('\n\n'),body,report,
    table(boardColumns,board),[lights.size?registry:'缺项　未取得场景灯光表。',assets].join('\n\n'),units.join('\n\n'),
    ['### 逐句声音表',voiceTable,'### 剪辑执行','发声窗均为预排。剪辑顺序与取用时码见第七章。',post,masks&&'### 遮罩任务与时码\n'+masks,...clean.split('\n').filter(l=>l.startsWith('- 原文字幕｜'))].filter(Boolean).join('\n\n'),
    [negative||'缺项　未取得负面提示词。','先核定图片并按每镜清单上传。只复制投喂正文，后配和贴字按第十章执行。'].join('\n\n'),
    ['本地文字核验，实图、实投和成片均须另行确认。',...list(issues).map(r=>'- '+join([r.clipId,r.message||str(r)]))].join('\n')]
  const header=['# '+safe(str(title).replace(/[\r\n]+/gu,' ')||'未命名项目')+' · 全量包 · '+safe(str(first?.vendor||options.vendor)),readingMark]
  const content=chapters.map((name,i)=>{
    const body=safe(sections[i].trim()||'缺项　未取得本章材料。')
    const text=body.split('\x60\x60\x60').map((s,n)=>n%2?s:s.replace(/^#{1,2} /gmu,'### ')).join('\x60\x60\x60')
    return '## '+name+'\n\n'+text
  }).join('\n\n')
  const preview=[...header,content].join('\n\n')
  const check=precheckDelivery(preview,{reading:true,task})
  const state=v=>({passed:'通过',blocked:'有阻断',review_required:'待核'})[v]
  const {text,channel}=check.evidence.layers
  const notes=groupMessages([...check.failures,...check.warnings]).map(v=>'- '+safe(v.replaceAll('JSON','内部记录')))
  return [...header,'> 草稿 · 合订前检查 '+check.failures.length+' 项阻断，'+check.warnings.length+' 项待核。详见第十二章。',content,
    '候选内容检查　文字'+state(text)+'，渠道'+state(channel)+'。本稿未经批准，不自动投喂。缺项按镜号交对应岗位处理。',
    ...check.evidence.proof.events.rows.map(e=>'- 剧情核对　'+safe(e.id)+' ｜ '+(e.origin==='task'?'任务指定':'文本线索')+' ｜ '+(e.hits.map(h=>h.id+' '+h.at+(h.end===h.at?'':'–'+h.end)+'秒').join('、')||'未定位')),
    notes.join('\n')].join('\n\n')+'\n'
}
