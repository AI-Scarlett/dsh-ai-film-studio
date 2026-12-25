import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {removeTempDir} from './helpers/temp-cleanup.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'
import {compileShot} from '../src/storyboard/model-compiler.mjs'
import {lintPromptPackSegment} from '../src/exporters/final-prompt.mjs'
import {resolveFrameContinuity} from '../src/storyboard/prompt-linter.mjs'
import {planAssets} from '../src/production/assets.mjs'
import {renderClip} from '../src/production/render.mjs'
import {attachmentIssues} from '../src/production/attachment-plan.mjs'
import {auditDelivery,parsePack} from '../src/production/audit.mjs'
import {auditProductionArtifact,detectDeterministicFindings} from '../src/production-constraints.mjs'

const prevShot=validShotIR({shot_id:'S1',end_frame_prompt:'approved pose'})
const next=(props={})=>validShotIR({shot_id:'S2',prev_shot_id:'S1',start_frame_ref:'@S1_尾帧',
  ai_mode:'i2v',start_frame_prompt:'opening pose',end_frame_prompt:'final pose',duration_sec:8,...props})
const vendor='happywan@replicate'
const manual=(shot,modality='i2v')=>compileShot(shot,{prevShot,vendor,modality,deliveryKind:'prompt_text'})

test('previous shot is a state reference, not a forced first frame',()=>{
  for (const patch of [{start_frame_ref:''},{start_frame_ref:'@S0_尾帧'},{scene_id:'another'},
    {transition:'硬切'},{angle:'过肩反打'},{shot_size:'特写'},{camera_anchor:'窗边'},
    {independent_start:true},{subjects:[{id:'C2',name:'other'}]},
    {spatial_lock:{cut_type:'reframe'}},{prev_shot_id:'S0'}]){
    const f=resolveFrameContinuity(next(patch),{prevShot,modality:'i2v'})
    assert.equal(f.input,'first',JSON.stringify(patch))
    assert.equal(f.start_frame_ref,'')
  }
  assert.equal(resolveFrameContinuity(next(),{modality:'i2v'}).input,'first')
  assert.equal(resolveFrameContinuity(next(),{prevShot,modality:'ref_video'}).input,'none')
  const planned=manual(next())
  assert.equal(planned.status,'success',String(planned.errors))
  assert.match(planned.compiled_prompt,/^@（上一镜尾帧）/u)
  const fresh=manual(next({camera_anchor:'other'}))
  assert.equal(fresh.status,'success',String(fresh.errors))
  assert.match(fresh.compiled_prompt,/^@（首帧静帧）/u)
  assert.doesNotMatch(fresh.compiled_prompt,/上一镜尾帧|@S1/u)
  assert.doesNotMatch(manual(next(),'t2v').compiled_prompt,/首帧|尾帧/u)
})

test('manual pair, previous end and single frame markers are exclusive, ordered and unique',()=>{
  const pair=manual(next(),'start_end')
  assert.equal(pair.status,'success',String(pair.errors))
  assert.equal(pair.frame_continuity.prev_shot_id,'')
  assert.match(pair.compiled_prompt,/@（首帧静帧）.+@（尾帧静帧）/u)
  for(const compiled_prompt of [pair.compiled_prompt.replace('首帧静帧','上一镜尾帧'),pair.compiled_prompt.replace('首帧静帧','尾帧静帧'),
    pair.compiled_prompt.replace('尾帧静帧','X').replace('首帧静帧','尾帧静帧').replace('X','首帧静帧'),
    '@（人物参考图）'+pair.compiled_prompt, '@（首帧静帧）'+pair.compiled_prompt]){
    assert.equal(lintPromptPackSegment({...pair,mode:'start_end',compiled_prompt}).ok,false)
  }
  assert.equal(lintPromptPackSegment({...pair,mode:'ref_video'}).ok,false)
})

test('API continuation uses the approved previous end bytes, never an unrelated start or a local path in prose',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'studio-splice-'))
  try {
    const file=join(dir,'end.png')
    const bytes=Buffer.from('frame')
    const sha256=createHash('sha256').update(bytes).digest('hex')
    await writeFile(file,bytes)
    const row={shot_id:'S1',boundary:'end',sha256,version:2,bytes:bytes.length,file,file_verified:true,review_status:'approved'}
    const opts={vendor,modality:'i2v',prevShot:{...prevShot,last_frame_image:file,last_frame_sha256:sha256},frameImages:[row]}
    const result=compileShot(next(),opts)
    assert.equal(result.status,'success',String(result.errors))
    assert.equal(result.request.first_frame_image,file)
    assert.equal(result.request.last_frame_image,undefined)
    assert.doesNotMatch(result.compiled_prompt,/end\.png|@S1|@（|首尾帧起始/u)
    assert.equal(result.asset_manifest.filter(a=>!a.archive_only).length,1)
    for(const patch of [{version:3,review_status:'pending'},{version:3,invalidated_at:'now'},{version:3,sha256:'a'.repeat(64)}]){
      const bad=compileShot(next(),{...opts,frameImages:[row,{...row,...patch}]})
      assert.equal(bad.status,'failed')
      assert.deepEqual(bad.request,{})
    }
    const old=compileShot(next({camera_anchor:'new',first_frame_image:file}),opts)
    assert.equal(old.status,'failed')
    assert.match(old.errors.join(),/不兼容/u)
    const nonFrame=compileShot(next({first_frame_image:file,last_frame_image:file}),{...opts,modality:'t2v'})
    assert.doesNotMatch(nonFrame.compiled_prompt,/控制起落幅|所附首帧|尾帧|end\.png/u)
    assert.equal(nonFrame.frame_continuity.input,'none')
  }finally{await removeTempDir(dir,{recursive:true,force:true})}
})

test('production desk creates two distinct still plans and sends no identity slots in frame mode',()=>{
  const opts={modality:'start_end',vendor}
  const clip={...opts,id:'A',action:'店主放下杯子',action_sequence:{起势:'右手握杯',落点:'杯子停在桌面'},durationSec:6}
  const plan=planAssets({},[clip],opts)
  const bindings=plan.bindings.A
  assert.deepEqual(bindings.map(b=>b.boundary),['start','end'])
  assert.match(plan.assets[0].prompt,/右手握杯/u)
  assert.doesNotMatch(plan.assets[0].prompt,/停在桌面/u)
  assert.match(plan.assets[1].prompt,/停在桌面/u)
  const result=renderClip({},{...clip,bindings},opts)
  assert.deepEqual(result.issues.filter(i=>i.severity==='error'),[])
  assert.equal(result.modality,'start_end')
  assert.deepEqual(result.referenceList,[])
  assert.deepEqual(attachmentIssues({...result,bindings}),[])
  assert.ok(attachmentIssues({...result,bindings:bindings.slice().reverse()}).length)
  assert.ok(attachmentIssues({...result,bindings:bindings.map(b=>({...b,kind:'prop'}))}).length)
})

test('unit import isolates sound, blocks incompatible frame attachment, catches overlapping ranges, drift and lost locks',()=>{
  const text=[
    '* 老周：“别忘了先把灯关上。” LOCKED #5',
    '| **S01**； [U1 (4s)] | 时间 | 镜头 | 光影 | 对白：老周：“听我说句话。”； 音效：无 |',
    '#### U1 · 开门 4s 00:00.00–00:04.00','映射原镜：S01–S02','\x60\x60\x60text',
    '[00:00-00:04] 开门','Sound: “叮”；老周：“进来。”','\x60\x60\x60',
    '#### U2 · 反打 5s 00:04.00–00:11.00','映射原镜：S02–S03','\x60\x60\x60text',
    '[Frames/I2V_延续帧接@U1_尾帧] References: CHAR_01、PROP_02。','[00:00-00:02] 抬手','[00:02-00:05] 收手',
    'Sound: 老周：“听我说句话。”','\x60\x60\x60','#### 应急单镜','\x60\x60\x60text','老周：“别忘了先把灯关上。”','\x60\x60\x60'
  ].join('\n')
  const rows=parsePack(text)
  assert.equal(rows.length,2)
  assert.equal(rows[0].dialogue,'进来。')
  assert.equal(rows[1].modality,'i2v')
  assert.ok(auditDelivery({},rows).issues.some(i=>i.code==='frame_reference_conflict'))
  const f=detectDeterministicFindings({stage:'storyboard_shots',text})
  for(const category of ['unit_overlap','unit_duration','frame_reference_conflict','speech_window','unit_speech_moved','locked_dialogue_changed'])
    assert.ok(f.some(x=>x.category===category && text.includes(x.evidence)),category)
})

test('audit recovers a unique Markdown span only, not a paraphrase',async()=>{
  const text='\\*\\*画面：\\*\\*右手托住陶杯。'
  const bridge={completeJson:async()=>({findings:['**画面：**右手托住陶杯','左手托住玻璃杯'].map(evidence=>({evidence,claim:'检查持物手'}))})}
  const result=await auditProductionArtifact({text,bridge,selection:{provider:'mock',model:'mock'},stage:'screenplay'})
  assert.equal(result.findings.length,1)
  assert.ok(text.includes(result.findings[0].evidence))
  assert.equal(result.errors.length,1)
})
