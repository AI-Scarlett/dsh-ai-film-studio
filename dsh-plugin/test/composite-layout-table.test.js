import test from 'node:test'
import assert from 'node:assert/strict'
import {renderClip} from '../src/production/render.mjs'
import {copyPayload} from '../src/exporters/copy-prompt.mjs'
import {productionTables,continuityLinks} from '../src/production/production-tables.mjs'

const alias='@LAYOUT_CLIP_042_4_合并站位及场景参考'
function sample(){
  const assets=[
    {id:'L5',kind:'scene',name:'车库'},{id:'C4',kind:'character',name:'修理工'},
    {id:'P3',kind:'prop',name:'工具箱'},{id:'P1',kind:'prop',name:'扳手'}
  ]
  const binding={kind:'layout',name:'合并站位及场景参考',id:'layout:CLIP_042:4',componentIds:assets.map(a=>a.id)}
  const turn={id:'D1',mode:'voice_over',characterId:'C4',speaker:'修理工',text:'找到了。'}
  const clip={sourceKind:'crew',id:'CLIP_042',vendor:'veo31@gateway',modality:'multi_ref',durationSec:8,
    bindings:[binding],speaker:turn.speaker,mode:turn.mode,dialogueIds:[turn.id],dialogue:turn.text,
    audio:{speechRoute:'native',mode:turn.mode},action:'修理工在车库放下工具箱，拿起扳手。',
    shotIR:{video:{action_sequence:{起势:'提着工具箱',落点:'握住扳手'}}}}
  const {referenceList,prompt,dialect}=renderClip({},clip)
  const propRecords=['P3','P1'].map(prop_id=>({prop_id,state_timeline:[{shot_id:clip.id,holder:'C4',condition:'完整'}]}))
  const roleEvidence=[{costumes:[{costume_id:'K1',character_id:'C4',description:'工装'}]}]
  return {assets,source:{dialogues:[turn]},clips:[{...clip,referenceList,prompt,dialect}],propRecords,roleEvidence}
}

test('单个合成挂图保持一个真实槽，按原序追溯服装、道具与发言人',()=>{
  const result=sample(),[c]=result.clips,original=structuredClone(result)
  const copy=copyPayload({mode:c.modality,compiled_prompt:c.prompt,reference_list:c.referenceList,prompt_dialect:c.dialect})
  assert.deepEqual(copy.errors,[])
  assert.deepEqual(copy.rows.map(b=>[b.kind,b.alias]),[['layout',alias]])
  assert.equal(copy.text.split(alias).length,3)
  assert.doesNotMatch(copy.text,/@(?:CHAR|SCENE|PROP)_/u)
  const table=productionTables(result)
  assert.ok(table.includes('| 镜号 | 合成图 ID | 固定挂图名 | 来源主资产 ID |'))
  assert.ok(table.includes('| CLIP_042 | layout:CLIP_042:4 | '+alias+' | L5、C4、P3、P1 |'))
  assert.deepEqual(continuityLinks(result).map(r=>r.slice(1,4)),[
    ['K1','服装档案随角色核对','C4'],['P3','道具合成参考','C4'],['P1','道具合成参考','C4']
  ])
  assert.ok(!table.includes('### 原声画外音依据'))
  assert.deepEqual(productionTables({...result,layoutMasters:result.assets,assets:[]}),table)
  assert.deepEqual(result,original)
})

test('画外道具和真正的画外发言人保持原有登记',()=>{
  const r=sample()
  r.propRecords[1].state_timeline[0].offscreen=true
  r.source.dialogues[0].characterId='C8'
  const text=productionTables(r).join('\n')
  assert.match(text,/P1 \| 画外登记/u)
  assert.match(text,/CLIP_042 \| C8 \| 修理工 \| 找到了。/u)
})

test('缺主档、重复、嵌套或混槽时不把整组原料推断为已挂图',()=>{
  for(const change of [
    r=>r.assets.pop(),r=>r.assets[0].name=' ',r=>r.assets.push(r.assets[2]),
    r=>r.assets[3].parentId='P9',r=>r.assets[0].kind='layout',
    (r,c,b)=>b.componentIds.push('P1'),(r,c,b)=>b.componentIds=[],
    (r,c,b)=>b.name='',(r,c,b)=>b.kind='keyframe',
    (r,c)=>c.bindings.push({id:'L5',kind:'scene'}),
    (r,c)=>c.referenceList.push(c.referenceList[0]),
    (r,c)=>c.referenceList[0].id='layout:CLIP_010:4',
    (r,c)=>c.modality='t2v'
  ]){
    const r=sample(),c=r.clips[0]
    change(r,c,c.bindings[0])
    assert.doesNotMatch(productionTables(r).join('\n'),/合成参考图来源|服装档案随角色核对|道具合成参考/u,String(change))
    assert.ok(continuityLinks(r).every(row=>row[2]==='道具登记，未直接挂图'))
  }
})
