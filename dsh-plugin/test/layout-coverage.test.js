import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {assetAlias,copyPayload} from '../src/exporters/copy-prompt.mjs'
import {productionTables} from '../src/production/production-tables.mjs'
import {appendCoverageReview} from '../src/production/coverage-appendix.mjs'
import {precheckDelivery} from '../src/production/delivery-precheck.mjs'

const light={light_source:'侧光',color_temperature:'4500K',lighting_contrast:'低反差',light_quality:'柔光',shadow_detail:'阴影向后',lighting_purpose:'突出轮廓'}
const camera={...light,shot_size:'中景',focal_length:'50mm',aperture:'f/4',camera_height:'眼平',camera_angle:'平视',composition:'居中',framing_must_include:['纸盒'],focus_target:'纸盒',depth_of_field:'浅景深',camera_motion:{primary:'固定'}}
const director={spatial_lock:{positions:[{character_id:'C001',world_mark:'窗下',facing:'朝右'}],match_in:'托住',match_out:'举起'},prop_handoff:'单手托盒'}
const masters=[{id:'L001',kind:'scene',name:'屋内',sceneLight:light},{id:'C001',kind:'character',name:'小林'},{id:'P001',kind:'prop',name:'纸盒'}]
const components=masters.map(m=>m.id)
const plate={id:'layout:CLIP_002:3',kind:'layout',name:'合并站位及场景参考',componentIds:components}
const quotes=['屋内的北窗有光透进来。','小林站在靠窗的位置。','纸盒仍然放在手掌上。']
function sample(tracked=false,direct=false){
  const groups=[direct?masters:masters.slice(0,2),[plate]]
  if(tracked)groups.push(masters.slice(0,2))
  const clips=groups.map((refs,i)=>{
    const id='CLIP_00'+(i+1)
    const bindings=refs.map((r,n)=>({...r,slot:'Reference '+(n+1)}))
    const manifest=bindings.map(r=>'\x60'+r.id+'\x60 '+r.name+' → '+r.slot)
    const prompt=bindings.map(r=>r.slot).join('；')+'。'+quotes.slice(0,tracked || refs[0]===plate?3:2).join('')
    const copy=copyPayload({mode:'multi_ref',reference_list:bindings,compiled_prompt:prompt,production_note:{reference_list:manifest}})
    assert.deepEqual(copy.errors,[])
    const text=['### 镜头 '+(i+1)+'｜片段','- 时长：4 秒 ｜ 模态：multi_ref ｜ 镜号：'+id,
      '- 挂图清单：'+manifest.join('；'),copy.receipt,'\x60\x60\x60text',copy.text,'\x60\x60\x60']
    return {id,sourceKind:'crew',bindings,text,shotIR:{camera,director,video:{shot_id:id,action_sequence:{起势:'托住',落点:'举起'}}}}
  })
  const tables=productionTables({clips,assets:masters,propRecords:[{prop_id:'P001',state_timeline:clips.filter((c,i)=>tracked || i===1).map(c=>({shot_id:c.id,holder:'C001',position:'手掌'}))}]})
  const text=['## 一、素材资产提示词',...masters.flatMap((m,i)=>['### '+['场景','角色','道具'][i],
    '#### '+m.name+'（主资产 · '+(i<2 || direct?'实际挂图':'制作依赖')+'） \x60'+m.id+'\x60',
    ...(i<2 || direct?['- **固定挂图名**　'+assetAlias(m)]:[]),'- **中文**：'+m.name,'- **英文**：Full reference']),
    '## 二、视频生成提示词',...clips.flatMap(c=>c.text),'## 审计与修复',...tables,
    '### 事件台账 · 分配 2/2','- E1 ｜ L3 → CLIP_001','- E2 ｜ L4 → CLIP_002',
    ...(tracked?['- E3 ｜ L5 → CLIP_003']:[]),
    '### 参考素材与变体',...masters.map((m,i)=>'- '+m.id+' · '+m.name+'（主资产 · '+(i<2 || direct?'实际挂图） → CLIP_001'+(tracked && i<2?' / CLIP_003':''):'制作依赖） → 未直接挂入视频')),
    '- '+plate.id+' · '+plate.name+'（站位合成图 · 实际挂图） → CLIP_002 ｜ 来源：'+components.join('、'),''].join('\n')
  const result={events:[{id:'E1',ids:components.slice(0,tracked?3:2),evidence:'人和场景'},{id:'E2',ids:[...components],evidence:'托盒'}],
    assets:clips.flatMap((c,i)=>components.slice(0,i || tracked?3:2).map((id,j)=>({id,shot:c.id,
      quote:quotes[j],quoteId:'Q'+(i+1)+'_'+(j+1),basis:'逐项核对'+id,use:i===1?'component':j===2 && !(direct && i===0)?'tracked_prop':'direct',
      ...(i===1?{layoutId:plate.id}:{}),...(j===2?{state:'手掌'}:{})}))),
    coverage_qc:{passed:true,missing_entities:[]}}
  if(tracked)result.events.push({id:'E3',ids:[...components],evidence:'托盒延续'})
  return {text:text.replace('分配 2/2',tracked?'分配 3/3':'分配 2/2'),result}
}
function read({text,result}){
  const reviewed=appendCoverageReview(text,{markdownHash:createHash('sha256').update(text).digest('hex'),passed:true,missing:[],result})
  return precheckDelivery(reviewed,{full:true})
}
test('单槽合成参考按来源逐项核验，同一主资产可在另一镜直接挂图',()=>{
  const doc=sample()
  const before=precheckDelivery(doc.text,{full:true})
  assert.deepEqual(before.specChecks.unused,['P001'])
  const {warnings,failures,specChecks:s}=read(doc)
  assert.deepEqual(failures,[])
  assert.deepEqual(warnings,[])
  assert.deepEqual(s.coveredComponents,components)
  assert.deepEqual(s.unused,[])
  assert.equal(s.textOnly,undefined)
  assert.deepEqual([s.shotRows,s.baseAssets,s.referenced,s.layoutSlots],[2,3,2,1])
  doc.text=doc.text.replace('站位合成图 · 实际挂图）','站位合成图 · 实际挂图 · 计划变体）')
  assert.deepEqual(read(doc).specChecks.coveredComponents,components)
})
test('合成图漏项、错镜、嵌套、混槽、登记重复和缺逐项依据均不能清除闲置提示',()=>{
  for(const mutate of [
    d=>d.text=d.text.replace('### 合成参考图来源','### 其他'),
    d=>d.text=d.text.replace('来源：L001、C001、P001','来源：C001、L001、P001'),
    d=>d.text=d.text.replace('CLIP_002 ｜ 来源：','CLIP_001 ｜ 来源：'),
    d=>d.text=d.text.replace(/^- layout:.*$/mu,'$&\n$&'),
    d=>d.text=d.text.replace(/^\| CLIP_002 \| layout:.*$/mu,'$&\n$&'),
    d=>d.text=d.text.replace(/^#### 纸盒.*$/mu,'$&\n$&'),
    d=>d.text=d.text.replace('未直接挂入视频','未直接挂入视频 ｜ 来源：C001'),
    d=>d.text=d.text.replaceAll('L001、C001、P001','L001、C001、C001'),
    d=>d.text=d.text.replaceAll('L001、C001、P001','L001、C001、layout:1'),
    d=>d.text=d.text.replace('道具合成参考','画外登记'),
    d=>d.text=d.text.replace('手掌 | 托住','手背 | 托住'),
    d=>d.text=d.text.replace('合并站位及场景参考 → Reference 1','合并站位及场景参考 → Reference 1；\x60C001\x60 小林 → Reference 2'),
    d=>d.text=d.text.replace(assetAlias(plate)+'。','只有文字。'),
    d=>d.result.assets.pop(),d=>d.result.assets.splice(2,1),d=>d.result.events[1].ids.pop(),
    d=>d.result.events[1].ids.push('P001'),d=>d.result.assets[4].quoteId=d.result.assets[3].quoteId,
    d=>d.result.assets[4].quote=assetAlias(plate),
    d=>d.result.assets[4].quote='另一段没有出现的文字',d=>d.result.assets[4].basis='',
    d=>delete d.result.assets[4].quoteId,d=>delete d.result.assets[4].state,
    d=>d.result.assets[4].layoutId='layout:2',d=>d.result.assets[4].use='single_prop',
    d=>d.result.assets[0].layoutId=plate.id
  ]){
    const doc=sample()
    mutate(doc)
    const r=read(doc)
    assert.equal(r.specChecks.coveredComponents,undefined,String(mutate))
    assert.ok(r.specChecks.unused.includes('P001'),String(mutate))
    assert.ok(r.warnings.some(w=>w.includes('独立场记回溯无效')),String(mutate))
  }
})
test('同一道具按镜切换直挂、合成和台账，状态与引文缺一不可',()=>{
  for(const direct of [false,true]){
    const doc=sample(true,direct)
    const r=read(doc)
    assert.deepEqual(r.failures,[])
    assert.deepEqual(r.warnings,[])
    assert.deepEqual(r.specChecks.coveredComponents,components)
    assert.equal(r.specChecks.textOnly,undefined)
    for(const mutate of [
      d=>d.result.assets.pop(),
      d=>d.result.assets[8].use='single_prop',
      d=>d.result.assets[8].layoutId=plate.id,
      d=>d.result.assets[8].quote='只在别处写过的引文。',
      d=>d.result.assets[8].quoteId='Q2_3',
      d=>d.result.assets[8].state='已放下',
      d=>delete d.result.assets[2].state,
      d=>delete d.result.assets[8].quoteId,
      d=>d.result.assets[8].basis='',
      d=>d.result.events[2].ids.pop(),
      d=>d.text=d.text.replace(/^\| CLIP_003 \| P001 .*$/mu,''),
      d=>d.text=d.text.replace('CLIP_003 | P001 | 道具登记，未直接挂图','CLIP_003 | P001 | 道具参考'),
      d=>d.text=d.text.replace('道具合成参考','画外登记'),
      d=>d.text=d.text.replace('来源：L001、C001、P001','来源：L001、C001'),
      d=>d.result.assets[6].use='tracked_prop'
    ]){
      const broken=structuredClone(doc)
      mutate(broken)
      assert.ok(read(broken).warnings.some(w=>w.includes('独立场记回溯无效')),String(mutate))
    }
  }
})

function ensembleDoc(){
  const cast=['小林','小方','小吴'].map((name,i)=>({id:'C00'+(i+1),name,kind:'character'}))
  const parts=cast.map(a=>a.id),all=[masters[0],...cast],ids=all.map(a=>a.id)
  const layout={kind:'layout',id:'layout:1',name:'3人站位合成图',componentIds:parts}
  const quote='三人在窗边并排站立，依次望向街上。'
  const clips=['CLIP_001','CLIP_002'].map((id,i)=>{
    const bindings=[...all,layout].map((a,n)=>({...a,slot:'Reference '+(n+1)}))
    if(i)[bindings[1],bindings[2]]=[bindings[2],bindings[1]]
    const manifest=bindings.map(a=>'\x60'+a.id+'\x60 '+a.name+' → '+a.slot)
    const copy=copyPayload({mode:'ref_video',reference_list:bindings,compiled_prompt:bindings.map(a=>a.slot).join('；')+'。'+quote})
    assert.deepEqual(copy.errors,[])
    const text=['### 镜头 '+(i+1)+'｜片段','- 时长：4 秒 ｜ 模态：ref_video ｜ 镜号：'+id,
      '- 挂图清单：'+manifest.join('；'),copy.receipt,'\x60\x60\x60text',copy.text,'\x60\x60\x60']
    return {id,sourceKind:'crew',modality:'ref_video',bindings,text,shotIR:{camera,director,video:{shot_id:id,action_sequence:{起势:'站立',落点:'望向街上'}}}}
  })
  const text=['## 一、素材资产提示词',...all.flatMap((m,i)=>[
    ...(!i?['### 场景']:i===1?['### 角色']:[]),'#### '+m.name+'（主资产 · 实际挂图） \x60'+m.id+'\x60',
    '- **固定挂图名**　'+assetAlias(m),'- **中文**：'+m.name,'- **英文**：Full reference']),
    '## 二、视频生成提示词',...clips.flatMap(c=>c.text),'## 审计与修复',...productionTables({clips,assets:[...all,layout]}),
    '### 事件台账 · 分配 2/2','- E1 ｜ L3 → CLIP_001','- E2 ｜ L4 → CLIP_002',
    '### 参考素材与变体',...all.map(m=>'- '+m.id+' · '+m.name+'（主资产 · 实际挂图） → CLIP_001 / CLIP_002'),
    '- layout:1 · 3人站位合成图（站位合成图 · 实际挂图 · 计划变体） → CLIP_001 / CLIP_002 ｜ 来源：C001、C002、C003 ｜ 英文待补全',''].join('\n')
  const result={events:clips.map((c,i)=>({id:'E'+(i+1),ids:[...ids],evidence:quote})),
    assets:clips.flatMap(c=>ids.map(id=>({id,shot:c.id,use:'direct',quote,quoteId:'Q1',basis:quote}))),
    shots:clips.map(c=>({shot:c.id,ensemble:{id:layout.id,componentIds:[...parts],basis:quote}})),
    coverage_qc:{passed:true,missing_entities:[]}}
  return {text,result}
}
test('复用附加站位图允许直挂顺序改变，严格回读按镜核对主档和独审凭据',()=>{
  const doc=ensembleDoc()
  const {warnings,failures,specChecks:s}=read(doc)
  assert.deepEqual(failures,[])
  assert.deepEqual(warnings,[])
  assert.deepEqual(s.coveredComponents,['C001','C002','C003'])
  assert.deepEqual([s.baseAssets,s.layoutSlots,s.referenced],[4,2,4])
  for(const edit of [
    d=>d.result.shots.pop(),d=>d.result.shots[0].ensemble.componentIds.reverse(),
    d=>d.result.events[0].ids.pop(),d=>d.result.events[0].ids.push('C001'),
    d=>d.result.shots[1].ensemble.id='layout:2',d=>d.result.shots[1].ensemble.basis='',
    d=>d.result.shots[1].shot='CLIP_001',d=>d.result.assets.pop(),
    d=>d.result.assets[1].use='component',d=>d.result.assets[1].layoutId='layout:1',
    d=>d.text=d.text.replace('C001、C002、C003','C001、C003、C002'),
    d=>d.text=d.text.replace('CLIP_001 / CLIP_002 ｜ 来源','CLIP_001 ｜ 来源'),
    d=>d.text=d.text.replace('C002\x60 小方','C002\x60 小吴'),
    d=>d.text=d.text.replace('### 角色','### 道具'),
    d=>d.text=d.text.replace('### 合成参考图来源','### 无效')
  ]){
    const broken=structuredClone(doc)
    edit(broken)
    assert.ok(read(broken).warnings.some(w=>w.includes('独立场记回溯无效')),String(edit))
  }
})
