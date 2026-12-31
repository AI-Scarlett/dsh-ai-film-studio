import test from 'node:test'
import assert from 'node:assert/strict'
import {buildAuditPacket} from '../src/production/unattended-packet.mjs'
import {inspectAudit} from '../src/production/unattended-review.mjs'
import {parseSource} from '../src/production/source.mjs'
import {productionTables} from '../src/production/production-tables.mjs'
import {contentHash} from '../src/production-spec.mjs'
import {copyPayload} from '../src/exporters/copy-prompt.mjs'

// Construct a tiny export with real substitution receipts and rendered
// production tables. No local sqlite files, providers or role calls.
function sample(text='第1场 内 客厅\n小林：早。',composite=false){
  const source=parseSource(text),shot_id='CLIP_001',character_id='C001'
  const turn=source.dialogues[0],eventIds=source.events.map(e=>e.id),dialogueIds=source.dialogues.map(d=>d.id)
  const mode=turn?.mode||'none',speaker=turn?.speaker||'',dialogue=turn?.text||''
  const camera={shot_id,shot_size:'中景',camera_motion:'固定'}
  const director={shot_id,spatial_lock:{positions:[{character_id,world_mark:'窗边',screen_side:'right'}],
    layout:{points:{窗边:[1,0]},landmarks:[],furniture:[],slots:[]},view:{eye:[0,-2],target:[0,0],hfov:90}}}
  const character={character_id,name:'小林'},performances=[{shot_id,character_id,start_pose:'站在窗边'}]
  const ensemble=composite==='ensemble'
  if(ensemble)composite=false
  const cast=[character,{character_id:'C002',name:'小方'},{character_id:'C003',name:'小吴'}]
  const group=cast.map(({character_id:id,name})=>({id,name,kind:'character',clipIds:[shot_id]}))
  const plate={id:'layout:1',kind:'layout',name:'3人站位合成图',componentIds:group.map(a=>a.id),clipIds:[shot_id],clipId:shot_id}
  const compositeRef={id:'layout:CLIP_001:2',kind:'layout',name:'窗前站位图'}
  const layout={...compositeRef,componentIds:[character_id,'P1'],clipIds:[shot_id]}
  const ref=composite?compositeRef:{id:character_id,name:'小林',kind:'characters'}
  const props=composite?[{prop_id:'P1',name:'雨伞',state_timeline:[{shot_id,condition:'合拢',holder:character_id}]}]:[]
  const master=[{id:character_id,kind:'character',name:'小林'},{id:'P1',kind:'prop',name:'雨伞'}]
  const referenceList=ensemble?[...group.map(a=>({...a,kind:'characters'})),{id:plate.id,kind:plate.kind,name:plate.name}]:[ref]
  const video={shot_id,asset_refs:referenceList.map(a=>a.id),action_sequence:{起势:'站在窗边',落点:'目视前方'}}
  const costumes=[{costume_id:'coat',character_id,description:'蓝外套',condition:'穿着'}]
  const images=[{shot_id,reference_slots:referenceList.map(a=>({asset_id:a.id}))}]
  const prompt=(ensemble?'3人站位合成图，小方与小吴一起站在窗前。':composite?'窗前站位图，小林拿着合拢的雨伞。':'')+'小林站在窗边，望向街上。'+(turn?'画内对白：“'+dialogue+'”':'无对白。')
  const fingerprint=contentHash(prompt)
  const review={shot_id,verdict:'APPROVED',issues:[],rework_tasks:[],context_compared:[shot_id],prompt_quote:fingerprint}
  const entries={'04':['shots',[director]],'05':['shot_camera_specs',[camera]],'06':['shot_performances',performances],
    '10':['image_tasks',images],'11':['shots',[video]],'12':['reviews',[review]]}
  const progress=Array.from({length:13},(_,i)=>({id:String(i).padStart(2,'0'),status:'draft'}))
  const outputs={},evidence={}
  const extras={'07':{character_visual_assets:ensemble?cast:[character]},'08':{scenes:[]},'09':{props,costumes}}
  for(const {id} of progress.slice(1)){
    const data={status:'DRAFT',...extras[id]}
    if(entries[id]){
      const [key,records]=entries[id]
      data[key]=records
      evidence[id]=records.map(r=>({version:id+'-v1',hash:contentHash(r)}))
    }
    outputs[id]={role_id:id,status:'DRAFT',data,version:1,generation_status:'completed',audit_status:'passed',stage_reviewed:true}
  }
  const copy=copyPayload({mode:'multi_ref',compiled_prompt:prompt,reference_list:referenceList})
  const shot={id:shot_id,eventIds,dialogueIds,speaker,mode,startSec:0,endSec:5,durationSec:5}
  const c={...shot,sourceKind:'crew',draftState:'draft',reviewState:'model_reviewed',modality:'multi_ref',
    shotIR:{director,camera,video},prompt,fingerprint,review,images,performances,evidence,bindings:ensemble?[...group,plate]:composite?[layout]:referenceList,
    copy_bindings:copy.rows,copy_prompt:copy.text,referenceList,dialogue,
    audio:{clipId:shot_id,startSec:0,endSec:5,dialogueIds,dialogue,speaker,mode,voiceId:turn?.characterId,
      sourceMode:mode,speechRoute:turn?'native':'none'},
    staging:{windowSec:5,minimumSec:1,limit:2,timeline:[],speech:turn?{startSec:0,endSec:1}:undefined}}
  c.shotMaster={sound:structuredClone(c.audio)}
  const tables=productionTables({clips:[c],assets:ensemble?[...group,plate]:master,propRecords:props,roleEvidence:[{costumes}]})
  const markdown=['### 镜头 '+shot_id,'- 时长：5 秒','- 挂图清单：'+referenceList.map(a=>'\x60'+a.id+'\x60 '+a.name+'→ 参考图').join('；'),
    ...(turn?['- 镜内发声窗口：0–5 秒']:[]),copy.receipt,'\x60\x60\x60text',copy.text,'\x60\x60\x60','## 附录',
    ...Object.values(outputs).map(o=>'交付核对码 '+contentHash(o.data)),...tables,'','### 原始资料证据'].join('\n')
  return {text,markdown,progress,issues:[],outputs,runId:'test-only',status:'draft',clips:[c],
    preflight:{raw:text,source,totalSec:5,assets:ensemble?structuredClone([...group,plate]):[...master,structuredClone(layout)],shots:[{...shot,bindings:structuredClone(c.bindings)}]},reading:{result:{ok:true,turns:source.dialogues}}}
}

function reject(change,pattern){
  const s=sample()
  change(s,s.clips[0])
  assert.throws(()=>buildAuditPacket(s,s.markdown),e=>e.code==='AUDIT_PACKET_INVALID' && pattern.test(e.message))
}

test('运行末段及已完成快照均可复算，证据不含内部原始响应或审查结论',()=>{
  const s=sample()
  s.outputs['04'].raw='private record'
  const p=buildAuditPacket(s,s.markdown),c=p.clips[0]
  assert.equal(c.angleCheck[0][0].u,0.5)
  const fractions=c.angleCheck.flat().filter(r=>r.uFraction)
  assert.ok(fractions.length)
  for(const r of fractions)assert.ok(Math.abs(r.uFraction.numerator/r.uFraction.denominator-r.u)<1e-6)
  assert.equal(c.screenProjections[0][0].side,'right')
  assert.deepEqual(c.pronouncedHan,[{id:'D001',characters:1}])
  assert.equal(c.auditRows[0].costumeLedger.endBeat11,'目视前方')
  assert.equal(c.copy_prompt,s.clips[0].copy_prompt)
  assert.doesNotMatch(JSON.stringify(p),/private record|APPROVED/)
  s.status='running'
  assert.deepEqual(buildAuditPacket(s,s.markdown),p)
  p.director[0].shot_id='other'
  assert.equal(s.clips[0].shotIR.director.shot_id,'CLIP_001')
})
test('无声、普通带引号和裸台词都可回读，单镜多句与漏读明确拒绝',()=>{
  for(const text of ['第1场 内 客厅\n小林望向窗外。','第1场 内 客厅\n小林：“早。”']){
    const s=sample(text)
    assert.equal(buildAuditPacket(s,s.markdown).dialogues.length,text.includes('早')?1:0)
  }
  for(const text of ['第1场 内 客厅\n小林：早。\n小林：再见。','1 0-5 小林笑着说“早。”']){
    const s=sample(text)
    assert.throws(()=>buildAuditPacket(s,s.markdown),/多句对白|未完整登记/)
  }
})
test('拒绝旧审稿、遗漏岗位、进度不全、阻断项及错用前次导出',()=>{
  reject(s=>s.progress.pop(),/00–12/)
  reject(s=>delete s.outputs['09'],/09/)
  reject(s=>s.issues.push({severity:'error'}),/阻断/)
  reject(s=>s.outputs['12'].data.reviews[0].verdict='REVISION_REQUIRED',/核对码/)
  reject(s=>s.preflight.raw+='！',/原稿/)
  const s=sample()
  assert.throws(()=>buildAuditPacket(s,s.markdown+'\n'),/原始导出/)
})
test('片号、台账、投喂复制、声画时钟与投影证据须逐镜一致',()=>{
  reject((s,c)=>c.copy_prompt+='。',/投喂副本/)
  reject((s,c)=>c.evidence['06'][0].hash='stale',/版本/)
  reject((s,c)=>c.audio.endSec-=1,/声画/)
  reject((s,c)=>c.audio.speaker='其他人',/音轨/)
  reject((s,c)=>c.audio.sfx='额外环境声',/主档/)
  reject((s,c)=>c.staging.speech.endSec=7,/时间窗/)
  reject(s=>s.markdown=s.markdown.replace('蓝外套','白外套'),/道具表/)
  reject(s=>s.markdown=s.markdown.replace('C001\x60','C002\x60'),/挂图顺序/)
})

test('合成图逐项核对主档、服装及状态，槽位只计一张，主档可在后镜直接挂图',()=>{
  const s=sample(undefined,true),p=buildAuditPacket(s,s.markdown),[c]=p.clips
  assert.deepEqual(c.bindings,['layout:CLIP_001:2'])
  assert.deepEqual(c.layout.componentIds,['C001','P1'])
  assert.equal(c.auditRows[0].costumeLedger.costume,'coat')
  assert.equal(c.auditRows[1].state,'合拢')
  const raw={coverage_qc:{passed:true,missing_entities:[]},
    events:p.source.map(e=>({id:e.id,ids:c.layout.componentIds,evidence:e.text})),
    assets:c.auditRows.map(a=>({id:a.id,shot:c.id,use:'component',quoteId:'Q1_1',basis:'小林持合拢的雨伞'})),
    shots:[{shot:c.id,quoteId:'Q1_1',dialogueIds:c.dialogueIds,speech:'小林说早',direction:'望向街上'}]}
  const v=inspectAudit(p,raw)
  assert.deepEqual(v.missing,[])
  assert.equal(v.result.assets[1].layoutId,c.layout.id)
  assert.equal(v.result.assets[1].state,'合拢')
  for(const edit of [
    (x,r)=>r.assets.pop(),(x,r)=>r.assets[0].layoutId='伪造',(x,r)=>r.assets[1].state='撑开',
    (x,r)=>r.assets[1].quoteId='Q1_999',(x,r)=>r.events[0].ids.push(c.layout.id),
    x=>x.clips[0].layout.componentIds.pop(),x=>x.clips[0].bindings.push('P1'),
    x=>x.clips[0].copy_prompt=x.clips[0].copy_prompt.replace(c.layout.alias,'@LAYOUT_0'),
    x=>x.assets[0].parentId='P1',x=>delete x.clips[0].layout
  ]){
    const x=structuredClone(p),r=structuredClone(raw)
    edit(x,r)
    assert.equal(inspectAudit(x,r).passed,false,String(edit))
  }
  p.clips.push({id:'next',events:c.events,dialogueIds:[],copy_prompt:'小林站在窗边，望向街上。',bindings:['C001'],
    cited:{Q2:'小林站在窗边，望向街上。'},auditRows:[{id:'C001',use:'direct'}]})
  raw.assets.push({id:'C001',shot:'next',use:'direct',quoteId:'Q2',basis:'小林站在窗边'})
  raw.shots.push({shot:'next',quoteId:'Q2',dialogueIds:[],speech:'无对白',direction:'面向街上'})
  assert.deepEqual(inspectAudit(p,raw).missing,[])
  const prop=p.assets.find(a=>a.id==='P1')
  for(const use of ['direct','tracked_prop']){
    const shot='umbrella_'+use,description='小林靠着窗户拿着收拢的雨伞。'
    prop.state_timeline.push({shot_id:shot,condition:'合拢'})
    p.clips.push({id:shot,events:c.events,dialogueIds:[],copy_prompt:description,bindings:use==='direct'?['P1']:[],
      cited:{Q3:description},auditRows:[{id:'P1',use,state:'合拢'}]})
    raw.assets.push({id:'P1',shot,use,quoteId:'Q3',basis:description})
    raw.shots.push({shot,quoteId:'Q3',dialogueIds:[],speech:'无对白',direction:'仍然靠窗'})
  }
  const combined=inspectAudit(p,raw)
  assert.deepEqual(combined.missing,[])
  assert.deepEqual(combined.result.assets.slice(-2).map(a=>a.state),['合拢','合拢'])
  raw.assets.at(-2).state='撑开'
  assert.equal(inspectAudit(p,raw).passed,false)
  delete raw.assets.at(-2).state
  prop.state_timeline.pop()
  assert.equal(inspectAudit(p,raw).passed,false)
})
test('拼图不能缺主档、嵌套或与预排错位',()=>{
  for(const edit of [
    p=>p.assets.pop(),p=>p.assets[0].parentId='old',p=>p.assets[1].componentIds=['P2'],
    p=>p.shots[0].bindings[0].componentIds.reverse(),p=>p.shots[0].bindings.push({id:'P1'}),
    p=>p.assets.at(-1).name='旧图',p=>p.assets.at(-1).clipIds=['other']
  ]){
    const s=sample(undefined,true)
    edit(s.preflight)
    assert.throws(()=>buildAuditPacket(s,s.markdown),/合成图/)
  }
})

test('区分渠道生成时长和剪入秒数，保留真实超窗阻断',()=>{
  const s=sample(),c=s.clips[0],plan=s.preflight.shots[0]
  for(const row of [c,plan]){row.durationSec=6;row.editSec=5}
  const markdown=s.markdown.replace('- 时长：5 秒','- 时长：6 秒\n- 时间范围：00:00-00:05\n- 剪辑取用：5 秒')
  s.markdown=markdown
  const clip=buildAuditPacket(s,markdown).clips[0]
  assert.equal(clip.generatedSec,6)
  assert.equal(clip.editSec,5)
  assert.equal(clip.endSec-clip.startSec,5)
  c.staging.speech.endSec=5.01
  assert.throws(()=>buildAuditPacket(s,markdown),/时间窗/u)
})

test('附加站位图保留直挂和服装，须按镜单独核实站位，不重复计人物',()=>{
  const s=sample(undefined,'ensemble'),p=buildAuditPacket(s,s.markdown),[c]=p.clips
  const members=['C001','C002','C003']
  assert.deepEqual(c.bindings,[...members,'layout:1'])
  assert.deepEqual(c.auditRows.map(a=>[a.id,a.use]),members.map(id=>[id,'direct']))
  assert.equal(c.auditRows[0].costumeLedger.costume,'coat')
  const raw={coverage_qc:{passed:true,missing_entities:[]},
    events:p.source.map(e=>({id:e.id,ids:members,evidence:e.text})),
    assets:c.auditRows.map(a=>({id:a.id,shot:c.id,use:'direct',quoteId:'Q1_1',basis:'窗前人物'})),
    shots:[{shot:c.id,quoteId:'Q1_1',dialogueIds:c.dialogueIds,speech:'小林说早',direction:'望向街上',
      ensemble:{id:'layout:1',componentIds:members,basis:'小林站在窗边，小方与小吴站在窗前'}}]}
  assert.deepEqual(inspectAudit(p,raw).missing,[])
  for(const edit of [
    r=>delete r.shots[0].ensemble,r=>r.shots[0].ensemble.basis='',
    r=>r.shots[0].ensemble.componentIds=[...members].reverse(),r=>r.shots[0].ensemble.id='layout:2',
    r=>r.assets[1].use='component',r=>r.assets.pop(),r=>r.assets[0].layoutId='layout:1',
    r=>r.assets.push(r.assets[0]),r=>r.coverage_qc.passed=false,
    (r,x)=>x.clips[0].bindings.reverse(),(r,x)=>x.clips[0].layout.componentIds.pop(),
    (r,x)=>x.clips[0].copy_prompt=x.clips[0].copy_prompt.replace(c.layout.alias,'@LAYOUT_0')
  ]){
    const x=structuredClone(p),r=structuredClone(raw)
    edit(r,x)
    assert.equal(inspectAudit(x,r).passed,false,String(edit))
  }
})
test('附加站位图拒绝嵌套、错镜、错序、伪造别名、撤掉直挂和来源不符',()=>{
  for(const edit of [
    a=>a[0].name='无名',a=>a[1].kind='scene',a=>a[1].componentIds=['C003'],
    a=>a[0].clipIds=[],a=>a[0].alias='@CHAR_fake',a=>a.at(-1).clipIds.push('CLIP_999'),
    a=>a.at(-1).clipId='CLIP_002',a=>a.at(-1).componentIds.reverse(),
    a=>a.at(-1).componentIds[1]='C001',a=>a.at(-1).componentIds=[],
    (a,b)=>b.splice(1,1),(a,b)=>b.reverse(),(a,b)=>b.at(-1).alias='@LAYOUT_9',
    (a,b,c)=>c.modality='t2v',(a,b,c)=>c.bindings[1].parentId='C003'
  ]){
    const s=sample(undefined,'ensemble')
    edit(s.preflight.assets,s.preflight.shots[0].bindings,s.clips[0])
    assert.throws(()=>buildAuditPacket(s,s.markdown),e=>e.code==='AUDIT_PACKET_INVALID',String(edit))
  }
})

test('挂图名称含分号时保留完整名称和顺序，交换两项仍须阻断',async()=>{
 const {parsePack}=await import('../src/production/audit.mjs')
 const s=sample(undefined,'ensemble')
 const mark='挂图清单：'
 const line=s.markdown.split('\n').find(l=>l.includes(mark))
 const [prefix,manifest]=line.split(mark)
 const items=manifest.split('；')
 assert.ok(items.length>1)
 const first=items[0].replace('→','；位置未载→')
 const read=rows=>parsePack(s.markdown.replace(line,prefix+mark+rows.join('；')))[0]
 const original=read(items).bindings
 const revised=[first,...items.slice(1)]
 const bindings=read(revised).bindings
 assert.deepEqual(bindings.map(b=>b.id),original.map(b=>b.id))
 assert.equal(bindings[0].name,original[0].name+'；位置未载')
 const moved=[revised[1],first,...revised.slice(2)]
 const wrong=s.markdown.replace(line,prefix+mark+moved.join('；'))
 assert.throws(()=>buildAuditPacket({...s,markdown:wrong},wrong),/挂图顺序不一致/u)
})

test('交付回读重算本人分段口型，允许超过预计时长但不得越过实际剪辑点',()=>{
  function packet(times){
    const s=sample(),c=s.clips[0],acting=s.outputs['06'].data
    const old=contentHash(acting)
    const a=acting.shot_performances[0]
    a.micro_timeline=times.map(time=>({time,action:'口型与画内对白同步'}))
    c.evidence['06'][0].hash=contentHash(a)
    s.markdown=s.markdown.replace(old,contentHash(acting))
    return buildAuditPacket(s,s.markdown)
  }
  assert.doesNotThrow(()=>packet(['0-0.7秒','00:00.7–00:01.3']))
  assert.throws(()=>packet(['0-0.4秒','0.6-1秒']),/未覆盖.*0.4–0.6/)
  assert.throws(()=>packet(['0-5.001秒']),/超出发声窗/)
})

test('画内发言人按实际切点与发声时段的交集核实，不能只在说完后露脸',()=>{
  const run=(at,firstHidden)=>{
    const s=sample(),clip=s.clips[0],data=s.outputs['04'].data
    const old=contentHash(data),dir=data.shots[0],lock=dir.spatial_lock
    const hidden={窗边:'墙壁完全遮挡'}
    lock.cuts=[{...lock.view,at,...(firstHidden?{}:{hidden})}]
    if(firstHidden){
      lock.view.hidden=hidden
      lock.positions[0].screen_side='offscreen'
    }
    clip.evidence['04'][0].hash=contentHash(dir)
    s.markdown=s.markdown.replace(old,contentHash(data))
    return buildAuditPacket(s,s.markdown)
  }
  assert.throws(()=>run(1,true),/画内发言人未入画/)
  assert.deepEqual(run(1,false).clips[0].speakerViews.map(v=>v.viewIndex),[0])
  assert.deepEqual(run(0.5,true).clips[0].speakerViews.map(v=>[v.visible,v.startSec,v.endSec]),[[false,0,0.5],[true,0.5,1]])
  assert.throws(()=>run(0,false),/发声时机位不可核/)
})

test('同一地点两次出场换装，回读必须匹配每镜的事件和场次，不能默认选第一套',()=>{
  function run(scope=['B2'],wrongSource=false){
    const s=sample('第1场 内 客厅\n小林穿蓝外套。\n第2场 内 客厅\n小林换上白外套。')
    const first=s.clips[0],second=structuredClone(first)
    const [one,two]=first.eventIds
    first.eventIds=[one]
    Object.assign(second,{id:'CLIP_002',startSec:5,endSec:10,eventIds:[two]})
    Object.assign(second.audio,{clipId:second.id,startSec:5,endSec:10})
    second.review.context_compared=[first.id,second.id]
    s.clips.push(second)
    s.preflight.totalSec=10
    s.preflight.shots=s.clips.map(c=>({...s.preflight.shots[0],id:c.id,eventIds:c.eventIds,startSec:c.startSec,endSec:c.endSec}))
    for(const [n,key,row] of [['04','shots',second.shotIR.director],['05','shot_camera_specs',second.shotIR.camera],
      ['06','shot_performances',second.performances[0]],['10','image_tasks',second.images[0]],
      ['11','shots',second.shotIR.video],['12','reviews',second.review]]){
      row.shot_id=second.id
      s.outputs[n].data[key]=[...s.outputs[n].data[key],row]
      second.evidence[n][0].hash=contentHash(row)
    }
    const sceneBlocks=s.outputs['01'].data.scene_blocks=[
      {scene_block_id:'B1',event_ids:[one]},{scene_block_id:'B2',event_ids:[wrongSource?'OLD':two]}]
    const {costumes}=s.outputs['09'].data
    costumes[0].applicable_blocks=['B1']
    costumes.unshift({...costumes[0],costume_id:'coat2',description:'白外套',applicable_blocks:scope})
    const tables=productionTables({clips:s.clips,assets:[],roleEvidence:[{role:'01',sceneBlocks},{role:'09',costumes}]})
    const segment=s.markdown.split('## 附录')[0]
    s.markdown=[segment,segment.replace(first.id,second.id),'## 附录',
      ...Object.values(s.outputs).map(o=>'交付核对码 '+contentHash(o.data)),...tables,'','### 原始资料证据'].join('\n')
    const packet=buildAuditPacket(s,s.markdown)
    assert.deepEqual(packet.cutLedger.map(c=>[c.from,c.to,c.outSec,c.inSec]),[[first.id,second.id,5,5]])
    return packet.clips.map(c=>c.auditRows[0].costumeLedger.costume)
  }
  assert.deepEqual(run(),['coat','coat2'])
  for(const invalid of [['B1'],[],['other']])assert.throws(()=>run(invalid),/服装/)
  assert.throws(()=>run(['B2'],true),/场次/)
})

test('事件索引按全镜逐条列出待查资产，共用镜头时仍独立核对，不能替代场记回执',()=>{
 const s=sample(),p=buildAuditPacket(s,s.markdown)
 assert.deepEqual(p.eventScope,p.source.map(e=>({id:e.id,shots:[p.clips[0].id],auditIds:p.clips[0].auditRows.map(r=>r.id)})))
 assert.ok(p.eventScope.length>0)
 const result=inspectAudit(p,{events:p.eventScope.map(row=>({id:row.id,ids:row.auditIds,evidence:''}))})
 assert.equal(result.passed,false)
 assert.ok(result.missing.some(m=>m.includes('事件依据或资产覆盖不完整')))
})

import {contextTrack} from '../src/production/report.mjs'
test('导出原文字幕少行、改字、重复、换时窗都必须拒绝',()=>{
 const s=sample('第1场 内 客厅\n小林站在窗边。')
 s.options={contextCards:[{at:'opening',text:'小林站在窗边。'}]}
 const [line]=contextTrack(s.options.contextCards,s.clips)
 for(const row of ['',line.replace('窗边','屋外'),line+'\n'+line,line.replace('0–','1–')]){
   const markdown=s.markdown+'\n'+row
   assert.throws(()=>buildAuditPacket({...s,markdown},markdown),/原文字幕/)
 }
})

test('场次标题与同镜事件的待查范围共同提示，仍须逐条提交依据',()=>{
 const s=sample('第1场 内 客厅\n小林站在窗边。\n小林：早。',true)
 const p=buildAuditPacket(s,s.markdown)
 assert.ok(p.source.length>1)
 assert.deepEqual(p.sharedEventScope,[{events:p.source.map(e=>e.id),shots:['CLIP_001'],auditIds:['C001','P1'],checkStowed:[]}])
 const r=inspectAudit(p,{events:p.eventScope.map((v,i)=>({id:v.id,ids:i?v.auditIds:['C001'],evidence:'小林站在窗边，拿着合拢的雨伞。'}))})
 assert.ok(r.missing.some(m=>m.includes(p.source[0].id) && m.includes('P1')))
})

import {offCameraBeat} from '../src/production/report.mjs'
test('剪辑表仅在04、11、投喂正文和镜内动作完全对应时标明画外动作',()=>{
 const make=(q='观众在画外起立鼓掌')=>({copy_prompt:'镜头不动。'+q+'，台上两人不动。',
   shotIR:{director:{action:'台下'+q+'。'},video:{action_sequence:{物理过程:q+'，台上两人不动。'}}},
   staging:{timeline:[{cue:'起立'},{cue:'鼓掌'}]}})
 assert.equal(offCameraBeat(make()),'观众在画外起立鼓掌')
 assert.equal(offCameraBeat({...make(),copy_prompt:'画外掌声'}),'')
 assert.equal(offCameraBeat(make('观众不在画外起立鼓掌')),'')
 assert.equal(offCameraBeat(make('观众在画外鼓掌起立')),'')
 const changed=make()
 changed.shotIR.director.action='观众鼓掌。'
 assert.equal(offCameraBeat(changed),'')
})

test('同场画外群体调度原句可登记，字幕与起立对齐，延续不再起立',()=>{
 const director={action:'台下三名听众起立鼓掌。',sfx:'画外听众鼓掌声'}
 const clip=(id,d,p,timeline,startSec)=>({id,shotIR:{director:d,video:{action_sequence:{物理过程:p}}},copy_prompt:p,
   staging:{timeline},startSec,endSec:startSec+6})
 const a=clip('A',director,'画外的听众起立鼓掌',[{kind:'posture',cue:'起立',startSec:0.25,endSec:1.75}],0)
 const b=clip('B',{action:'画外听众的掌声传来。',sfx:'画外掌声延续'},'台下画外的听众继续鼓掌',[],6)
 const cards=[{at:'closing',text:director.action}]
 assert.equal(offCameraBeat(a),a.copy_prompt)
 assert.equal(offCameraBeat(b),b.copy_prompt)
 for(const c of [a,b]){
   const swapped=structuredClone(c)
   swapped.copy_prompt=swapped.shotIR.video.action_sequence.物理过程=c.copy_prompt.replace(/.*听众/u,'画外台下听众')
   assert.equal(offCameraBeat(swapped),swapped.copy_prompt)
 }
 assert.match(contextTrack(cards,[a,b])[0],/A ｜ 0.25–2.45/)
 assert.match(contextTrack([{at:'closing',text:'若干年后'}],[a,b])[0],/B ｜ 10–12/)
 b.shotIR.director.sfx='掌声开始'
 assert.equal(offCameraBeat(b),'')
})

test('登台状态补述不改变实际起立时点，跨镜声音连续不重复登记起立',()=>{
 const text='台下约8000名观众起立鼓掌。',tail='两人仍在台上；观众始终画外。'
 const clip=(id,action,p,startSec,timeline=[])=>({id,startSec,endSec:startSec+6,staging:{timeline},copy_prompt:p,
   shotIR:{director:{action,sfx:'画外观众掌声持续。'},video:{action_sequence:{物理过程:p}}}})
 const a=clip('A',text+tail,'约0.25秒起，画外观众在舞台下方起立鼓掌；两人同行。',0,[{kind:'posture',cue:'起立',startSec:0.25,endSec:1.75}])
 const b=clip('B','画外观众的掌声传上舞台。'+tail,'画外观众掌声从前镜连续传来；两人同行。',6)
 const line=()=>contextTrack([{at:'closing',text}],[a,b])[0]
 assert.match(line(),/A ｜ 0.25–3.25/)
 assert.equal(offCameraBeat(a),'画外观众在舞台下方起立鼓掌')
 assert.equal(offCameraBeat(b),'画外观众掌声从前镜连续传来')
 b.shotIR.director.action+='观众再次起立。'
 assert.equal(offCameraBeat(b),'')
 assert.match(line(),/B ｜ 9–12/)
})
