import test from "node:test"
import assert from "node:assert/strict"
import { removeTempDir as rm } from "./helpers/temp-cleanup.mjs"
import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { deflateSync } from "node:zlib"
import { createHash } from "node:crypto"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { validShotIR } from "./fixtures/shot-ir.mjs"
import { validBible } from "./fixtures/bible.mjs"
import { normalizeShots,loadRules,resolveAxes } from "../src/storyboard/engine.mjs"
import { compileShotPrompt } from "../src/storyboard/video-prompt-compiler.mjs"
import { capabilityFor,computeDeliverability } from "../src/storyboard/vendor-capabilities.mjs"
import { StorageManager } from "../src/storyboard/storage.mjs"
import { CrewStore } from "../src/crew/store.mjs"
import { runCrewRole } from "../src/crew/runner.mjs"
import { decideRole } from "../src/crew/workflow.mjs"
import { writeProductionPack } from "../src/exporters/production-pack.mjs"
import { DIMENSIONS } from "../src/exporters/quality.mjs"

const vendor="happywan@replicate"
const rules=loadRules()
const assets={characters:[{id:"C1",name:"Lin"}],scenes:[{id:"SCENE_01",name:"Study"}],props:[]}
function normalize(overrides={},modality="t2v",profile=vendor) {
  const axes=resolveAxes(rules,{vendors:[profile],modalities:[modality],duration_budget:"auto",delivery_kind:"api_request_package"})
  return normalizeShots([validShotIR(overrides)],{axes,assets,preserveDuration:true}).shots[0]
}
const bad=[
  ["empty i2v",{},/first_frame_image|首帧/,"i2v"],
  ["empty references",{},/参考图/,"ref_video"],
  ["native without dialogue",{native_audio:true},/无台词/],
  ["silent speaking",{action:"她开口说"},/无台词/],
  ["undeclared subject",{image_description:"BG_WAIT_01 在画面只出现一次"},/内部 ID/],
  ["legacy ID",{image_description:"CH_WU 在车站"},/内部 ID/],
  ["static push",{camera:"固定，缓推 2%"},/固定机位/],
  ["posture conflict",{image_description:"林奶奶蹲在地上"},/蹲坐/],
  ["vague state",{end_state:"站姿不变"},/不变/],
  ["whole movie",{duration_sec:420},/时长超限/],
  ["legacy reference",{lighting:"@R05"},/legacy|内部 ID/],
  ["short vendor duration",{duration_sec:4},/not in 5,10/,"t2v","luma-ray32@agents"],
  ["unknown tokenizer",{},/tokenizer/,"t2v","veo31@gateway"],
  ["unknown mode limits",{duration_sec:5},/上限未知|missing prompt_limits/,"t2v","pika22-t2v@scenario"],
  ["empty phases",{actions:[],action_phases:[{},{},{}]},/结构化动作|action_phases/],
  ["shot size change",{shot_size:"特写转远景"},/变景别/],
  ["stale prompt",{camera_motion:null,prompts:{t2v:{[vendor]:"旧成功正文"}}},/camera_motion/],
  ["unknown view",{reference_images:[{asset_id:"C1",view:"invalid",status:"approved",file:"pretend.png"}]},/参考图|人工批准/,"ref_video"],
  ["speaker timbre",{dialogue:"OK",dialogue_speaker:"Lin"},/音色/],
  ["stale timeline",{duration_sec:8,action_phases:validShotIR().action_phases},/至少 2 段/],
  ["overloaded action",{duration_sec:3,actions:Array(2).fill(validShotIR().actions[0])},/动作预算/],
]
for (const [name,patch,pattern,mode,profile] of bad) test("prompt constraint · "+name,()=>{
  const shot=normalize(patch,mode,profile)
  const item=shot.compilation_reports[0]
  assert.ok(item)
  assert.match(item.errors.join(" "),pattern)
  assert.equal(item.status,"failed")
  assert.equal(item.preflight_success,false)
  assert.equal(item.generation_success,false)
  assert.deepEqual(shot.prompts,{})
  assert.deepEqual(item.request || {},{})
})

test("normalized structured actions are the sole prompt source",()=>{
  const shot=normalize({prompts:{t2v:{[vendor]:"discard"}}})
  const item=shot.compilation_reports[0]
  assert.equal(item.status,"success",JSON.stringify(item.errors))
  assert.equal(item.compiled_prompt,shot.prompts.t2v[vendor])
  assert.doesNotMatch(item.compiled_prompt,/discard|C1|A1|actor_id|@R\d+/)
  assert.match(item.compiled_prompt,/Lin right hand points toward/)
  assert.equal(item.compile_success,true)
  assert.equal(item.preflight_success,true)
  assert.equal(item.generation_success,false)
  const profile=capabilityFor(vendor)
  assert.equal(computeDeliverability({...profile,prompt_limits:{...profile.prompt_limits,i2v:null},deliverable:true}).deliverable,false)
  assert.equal(computeDeliverability({...profile,param_names:{...profile.param_names,prompt:"wrong"}}).deliverable,false)
})

test("approved identity reference replaces repeated appearance text but keeps expression and action",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"film-identity-reference-prompt-"))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const referenceFile=join(dir,"xiaohe.png")
  await writeFile(referenceFile,"image")
  const shot=validShotIR({
    dialogue:"我想爸爸。",
    dialogue_speaker:"Lin",
    voice_profile:{timbre:"soft child voice",speaking_rate:"slow"},
    actions:[{action_id:"A1",actor_id:"C1",body_part:"right hand",verb:"points toward",target_id:"the closed door",source_position:"beside her hip",target_position:"chest height",state_before:"hand lowered",state_after:"index finger extended"}],
    start_state:{position_facing:"by the counter facing the door",posture:"standing",held_props:[],environment:"morning noodle shop"},
    end_state:{position_facing:"by the counter facing the door",posture:"standing",held_props:[],environment:"morning noodle shop"},
    subjects:[{...validShotIR().subjects[0],identity:"6-year-old Chinese girl with a round face, fair skin, straight black hair and pink jacket",posture:"standing",relative_position:"by the counter",support:"both feet on floor",contact_points:["left shoe on floor","right shoe on floor"]}],
    action_phases:[{...validShotIR().action_phases[0],t:"0-4s",actor:"C1"}],
    expression:"eyes welling with tears, lower lip trembling",
    visual_dna:[{character_id:"C1",anchors:"6-year-old Chinese girl, round face, fair skin, straight black bob, pink jacket"}],
    subjects:[{...validShotIR().subjects[0],identity:"6-year-old Chinese girl with a round face, fair skin, straight black hair and pink jacket"}],
    reference_images:[{asset_id:"C1",character_id:"C1",name:"小禾",role:"identity_face",view:"front",status:"approved",approved_at:"2026-12-14T00:00:00.000Z",version:1,sha256:"a".repeat(64),file:referenceFile,single_subject:true,clean_background:true,face_count:1}],
  })
  const result=compileShotPrompt(shot,{vendor:"happywan@replicate",modality:"ref_video",assets:{characters:[{id:"C1",name:"小禾"}],scenes:[],props:[]}})
  assert.equal(result.status,"success",result.errors.join("; "))
  assert.match(result.compiled_prompt,/小禾/)
  assert.match(result.compiled_prompt,/眼含泪|泪|tears/i)
  assert.match(result.compiled_prompt,/想爸爸|我想爸爸/)
  assert.doesNotMatch(result.compiled_prompt,/6-year-old Chinese girl|round face|fair skin|straight black hair|pink jacket/)
})

async function temp(t) {
  const dir=await mkdtemp(join(tmpdir(),"film-prompt-"))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}
function png(panels) {
  const chunk=(type,data)=>{
    const body=Buffer.concat([Buffer.from(type),data])
    const len=Buffer.alloc(4),crc=Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    let sum=0xffffffff
    for (const byte of body) {
      sum^=byte
      for (let i=0;i<8;i++) sum=(sum>>>1)^((sum&1)?0xedb88320:0)
    }
    crc.writeUInt32BE((sum^0xffffffff)>>>0)
    return Buffer.concat([len,body,crc])
  }
  const header=Buffer.alloc(13)
  header.writeUInt32BE(200); header.writeUInt32BE(200,4);header[8]=8;header[9]=2
  const raw=Buffer.alloc(601*200,255)
  for(let y=0;y<200;y++){
    raw[y*601]=0
    for(let x=0;x<200;x++) if (x%(200/panels)>6) raw.fill(90,y*601+1+3*x,y*601+4+3*x)
  }
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",header),chunk("IDAT",deflateSync(raw)),chunk("IEND",Buffer.alloc(0))])
}
test("real PNG registration rejects relabeled panels and stores only the confirmed crop",async t=>{
  const store=await new StorageManager({dataDir:await temp(t)}).open()
  await store.saveProject({id:"board",shots:[validShotIR()],assets,meta:{}})
  const input={project_id:"board",shot_id:"S1",asset_id:"C1",view:"front",confirmed:true,face_count:1}
  await assert.rejects(store.approveReference({...input,png:png(5).toString("base64")}),/拼图/)
  const bytes=png(1)
  const saved=await store.approveReference({...input,png:bytes.toString("base64")})
  const ref=saved.shots[0].reference_images[0]
  assert.equal(ref.sha256,createHash("sha256").update(bytes).digest("hex"))
  assert.deepEqual((await store.readReferenceImage({projectId:"board",shotId:"S1",assetId:"C1"})).bytes,bytes)
  const compiled=compileShotPrompt(saved.shots[0],{vendor:"happywan@replicate",modality:"ref_video",assets:saved.assets})
  assert.equal(compiled.status,"success",JSON.stringify(compiled.errors))
  assert.equal(compiled.asset_manifest[0].version,1)
  assert.equal(compiled.asset_manifest[0].role,"identity_face")
  const revise=fields=>compileShotPrompt(saved.shots[0],{vendor:"happywan@replicate",modality:"ref_video",
    assets:{...saved.assets,characters:[{...saved.assets.characters[0],...fields}]}})
  assert.equal(revise({wardrobe:"blue coat"}).status,"success")
  assert.match(revise({hair:"curly"}).errors.join(' '),/身份依据变化/)
  await assert.rejects(store.approveReference({...input,png:bytes.toString("base64")}),/版本/)
})

test("transcoded WebP output is pixel-scanned and saved as an immutable PNG reference",async t=>{
  const store=await new StorageManager({dataDir:await temp(t)}).open()
  await store.saveProject({id:"webp-board",shots:[validShotIR()],assets,meta:{}})
  const bytes=png(1)
  await assert.rejects(store.approveReference({project_id:"webp-board",shot_id:"S1",asset_id:"C1",view:"front",confirmed:true,
    source_image:{format:"gif",width:200,height:200},png:bytes.toString("base64")}),/原始图片格式/)
  const saved=await store.approveReference({project_id:"webp-board",shot_id:"S1",asset_id:"C1",view:"front",confirmed:true,
    source_image:{format:"webp",width:200,height:200},png:bytes.toString("base64")})
  const reference=saved.shots[0].reference_images[0]
  assert.deepEqual(reference.transcode.source,{format:"webp",width:200,height:200,metadata_source:"browser_file_header"})
  assert.equal(reference.transcode.inspection,"server_decoded_pixel_scan")
  assert.deepEqual((await store.readReferenceImage({projectId:"webp-board",shotId:"S1",assetId:"C1"})).bytes,bytes)
})
const scores=Object.fromEntries(Object.keys(DIMENSIONS).map(k=>[k,90]))
const bridge={
  current:()=>({provider:"test",model:"mock"}),
  completeJson:async ({stage,prompt})=>{
    if (stage!=="intent_review") return {summary:"ok",findings:[]}
    const {shot_id,events=[]}=JSON.parse(prompt)
    const fields="identity action direction hands props start_state end_state physics camera performance environment timeline sound continuity".split(" ")
    const event_reviews=events.map(ev=>({event_id:ev.event_id,shot_id,passed:true,evidence_text:"Lin right hand points toward",missing_semantics:[],severity:"info",repair_instruction:""}))
    return {shot_id,checks:Object.fromEntries(fields.map(k=>[k,{passed:true,evidence:"Lin",reason:"mock"}])),scores,event_reviews}
  },
}
test("production export requires real role records, manual decisions and an independent shot review",async t=>{
  const dir=await temp(t)
  const store=await new CrewStore({dataDir:dir}).open()
  const shot={...normalize(),character_ids:["C1"],event_id:"EV_01",review_status:"approved"}
  const baseBible=validBible()
  const project={project_id:"film",name:"Film",brief:"Lin points.",shots:[shot],assets,
    storyboard_meta:{blocked_shots:["stale"],retry_pending:[{shot_id:"stale"}],compiler_reports:[{status:"failed"}]},
    story_development:{status:"COMPLETED",bible:{...baseBible,visual_events:[baseBible.visual_events[0]]},handoff:{screenwriter:{ready:true}}},
    screenplays:[{version:1,body:"Lin points at the door.",status:"approved"}],
    analysis_reports:[{screenplay_version:1,beats:[{beat_id:"B1",summary:"point"}]}]}
  const row={shot_id:shot.shot_id}
  const data=[
    {screenplay_text:project.screenplays[0].body},{overall_score:95,issues:[]},{characters:[{character_id:"C1",name:"Lin"}]},
    {shots:[{...shot,shot_size_intent:shot.shot_size,narrative_purpose:"reveal the door"}]},
    {shot_camera_specs:[{
      ...row,camera_motion:shot.camera_motion,composition:shot.composition,lighting:shot.lighting,camera_angle:shot.angle,
      shot_size:shot.shot_size,camera_anchor:shot.camera_anchor,camera_facing:shot.camera_facing,camera_height:shot.camera_height,
      focal_length:shot.focal_length,aperture:shot.aperture,focus_target:shot.focus_target,depth_of_field:shot.depth_of_field,
      framing_must_include:shot.framing_must_include,color_temperature:shot.color_temperature,
      lighting_contrast:shot.lighting_contrast,light_quality:shot.light_quality,shadow_detail:shot.shadow_detail,
    }]},
    {shot_performances:[{...row,character_id:"C1",start_pose:"upright",micro_timeline:["raises hand"]}]},
    {character_visual_assets:[{character_id:"C1",visual_dna_locked:{hair:"black hair"}}]},
    {scenes:[{scene_id:"SCENE_01",location:"study",light_source:"soft white overhead light",color_temperature:"5000K",lighting_contrast:"medium contrast",light_quality:"soft light",shadow_detail:"faint shadow",lighting_purpose:"reveal the door",background_mode:"white"}]},{costumes:[],props:[]},
    {image_tasks:[{...row,prompt:"a door",target_model:"FLUX",aspect_ratio:"16:9"}]},{shots:[{...row,action_sequence:["point"]}]},
    {reviews:[{...row,visual_check:"林抬手指向门口",audio_check:"静音留待后期配音",combined_check:"手势清晰交代方向",verdict:"APPROVED",issues:[]}]},
  ]
  const pack=async (name,options={})=>writeProductionPack(project,join(dir,name),vendor,{modality:"t2v",crewOutputs:store.snapshot("film"),...options})
  const draft=await pack("draft")
  assert.equal(draft.gate.status,"blocked")
  assert.match(draft.gate.hard_failures.join(" "),/岗位 12/)
  assert.deepEqual(draft.pack.prompts[0].request,{})
  for (const [i,output] of data.entries()) {
    const roleId=String(i+1).padStart(2,"0")
    const res=await runCrewRole({bridge:{...bridge,complete:async()=>JSON.stringify({...output,status:"APPROVED"})},store,roleId,project})
    assert.equal(res.output.status,"REVIEW",roleId+" "+JSON.stringify([res.output.parse_error,res.output.coverage_issues,res.output.data?.production_constraint_audit]))
    await decideRole(store,project,{role_id:roleId,version:res.output.version,action:"approve",reason:"核实当前版本"})
  }
  const absent=await pack("no-review")
  assert.equal(absent.gate.status,"blocked")
  const written=await pack("reviewed",{bridge})
  assert.equal(written.gate.status,"ready",JSON.stringify(written.gate))
  assert.equal(written.pack.prompts[0].submittable,true)
  assert.ok(written.pack.prompts[0].request.prompt)
  assert.equal(JSON.parse(await readFile(written.files.json,"utf8")).pack_kind,"formal_api_request_package")
  store.recordCases(project,written.pack,"test")
  const entry=store.listCases("film")[0]
  const result=store.recordResult("film",{case_id:entry.case_id,result:"human-check-1",scores,generation_success:true})
  assert.equal(result.total,90)
  project.screenplays[0].version++
  assert.equal((await pack("stale",{bridge})).gate.status,"blocked")
})

test("a confirmed new plate invalidates exactly its scene and blocks stale or unverified maps",async t=>{
  const store=await new StorageManager({dataDir:await temp(t)}).open()
  const original=validShotIR({prompts:{text:'旧稿'},compiled_prompt:'旧稿',boundary_frames:{start:{prompt:'旧框'}},prompt_rewrite:{text:'过期'},
    spatial_lock:{layout:{points:{旧桌:[0,1]}}},first_frame_image:'old',last_frame_image:'old',last_frame_sha256:'old'})
  await store.saveProject({id:'plate',shots:[original,{...original,shot_id:'S2'},{...original,scene_id:'other',shot_id:'S3'}],
    assets:{...assets,scenes:[{...assets.scenes[0],prompt:'旧桌'},{id:'other',name:'门厅'}]},meta:{may_proceed:true},
    frame_images:[{shot_id:'S2',review_status:'approved'},{shot_id:'S3',review_status:'approved'}]})
  const input={project_id:'plate',shot_id:'S1',asset_id:'SCENE_01',view:'scene',confirmed:true,face_count:0,png:png(1).toString('base64')}
  const pending=await store.approveReference(input,async()=>{throw new Error('不支持图片')})
  assert.equal(pending.meta.may_proceed,false)
  assert.equal(pending.assets.scenes[0].prompt,'')
  for(const row of pending.shots.slice(0,2)){
    assert.equal(row.layout_status,'pending')
    assert.equal(row.spatial_lock,null)
    assert.deepEqual(row.prompt_rewrite,{})
    assert.deepEqual(row.boundary_frames,{})
    assert.equal(row.compiled_prompt,'')
    assert.equal(row.last_frame_image,undefined)
    assert.match(compileShotPrompt(row,{vendor,modality:'t2v'}).errors.join(),/参考图|空镜/)
  }
  assert.equal(pending.shots[2].compiled_prompt,'旧稿')
  assert.deepEqual(pending.frame_images.map(r=>r.review_status),['pending','approved'])
  await assert.rejects(store.approveReference(input),/版本/)
  await assert.rejects(store.approveReference({...input,version:1,shot_id:'S3'}),/场景不一致/)
  const layout={points:{门前:[0,0],北窗:[1,1]},furniture:[],slots:[],landmarks:['北窗']}
  const next=await store.approveReference({...input,version:1},async()=>({layout,prompt:'北窗投下阴影',prompt_en:'Light from the north window',evidence:'北窗为格栅'}))
  const scene=next.assets.scenes[0]
  assert.deepEqual(scene.spatial_topology_locked,{layout,reference_sha256:scene.sha256})
  assert.equal(next.shots[1].layout_status,'verified')
  const row={...next.shots[1],spatial_lock:{layout,view:{eye:[0,-3],target:[0,0],hfov:70},positions:[{character_id:'C1',world_mark:'门前'}]}}
  const options={vendor,modality:'t2v',assets:next.assets}
  const out=compileShotPrompt(row,options)
  assert.equal(out.status,'success',JSON.stringify(out.errors))
  assert.match(out.compiled_prompt,/北窗在画右/)
  assert.match(compileShotPrompt({...row,scene_reference_sha256:'old'},options).errors.join(),/参考图/)
})

test('抽帧独立对比主体、眼部和口部，仅绑定本版剪入时码，不推断成片通过',async t=>{
  const {frameReview}=await import('../src/production/frame-review.mjs')
  const {productionEvidence,productionSnapshot}=await import('../src/production/production-evidence.mjs')
  const text='测试',selection={},options={},snapshot=productionSnapshot(text,options,selection)
  const evidence=productionEvidence({text,selection,options,runId:'r',snapshot,clips:[0,1].map(i=>({
    id:'s'+i,prompt:'p',startSec:2*i,endSec:2*i+2,editSec:2,durationSec:4,
    performances:[{character_id:'A',micro_timeline:[{time:'0-1s',action:'眨眼'}]}],
    shotMaster:{scene_id:'room',actors:[{character_id:'A'}]}}))})
  const samples=[1.5,0,1].map(at=>({shot:'s0',actor:'A',at,png:at?'b.png':'a.png',promptHash:evidence.shots[0].promptHash,
    regions:{subject:[0,0,200,200],eyes:[95,60,24,8],mouth:[30,50,16,16]}}))
  const manifest={runId:'r',sourceSha256:snapshot.sourceSha256,samples}
  const read=name=>png(name==='a.png'?1:2)
  const r=frameReview(evidence,manifest,read),last=r.rows.at(-1)
  assert.deepEqual(r.rows[0].cues[0].tracks,['眼神'])
  assert.deepEqual(last.cues,[])
  assert.equal(last.values.subject.previous.meanAbsoluteDifference,0)
  assert.ok(last.values.subject.first.meanAbsoluteDifference>0)
  assert.ok(last.values.eyes.first.meanAbsoluteDifference>0)
  assert.equal(last.values.mouth.first.meanAbsoluteDifference,0)
  assert.deepEqual(r.unsampled,['s1'])
  assert.equal(r.renderedVideo,null)
  assert.throws(()=>frameReview(evidence,{...manifest,samples:[{...samples[0],at:2}]},read),/剪入/)
  assert.throws(()=>frameReview(evidence,{...manifest,samples:[{...samples[0],actor:'B'}]},read),/角色/)
  assert.throws(()=>frameReview(evidence,{...manifest,samples:[{...samples[0],promptHash:'other'}]},read),/版本/)
  const dir=await temp(t)
  for(const name of ['a.png','b.png'])await writeFile(join(dir,name),read(name))
  const args=['evidence.json','manifest.json'].map(name=>join(dir,name))
  await writeFile(args[0],JSON.stringify(evidence))
  await writeFile(args[1],JSON.stringify(manifest))
  const {execFileSync}=await import('node:child_process')
  const {fileURLToPath}=await import('node:url')
  assert.deepEqual(JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('../src/production/frame-review.mjs',import.meta.url)),...args])),r)
})
