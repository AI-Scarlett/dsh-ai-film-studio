// Import external timed U-sections as evidence. Never execute pasted commands,
// annex examples, quality checklists or emergency replacement prompts.
import {aliasErrors,readCopy} from '../exporters/copy-prompt.mjs'
import {dialogueLines} from './dialogue-lines.mjs'

const seconds = t => t.split(':').reduce((v,n)=>v*60+Number(n),0)
const spoken = text => [...text.matchAll(/([\p{L}\p{N}·_]{1,24})(?:[（(][^）)\n]*[）)])?\s*[：:]\s*[“「"]([^”」"\n]+)[”」"]/gu)].filter(([,speaker])=>!/^(?:Sound|SFX|音效|拟音|环境声|环境音)$/iu.test(speaker)).map(([,speaker,text])=>({speaker,text}))
const plain = s=>s.replace(/[\\*\x60]/gu,'').trim()
const norm = s=>s.normalize('NFKC').replace(/[\s\p{P}]/gu,'')
const packHeader=/^#{3,5}\s+(U\d+)\b(.*)$/iu
const timeRange=/(\d+:\d{2}(?:\.\d+)?)\s*[-–—~至]\s*(\d+:\d{2}(?:\.\d+)?)/u
const assetId=/(?:CHAR|SCENE|PROP)_\d+/gu

export function readLongUnits(text) {
  const lines=text.split(/\r?\n/u)
  const units=[]
  let pending=null, fence=false, payload=null
  for(const [i,line] of lines.entries()){
    if (/^ {0,3}\x60{3}/u.test(line)) {
      if(fence && payload){
        pending.prompt=payload.join('\n').trim()
        pending=null
      }
      payload=!fence && pending && /^ {0,3}\x60{3}(?:text|txt)?\s*$/iu.test(line)?[]:null
      fence=!fence
      continue
    }
    if(fence){payload?.push(line);continue}
    if(/^#{1,6}\s/u.test(line)){
      pending=null
      const m=plain(line).match(packHeader)
      if(!m)continue
      const range=m[2].match(timeRange)
      const duration=m[2].match(/(?:^|\s)(\d+(?:\.\d+)?)\s*(?:s\b|秒)/iu)
      const startSec=range?seconds(range[1]):units.at(-1)?.endSec??0
      const durationSec=Number(duration?.[1]||0)
      pending={id:m[1].toUpperCase(),unit:true,imported:true,header:line,headerLine:i+1,prompt:'',metadata:'',
        durationSec,startSec,endSec:range?seconds(range[2]):startSec+durationSec,dialogueIds:[],eventIds:[]}
      units.push(pending)
    }else if(pending) pending.metadata+=line+'\n'
  }
  const seen=new Set(),owners=new Map(),aliases=new Map()
  for(const [i,u] of units.entries()){
    const prompt=u.prompt
    const firstLine=prompt.split('\n')[0]
    const spec=plain(u.metadata+'\n'+firstLine)
    const refLine=prompt.match(/References\s*[:：]([^\n]+)/iu)?.[1]||''
    const header=/^(?:绑定图 |References @)/u.test(firstLine)?firstLine:''
    const names=[...header.matchAll(/@(?:CHAR|SCENE|PROP|FRAME|LAYOUT|DETAIL|VAR|ASSET)_[\p{L}\p{N}_]+/gu)].map(m=>m[0])
    const declared=plain(u.metadata).match(/(?:挂图清单|绑定图|References)\s*[：:]([^\n]+)/iu)?.[1]||''
    const refs=[...new Set([...([refLine,declared,header].join(' ')).matchAll(assetId)].map(m=>m[0]))]
    const prev=spec.match(/@(U\d+)_(?:尾帧|end_frame)/iu)?.[1].toUpperCase()
    const frameMode=names.some(n=>n.startsWith('@FRAME_'))||/\bFrames\b|I2V|延续帧|首尾帧|首帧静帧/iu.test(spec)
    const modality=names.filter(n=>n.startsWith('@FRAME_')).length===2 || /start_end|首尾帧|尾帧静帧/iu.test(spec)?'start_end':frameMode?'i2v':refs.length||/References|ref_video/iu.test(spec)?'ref_video':'t2v'
    const turns=spoken(prompt)
    const issues=[]
    const add=(code,message,severity='blocker')=>issues.push({code,message,severity})
    if(!prompt || !u.durationSec || !(u.endSec>u.startSec))add('unit_incomplete','缺少可读投喂正文、时长或有效时间窗')
    if(seen.has(u.id))add('unit_duplicate','单元编号重复')
    seen.add(u.id)
    if(i && Math.abs(units[i-1].endSec-u.startSec)>.001)add('unit_gap','前后单元时间窗不连续，需列出独立插入段')
    if(Math.abs(u.endSec-u.startSec-u.durationSec)>.001)
      add('unit_duration','标称 '+u.durationSec+' 秒，源窗 '+(u.endSec-u.startSec).toFixed(2)+' 秒，须标明实际取用和独立插入时长','review')
    const missing=refs.filter(id=>!names.some(n=>n.startsWith('@'+id+'_')))
    if(missing.length || frameMode && !names.some(n=>n.startsWith('@FRAME_')))add('copy_binding','缺少固定别名绑定头或实际输入帧 '+missing.join('、'))
    if(!names.length && /@(?:CHAR|PROP|SCENE|FRAME)_/u.test(prompt))add('copy_binding','内联资产缺首行绑定头')
    if(names.length){
      const problems=aliasErrors(prompt,names.map(alias=>({alias})))
      if(problems.length)add('copy_inline',problems.join('，'))
      for(const name of names){
        const id=name.match(assetId)?.[0]
        if(!id)continue
        if(aliases.has(id)&&aliases.get(id)!==name)add('copy_drift',id+' 全片别名不一致')
        aliases.set(id,name)
      }
    }
    if(frameMode && !/^(?:绑定图 |References @)/u.test(firstLine) && /\bReferences\s*[:：]/iu.test(prompt) && !refs.length)add('frame_reference_conflict','帧模式混入普通参考清单')
    if(frameMode && refs.length)add('frame_reference_conflict','帧模式正文同时列普通参考图，须区分静帧制图来源和实际视频上传槽')
    if(prev && prev!==units[i-1]?.id)add('frame_source','尾帧引用并非紧邻上一个单元')
    if(prev && modality==='start_end')add('frame_source','承接尾帧与独立起止帧同时声明')
    const phases=[...prompt.matchAll(/^\s*\[(\d+:\d+(?:\.\d+)?)\s*[-–—]\s*(\d+:\d+(?:\.\d+)?)\](.*)$/gmu)]
    let t=0
    const unmapped=[],masks=[]
    for(const [,from,to,body] of phases){
      const visual=body.replace(/“[^”]*”|「[^」]*」|"[^"]*"/gu,'')
      const newView=/景别[：:]|反打|过肩|越肩|硬切|切至|切到|切回/u.test(visual)
      if(newView && /双人|三人|多人|双前景|过肩|越肩|对坐/u.test(visual) && !(/画(?:面)?左/u.test(visual) && /画(?:面)?右/u.test(visual)) && !/画外|被遮挡|前后重叠/u.test(visual))unmapped.push(from)
      const mask=visual.match(/(?:遮罩|后期叠字|跟踪替字)[：:]\s*([^。；，,]{1,60})/u)
      if(mask)masks.push({target:mask[1],start_sec:seconds(from),end_sec:seconds(to),action:'后期遮罩'})
      else if(/后期叠字|无字(?:面板|光幕|表格)|空白表格/u.test(visual) && !/后期遮罩秒数表/u.test(text))add('mask_pending',from+'–'+to+' 是画面时窗，缺少后期遮罩对象、跟踪区域或确切入出点','review')
      if(Math.abs(seconds(from)-t)>.001 || seconds(to)<=seconds(from))add('unit_phase','单元内部时间码断开、重叠或逆序')
      t=seconds(to)
      if(/硬切|切至|切到|(?:，|。)切(?=[\p{Script=Han}])/u.test(body))
        add('cut_window','同一时间段又切换视点，需注明切点和新构图','review')
    }
    if(unmapped.length)add('cut_projection','多人或肩后机位缺少明确画左、画右或遮挡关系，需按平面图复核 '+unmapped.join('、'),'review')
    u.post_masks=masks
    if(phases.length && Math.abs(t-u.durationSec)>.001)add('unit_phase','内部时间码终点与生成时长不符')
    if(phases.length>1 && turns.length && !phases.some(m=>spoken(m[3]).length))
      add('speech_window','对白未绑定到动作时间段，需说明各句发声时窗或后期音轨','review')
    const map=plain(u.metadata).match(/映射原镜\s*[:：]\s*S(\d+)\s*[-–—~至]\s*S(\d+)/iu)
    if(map){
      const a=Number(map[1]),b=Number(map[2])
      if(a>b || b-a>=800)add('unit_range','源镜范围无效或过大')
      else for(let n=a;n<=b;n++){
        if(owners.has(n)){
          if(!issues.some(x=>x.code==='unit_overlap'))add('unit_overlap','与 '+owners.get(n)+' 重复认领源镜 S'+n+' 等，须按实际取用范围去重或标明拆分点')
        }else owners.set(n,u.id)
      }
    }
    Object.assign(u,{modality,turns,mode:turns.length?'on_screen':'none',dialogue:turns.map(t=>t.text).join(''),speaker:'',
      bindings:refs.map(id=>({id,name:id})),unitIssues:issues})
  }
  return units
}

// Compare complete delivery sections before model batching. Evidence must be
// taken from the original, including Markdown escapes and unmodified dialogue.
export function unitFindings(text) {
  const out=[]
  if(/^###\s+镜头\s+/mu.test(text)){
    for(const [i,block] of text.split(/^###\s+镜头\s+/mu).slice(1).entries()){
      const header=block.split('\x60\x60\x60')[0]
      const match=block.match(/^\x60{3}(?:text|txt)?[ \t]*\n([\s\S]*?)^\x60{3}/mu)
      const payload=match?.[1].trim()||''
      const id=header.match(/镜号[：:]\s*([^\s｜]+)/u)?.[1]||String(i+1)
      const restored=readCopy(header,payload)
      if(restored.unitIssues?.length || !restored.copy_prompt && /挂图清单[：:]\s*\x60|模态：(?:i2v|start_end)/u.test(header)){
        out.push({category:'copy_binding',claim:id+' 固定挂图别名或正文回读不一致，禁止放行',location:id,severity:'blocker',evidence:payload.split('\n')[0].slice(0,500)||header.split('\n')[0]})
      }
    }
  }
  if(!/^#{3,5}\s+\**U\d+\b/imu.test(text))return out
  const units=readLongUnits(text)
  const push=(category,claim,evidence,location,severity='blocker')=>{
    out.push({category,claim,evidence:evidence.slice(0,900),location,severity})
  }
  for(const u of units){
    for(const issue of u.unitIssues)push(issue.code,u.id +' '+issue.message,/^copy_|frame_reference/.test(issue.code)?u.prompt.split('\n')[0]||u.header:u.header,u.id,issue.severity)
  }
  const lines=text.split(/\r?\n/u)
  const shots=[]
  for (const line of lines){
    if(!line.startsWith("|"))continue
    const cells=plain(line).split('|').map(s=>s.trim())
    const sid=cells[1]?.match(/^S(\d+)\b/u)
    if(!sid)continue
    const unit=/\[UI_\d+/u.test(cells[1])?undefined:cells[1].match(/\bU\d+\b/iu)?.[0]
    const body=cells.slice(4).join(' ').split('对白：')[1]?.split(/；\s*音效/u)[0]||''
    shots.push({sid:sid[0],unit,line,turns:spoken(body)})
  }
  const byId=new Map(units.map(u=>[u.id,u]))
  const matches=(turns,t)=>turns.some(x=>x.speaker===t.speaker && norm(x.text).includes(norm(t.text)))
  for (const shot of shots){
    if(!byId.has(shot.unit))continue
    for(const t of shot.turns){
      if(norm(t.text).length<4 || matches(byId.get(shot.unit).turns,t))continue
      const found=units.filter(u=>matches(u.turns,t))
      if(found.length===1){
        push('unit_speech_moved',shot.sid+' 标在 '+shot.unit+'，同角色原句只出现在 '+found[0].id,shot.line,shot.sid)
        break
      }
    }
  }
  const board=shots.flatMap(s=>s.turns)
  const sound=units.flatMap(u=>u.turns)
  const carries=(rows,t)=>{
    let span=''
    for(const row of rows){
      span=row.speaker===t.speaker?span+norm(row.text):''
      if(span.includes(norm(t.text)))return true
    }
    return false
  }
  for(const t of dialogueLines(text).filter(t=>t.locked && t.speaker)){
    const missing=[]
    if(board.length && !carries(board,t))missing.push('分镜')
    if(!carries(sound,t))missing.push('投喂')
    if(missing.length)push('locked_dialogue_changed',t.speaker+'的锁定原话在'+missing.join('与')+'未完整匹配，须核对发言人、分句或后期音轨',lines[t.line-1],'L'+t.line)
  }
  return out
}
