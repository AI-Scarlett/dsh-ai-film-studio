import assert from 'node:assert/strict'
import test from 'node:test'
import {reviewStage} from '../src/stage-review.mjs'
import {crewPatchAllowed} from '../src/crew/semantic-review.mjs'

const upstream={owner:'06',code:'blocking',message:'CLIP_001：表演起幅未说明杯子是否触唇',shot_ids:['CLIP_001']}
const local={owner:'10',code:'prompt',message:'CLIP_002：图像起幅提前露出后续笑容',shot_ids:['CLIP_002']}
const route=(...tickets)=>({decision:'route',patches:[],issues:tickets.map(t=>t.message),tickets})
const patch={path:['image_tasks',1,'prompt'],basis:'source',value:'待核实的画面描述'}
const original={...route(upstream,local),tickets:[upstream],patches:[patch]}
const corrected={...route(upstream,local),issue_ids:['I1','I2']}
const images={image_tasks:['CLIP_001','CLIP_002'].map(shot_id=>({shot_id,prompt:'原画面'}))}

async function review(first,second,{draft=images,role_id='10',stage='crew_image_prompt'}={}){
  const key=Object.keys(draft)[0],ids=draft[key].map(r=>r.shot_id)
  const ticketScope={ids:[...ids,'CLIP_003'],owners:['04','06'],clips:ids.map(shot_id=>({shot_id}))}
  const prompts=[]
  const untouched=structuredClone(draft)
  let report
  await assert.rejects(reviewStage({stage,role_id,draft,ticketScope,redesignScope:{key,ids},
    selection:{provider:'fixture',model:'offline'},allowPatch:(path,_,value)=>crewPatchAllowed(path,value),
    bridge:{stageReview:true,completeJson:async({prompt})=>{
      prompts.push(JSON.parse(prompt))
      return prompts.length===1?first:second
    }}}),e=>{
    report=e.report
    return e.code==='STAGE_REVIEW_BLOCKED'
  })
  assert.deepEqual(draft,untouched)
  assert.deepEqual(report.changes,[])
  assert.equal(report.redesign,undefined)
  return {report,correction:prompts[1]?.correction}
}

test('上游工单夹带本岗补丁时先整体拒收，保留原问题顺序及责任岗，复核完整工单后才允许派单',async()=>{
  for(const tickets of [[upstream,local],[local,upstream]]){
    const {report,correction}=await review({...original,issues:tickets.map(t=>t.message)},
      {...corrected,tickets,issues:undefined})
    assert.deepEqual(correction.targets,tickets.map(({owner,shot_ids:ids})=>({owner,ids,candidates:[]})))
    assert.deepEqual(report.ticket_errors,[{round:1,field:'patches',code:'mixed'}])
    assert.equal(report.attempts,2)
    assert.deepEqual(report.localRepairs,[{...local,severity:'error'}])
    assert.deepEqual(report.tickets,[{...upstream,severity:'error'}])
  }
})

test('更正不得越权转交本岗、挪镜、漏单、调序、夹入补丁或直接通过',async()=>{
  for(const proposal of [
    route(upstream,{...local,owner:'04'}),route(upstream,{...local,shot_ids:upstream.shot_ids}),
    route({...upstream,owner:'04'},local),route({...upstream,shot_ids:local.shot_ids},local),
    route(upstream),route(local),route(local,upstream),original,
    {...corrected,patches:[patch]},{...corrected,decision:'repair',patches:[patch]},
    {...corrected,issue_ids:['I2','I1']},{decision:'pass',issues:[],patches:[]}
  ]){
    const {report}=await review(original,proposal)
    assert.deepEqual(report.tickets,[])
    assert.equal(report.localRepairs,undefined)
  }
})

test('不从错引、含混镜号、越界路径或受保护字段推定本岗责任',async()=>{
  for(const input of [
    {...original,tickets:[{...upstream,message:'未引用原文'}]},
    {...original,tickets:[{...upstream,shot_ids:['UNKNOWN']}]},
    {...original,issues:[upstream.message,'CLIP_001 和 CLIP_002 的画面混在一起']},
    {...original,issues:[upstream.message,'起幅提前露出后续笑容']},
    ...[['image_tasks',0,'prompt'],['image_tasks',3,'prompt'],['other',1,'prompt'],
      ['image_tasks',1,'approved'],['image_tasks',1,'reference_slots']].map(path=>
      ({...original,patches:[{...patch,path}]}))
  ]){
    const {report,correction}=await review(input,corrected)
    assert.equal(correction.mixed,undefined)
    assert.deepEqual(report.tickets,[])
    assert.equal(report.localRepairs,undefined)
  }
})

test('摄影岗补丁下标由实际表格解析，不能把光向问题转派导演',async()=>{
  const draft={shot_camera_specs:['CLIP_007','CLIP_005'].map(shot_id=>({shot_id,lighting:{key_light:'左'}}))}
  const options={draft,role_id:'05',stage:'crew_cinematographer'}
  const director={owner:'04',code:'blocking',message:'CLIP_007：动作与画内范围冲突',shot_ids:['CLIP_007']}
  const camera={owner:'05',code:'camera',message:'CLIP_005：同场光向翻转',shot_ids:['CLIP_005']}
  const first={...route(director,camera),tickets:[director],patches:[
    {path:['shot_camera_specs',1,'lighting','key_light'],basis:'creative',value:'右'}]}
  const wrong=await review(first,route(director,{...camera,owner:'04'}),options)
  assert.deepEqual(wrong.report.tickets,[])
  const corrected=await review(first,route(director,camera),options)
  assert.deepEqual(corrected.report.localRepairs,[{...camera,severity:'error'}])
})

test('自动摄影仅可在保留所有原项时追加构图需求，整批复核后才可过',async()=>{
 const row={shot_id:'S',composition:'双人',framing_must_include:['甲','乙']}
 const apply=async(value,framingDraft=true)=>{
   let count=0
   const result=await reviewStage({stage:'crew_cinematographer',role_id:'05',framingDraft,verifyLastRepair:true,
    selection:{provider:'fixture',model:'offline'},draft:{shot_camera_specs:[row]},redesignScope:{key:'shot_camera_specs',ids:['S']},
    allowPatch:(path,_,v)=>crewPatchAllowed(path,v),bridge:{stageReview:true,completeJson:async()=>++count===1?
     {decision:'repair',issues:['S 构图需要信封'],patches:[
      {path:['shot_camera_specs',0,'composition'],basis:'creative',value:'双人与信封'},
      {path:['shot_camera_specs',0,'framing_must_include'],basis:'creative',value}]}:
     {decision:'pass',issues:[],patches:[]}}})
   assert.ok(count>1)
   return result.draft.shot_camera_specs[0]
 }
 const ok=['甲','乙','信封']
 assert.deepEqual(await apply(ok),{...row,composition:'双人与信封',framing_must_include:ok})
 for(const v of [['甲','信封'],['乙','甲','信封'],['甲','乙','甲']])assert.deepEqual(await apply(v),row)
 assert.deepEqual(await apply(ok,false),row)
})
