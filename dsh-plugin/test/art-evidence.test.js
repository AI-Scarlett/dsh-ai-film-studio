import test from 'node:test'
import assert from 'node:assert/strict'
import {portraitBasis,stalePortrait,artBrief,artIssues,artBases} from '../src/crew/art-evidence.mjs'

test('人像、衣着和视角独立过期，文件批准信息不能当作身份',()=>{
  const actor={id:'A',visual_dna_locked:{hair:'黑发',eyes_brows:'浓眉'},wardrobe:'蓝外衣',view_specs:{front:'直视'}}
  const ref=view=>({asset_id:'A',view,portrait_basis:portraitBasis(actor,view)})
  const face=ref('front'),coat=ref('outfit')
  assert.deepEqual(stalePortrait(face,[{...actor,wardrobe:'雨衣',version:2}]),[])
  assert.match(stalePortrait(coat,[{...actor,wardrobe:'雨衣'}])[0],/服装/)
  assert.deepEqual(stalePortrait(coat,[{...actor,visual_dna_locked:{hair:'白发'}}]),[])
  assert.match(stalePortrait(face,[{...actor,visual_dna_locked:{hair:'白发'}}])[0],/身份/)
  assert.match(stalePortrait({...face,view:'back'},[actor])[0],/视角/)
  assert.deepEqual(stalePortrait(face,[{...actor,visual_dna_locked:{eyes_brows:'浓眉',hair:'黑发'}}]),[])
  assert.deepEqual(stalePortrait({view:'front'},[]),[])
  assert.equal(artIssues('07',{character_visual_assets:[{character_id:'A',visual_dna_locked:{costume_id:'coat'}}]}).length,1)
})

test('光照变体引用母场景，校验上传图版本、实际平面图和固定点',()=>{
  const layout={points:{门:[1,0],窗:[2,1]},landmarks:['门','窗']}
  const v={scene_id:'S',spatial_topology_locked:{layout},lighting_variants:[{shot_id:'1',time_weather:'夜雨'}]}
  const plate={layout_status:'verified',approval_source:'host_review',sha256:'1'.repeat(64),
    spatial_topology_locked:{reference_sha256:'1'.repeat(64),layout}}
  const read=p=>artBases('scene',v,p)
  assert.equal(read().basis,'planned')
  assert.equal(read(plate).basis,'observed')
  assert.equal(read({...plate,sha256:'2'.repeat(64)}).basis,'pending')
  assert.equal(read({...plate,approval_source:'proposal'}).basis,'pending')
  assert.equal(read(plate).variants[0].base,read(plate).base)
  assert.deepEqual(read(plate).variants[0].delta,{time_weather:'夜雨'})
  const check=delta=>artIssues('08',{scenes:[{...v,lighting_variants:[delta]}]})
  assert.deepEqual(check({layout:{...layout,landmarks:['窗','门']}}),[])
  assert.equal(check({layout:{...layout,points:{门:[2,1]}}}).length,1)
  assert.equal(check({scene_id:'T'}).length,1)
})

test('材料和色彩区分原文引用与设计，临时湿损不覆盖长期属性',()=>{
  const events=[{id:'E1',text:'小雨穿蓝色外套。'}],blocks=[{scene_block_id:'S1',event_ids:['E1']}]
  const check=(...fields)=>artIssues('09',{costumes:[{costume_id:'A',applicable_blocks:['S1'],
    description:'蓝色棉外套',condition:'湿透',field_evidence:fields}]},{events,blocks})
  const color={field:'color',value:'蓝色',basis:'source',event_id:'E1',quote:'蓝色外套'}
  const material={field:'material',value:'棉',basis:'design'}
  assert.deepEqual(check(color,material),[])
  assert.equal(check(color,color).length,1)
  assert.ok(check({...material,value:'湿透'}).some(s=>s.includes('临时状态')))
  assert.equal(check({...color,event_id:'E2'}).length,1)
  assert.equal(check({...color,quote:'蓝色棉外套'}).length,1)
  assert.equal(check({...material,quote:'蓝色外套'}).length,1)
  assert.deepEqual(artIssues('09',{costumes:[{costume_id:'legacy'}]}),[])
  assert.match(artIssues('09',{costumes:[{costume_id:'A',material:'棉',field_evidence:[]}]})[0],/material/)
  events[0].ledgerCast=['C2']
  const wrongOwner={costumes:[{character_id:'C1',costume_id:'coat',description:'蓝色外套',field_evidence:[color]}]}
  assert.match(artIssues('09',wrongOwner,{events,blocks})[0],/所属角色/)
})

test('同一道具开合沿用主编号，近脸镜只读当镜状态、不泄漏未来变化',()=>{
  const prop={prop_id:'P1',state_timeline:[{shot_id:'A',condition:'合拢'},{shot_id:'B',condition:'打开'},{shot_id:'C',condition:'合拢'}]}
  assert.deepEqual(artBases('prop',prop),{master:'P1',states:[{condition:'合拢',shots:['A','C']},{condition:'打开',shots:['B']}]})
  const outputs={'05':{data:{shot_camera_specs:[{shot_id:'A',shot_size:'面部大特写'}]}},'09':{data:{props:[prop]}}}
  const brief=artBrief('10',{batch:[{shot_id:'A'}],outputs})
  assert.match(brief,/近脸构图.*裤鞋/)
  assert.match(brief,/合拢/)
  assert.doesNotMatch(brief,/打开/)
  prop.state_timeline[0].prop_id='P2'
  assert.equal(artIssues('09',outputs['09'].data).length,1)
})

test('接稳镜按前镜交接、当前取景与持有人改变给出接点，不能借其他场次或无依据图像',async()=>{
 const {contactBrief}=await import('../src/crew/art-evidence.mjs')
 const order=[{shot_id:'A'},{shot_id:'B',ai_mode:'ref_video',refs:['P']}]
 const ok=data=>({stage_reviewed:true,data})
 const outputs={'04':ok({shots:[{shot_id:'A',scene_id:'L',spatial_lock:{match_out:'双方接触'}},
    {shot_id:'B',scene_id:'L',spatial_lock:{match_in:'交接点接触'},action:'顾客接稳'}]}),
   '05':ok({shot_camera_specs:[{shot_id:'B',composition:'递出者在画外'}]}),
   '06':ok({shot_performances:[{shot_id:'B',character_id:'C2',start_pose:'手触花茎'}]}),
   '09':ok({props:[{prop_id:'P',state_timeline:[{shot_id:'A',holder:'C1'},{shot_id:'B',holder:'C2'}]}]})}
 const check=()=>contactBrief(order.slice(1),order,outputs)
 assert.match(check(),/跨切交接依据.*递出者在画外.*手触花茎/)
 outputs['04'].data.shots[0].scene_id='L2'
 assert.equal(check(),'')
 outputs['04'].data.shots[0].scene_id='L'
 outputs['09'].stage_reviewed=false
 assert.equal(check(),'')
})

test('图像任务的交付样例与文字要求均明确逐槽标注用途',async()=>{
 const {autoCrewSchema}=await import('../src/crew/judgement.mjs')
 const schema=autoCrewSchema('10')
 assert.deepEqual(Object.keys(JSON.parse(schema.split('\n')[0]).image_tasks[0].reference_slots[0]),['asset_id','purpose'])
 assert.match(schema,/必填 asset_id 和 purpose/)
 assert.doesNotMatch(schema,/只填 asset_id/)
})
test('旧道具时间线只读识别明确的整镜收纳和画外声明，保留取出、入镜及字段矛盾',async()=>{
 const {hiddenProp,propView}=await import('../src/crew/reference-coverage.mjs')
 const row=Object.freeze({position:'许晴画外持有；offscreen=true。',condition:'完整单枝向日葵。'})
 assert.equal(propView(row).offscreen,true)
 assert.equal(row.offscreen,undefined)
 for(const edit of [{visible:true},{visibleQuantity:1},{offscreen:false},{condition:'后入画'},{position:'许晴手持；offscreen=true。'},{position:'许晴并非画外持有；offscreen=true。'}])
   assert.equal(hiddenProp({...row,...edit}),false)
 const pocket={position:'许晴衣袋内；尚未取出。',condition:'收纳状态，外观未展示。'}
 assert.equal(propView(pocket).visible,false)
 assert.equal(hiddenProp({...pocket,condition:'露出一角'}),false)
 assert.equal(hiddenProp({...pocket,position:'许晴从衣袋取出'}),false)
})

import {storageBrief} from '../src/crew/art-evidence.mjs'
test('收纳镜提示明确区分挂图与隐藏，服装抄录错误指向本岗具体字段',()=>{
 const shot={shot_id:'S3',action:'她把车票收进衣袋',prop_ids:['P1']}
 assert.equal(storageBrief([{...shot,prop_ids:[]}]),'')
 assert.equal(storageBrief([{...shot,action:'她从衣袋里取出车票'}]),'')
 assert.match(storageBrief([shot]),/S3.*visible=false.*取出/)
 const brief=storageBrief([{...shot,refs:['C','P1']},{shot_id:'S4',prop_ids:[],refs:['C']}])
 assert.ok(brief.includes('["S4",[],["C"]]'))
 assert.match(brief,/收纳镜起幅.*不能为收幅隐藏/)
 const issues=artIssues('09',{costumes:[{costume_id:'A',description:'青色衬衫',field_evidence:[{field:'color',basis:'design',value:'蓝色'}]}]})
 assert.match(issues[0],/09.*"costumes",0,"field_evidence",0,"value"/)
})

import {prematureHoldIssues} from '../src/crew/art-evidence.mjs'
test('人物档案不得将到达后首次持有的物件提前到登台过程',()=>{
 const shots=[{shot_id:'A',scene_id:'L',character_ids:['C'],action:'小明走上舞台',prop_ids:[]},
  {shot_id:'B',scene_id:'L',character_ids:['C'],action:'小明手中拿着奖杯',prop_ids:['P'],visual_specs:[{id:'P',name:'奖杯',kind:'prop'}]}]
 const read=behavior=>prematureHoldIssues(shots,[{name:'小明',behavior}])
 assert.ok(read('拿着奖杯，在朋友陪伴下走上舞台').length)
 assert.deepEqual(read('走上舞台，手中拿着奖杯'),[])
 assert.deepEqual(read('没有拿着奖杯走上舞台'),[])
 shots[0].prop_ids=['P']
 assert.deepEqual(read('拿着奖杯走上舞台'),[])
})

import {wardrobeDraft} from '../src/crew/art-evidence.mjs'
test('仅从未锁定设计中重取唯一版型，不覆盖服装原句、来源、重复或否定',()=>{
 const description='深色直身外套与长裤',e={field:'cut',value:'直身外套与长裤',basis:'design'}
 const c={description,field_evidence:[e]},changes=[]
 const [draft]=wardrobeDraft([c],changes)
 assert.equal(draft.field_evidence[0].value,'直身')
 assert.equal(draft.description,c.description)
 assert.equal(changes[0].before,c.field_evidence[0].value)
 for(const x of [{...c,locked:true},{...c,description:description+'，直身裙'},{...c,description:'非'+e.value},{...c,field_evidence:[{...e,basis:'source'}]}])
   assert.equal(wardrobeDraft([x],[])[0],x)
})

import {wardrobeOverflow} from '../src/crew/art-evidence.mjs'
test('服装审核前仅移出正文已有的非剪裁设计注记，变更可逆且预检口径一致',()=>{
 const cut=value=>({field:'cut',value,basis:'design'})
 const style=cut('简洁'),mark=cut('无校徽'),shape=cut('直身外套与长裤')
 const color={field:'color',basis:'design',value:'蓝色'}
 const c={description:'简洁的蓝色直身外套与长裤，无校徽',field_evidence:[style,shape,mark,color]}
 const changes=[],[result]=wardrobeDraft([c],changes)
 assert.deepEqual(wardrobeOverflow([c]),[])
 assert.deepEqual(result.field_evidence,[cut('直身'),color])
 assert.deepEqual(artIssues('09',{costumes:[result]}),[])
 assert.equal(result.description,c.description)
 assert.deepEqual(changes.map(r=>[r.path[3],r.before]),[[2,mark],[0,style],[0,shape.value]])
 assert.equal(c.field_evidence.length,4)
 assert.equal(wardrobeDraft([result],[])[0],result)
 assert.deepEqual(wardrobeDraft([{...c,field_evidence:[style,mark]}],[])[0].field_evidence,[])
 for(const e of [{basis:'source'},{quote:'简洁'},{event_id:'E'},{locked:true},{approved:true},{field:'color'},{value:'无图案'},{value:'直身'}]){
   const x={...c,field_evidence:[{...style,...e}]}
   assert.equal(wardrobeDraft([x],[])[0],x)
 }
 const robe={...c,description:'深色学士袍',field_evidence:[{...style,value:'学士袍'}]}
 assert.deepEqual(wardrobeDraft([robe],[])[0].field_evidence,[])
 robe.field_evidence[0].basis='source'
 assert.equal(wardrobeDraft([robe],[])[0],robe)
 assert.equal(wardrobeOverflow([{...c,approved:true}]).length,1)
})

import {propFramingBrief} from '../src/crew/art-evidence.mjs'
test('摄影先对照同镜可见物和导演登记，多物构图不得将隐藏物当必入画',()=>{
 const visual_specs=['围巾','手套','车票'].map((name,i)=>({name,id:'P'+i,kind:'prop'}))
 const visual_state=visual_specs.map(({id})=>({id,visible:true}))
 const shot={shot_id:'A',visual_specs,visual_state}
 const d={shot_id:'A',spatial_lock:{reference_ids:['P0','P1','P2']}}
 for(const edit of [{visible:false},{offscreen:true},{visibleQuantity:0}]){
   const hint=propFramingBrief([{...shot,visual_state:[...visual_state.slice(0,2),{id:'P2',...edit}]}],[d])
   assert.match(hint,/framing_must_include.*围巾.*手套/)
   assert.doesNotMatch(hint,/车票/)
 }
 for(const dirs of [[],[d,d],[{...d,shot_id:'B'}],[{...d,spatial_lock:{reference_ids:['P0']}}]])
   assert.equal(propFramingBrief([shot],dirs),'')
 assert.equal(propFramingBrief([{...shot,visual_state:[]}],[d]),'')
 const held={shot_id:'A',prop_handoff:'她继续手持车票'}
 assert.match(propFramingBrief([{shot_id:'A'}],[held]),/手持车票.*framing_must_include.*不强制露出/)
 assert.equal(propFramingBrief([{shot_id:'B'}],[held]),'')
})

import {openingPoseError} from '../src/crew/director-order.mjs'
test('起幅同一肢体不能同时完成和未做同一动作，区分后续状态与否定示例',()=>{
 for(const p of ['起幅：她伸出的空手尚未伸出、尚未握住。','他抬起的右手还没抬起。','举起的双手并未举起'])
   assert.match(openingPoseError(p),/自相矛盾/)
 for(const p of ['伸出的手尚未碰到门','伸出的手尚未伸出画面','即将伸出的空手尚未伸出','不要写“伸出的空手尚未伸出”。','抬起的右手还没放下','她的空手尚未伸出，另一只手拿着票。',null])
   assert.equal(openingPoseError(p),'')
})

import {stowedLedger} from '../src/crew/art-evidence.mjs'
test('收纳后明确隐藏但仍持有的道具逐镜登记，不用图片槽推断持有人',()=>{
  const shots=[{shot_id:'A',scene_id:'D',prop_ids:['P'],action:'林雨把车票收进自己的口袋',
    visual_specs:[{kind:'prop',name:'车票',id:'P'},{kind:'character',name:'林雨',id:'C'}]},
    {shot_id:'B',scene_id:'E',prop_ids:[],action:'林雨上车'},{shot_id:'F',scene_id:'E',prop_ids:[],action:'林雨坐下'}]
  const ds=shots.map(({shot_id,scene_id},i)=>({shot_id,scene_id,prop_handoff:i?'车票仍在林雨口袋里，不露出、不转移。':'林雨把车票收进口袋。'}))
  const stowed=stowedLedger(shots,ds)
  assert.deepEqual(stowed.map(r=>r.shot),['B','F'])
  const check=state_timeline=>artIssues('09',{props:[{prop_id:'P',state_timeline}]},{stowed})
  const good=stowed.map(({shot,holder})=>({shot_id:shot,holder,position:'口袋里',condition:'未露出',visible:false}))
  assert.deepEqual(check(good),[])
  assert.equal(check([]).length,2)
  for(const bad of [{visible:'false'},{holder:'Y'},{position:'手中'},{condition:''}]){
    assert.equal(check([{...good[0],...bad},good[1]]).length,1)
  }
  for(const prop_handoff of ['林雨取出车票，先前在林雨口袋里未露出','车票不露出','林雨身旁，车票仍在河生的衣袋内未露出','车票在林雨口袋内，仍可见']){
    assert.deepEqual(stowedLedger(shots,[ds[0],{...ds[1],prop_handoff},ds[2]]),[])
  }
  assert.deepEqual(stowedLedger(shots,[...ds,ds[1]]),[])
})

test('卷起物只在明确要求露出内页且唯一道具状态矛盾时退摄影',async()=>{
 const {rolledFraming}=await import('../src/crew/art-evidence.mjs')
 const s={shot_id:'a',scene_id:'L',visual_specs:[{kind:'prop',id:'P',name:'卷轴证书'}]}
 const d={...s,spatial_lock:{reference_ids:['P']},prop_handoff:'持有卷轴证书'}
 const c={shot_id:'a',framing_must_include:['手持的卷轴证书卷筒及外露证书面']}
 const p={prop_id:'P',name:'卷轴证书',state_timeline:[{shot_id:'a',condition:'持续手持，卷起状态。',visible:true}]}
 assert.match(rolledFraming(s,c,d,[p]),/仅修摄影/)
 for(const q of [{locked:true},{framing_must_include:['卷轴证书卷筒外侧']},{framing_must_include:['卷轴证书不外露证书面']}])
   assert.equal(rolledFraming(s,{...c,...q},d,[p]),undefined)
 assert.equal(rolledFraming(s,c,{...d,action:'展开证书'},[p]),undefined)
 for(const ledger of [[],[p,p],[{...p,prop_id:'X'}]])assert.equal(rolledFraming(s,c,d,ledger),undefined)
})
