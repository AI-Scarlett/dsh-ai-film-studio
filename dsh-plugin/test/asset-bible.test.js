import test from 'node:test'
import assert from 'node:assert/strict'
import {profileFixture} from './story-profiles.test.js'
import {prepareBible,requireBible,applyTimeline,marker,stampScript,assertScript} from '../src/asset-bible.mjs'
import {decomposeScreenplay,writeScreenplay} from '../src/ai.mjs'
import {buildPreproductionAssets} from '../src/storyboard/preproduction-assets.mjs'
import {compileBoundaryFrame} from '../src/storyboard/image-prompt-compiler.mjs'
import {prepareMaterials} from '../src/preparation.mjs'

function fixture() {
  const b=profileFixture()
  const t={scene:'候车室',characters:['林夏'],props:['皮箱']}
  b.timeline=[{...t,id:'T1',date:'2008-12-31',changes:[
    {kind:'characters',name:'林夏',field:'costume',value:'红色羽绒服',en:'red down jacket',reason:'冬季出门换装'},
    {kind:'characters',name:'林夏',field:'voice',value:'低沉沙哑慢速',en:'low husky slow',reason:'感冒后声音改变'},
    {kind:'scenes',name:'候车室',field:'weather',value:'大雪',en:'snow',reason:'寒潮到达'},
    {kind:'props',name:'皮箱',field:'damage',value:'左侧开裂',en:'cracked left side',reason:'跌落'}]},
    {...t,id:'T2',date:'1998-06-03',changes:[]},
    {...t,id:'T3',date:'2009-01-01',changes:[]}]
  return b
}
function scene(f,i) {
  return `第${i+1}场\n${marker(f)}\n【状态锁】${i?'承接上一场状态：时间跳转；':''}时间：${f.date}；地点：候车室；天气：${i===1?'晴朗':'大雪'}；服装：林夏=${i===1?'蓝呢扣衫':'红色羽绒服'}；手持物：林夏=皮箱\n林夏提起皮箱。`
}
test('倒叙、跨年与回到未来：编剧、拆解、参考图、首帧和声音按剧情时间继承',async()=>{
  const b=fixture(),plan=requireBible(b)
  const script=plan.frames.map(scene).join('\n')
  const current=()=>({provider:'mock',model:'writer'})
  const calls=[]
  const bridge={current,complete:async()=>script,completeJson:async({prompt,label})=>{
    if(label.includes('生产约束检查')) return {summary:'ok',findings:[]}
    calls.push(prompt)
    const id=`C${calls.length}`
    return {characters:[{id,name:'林夏'}],items:[{id:'P',name:'皮箱'}],scenes:[{id:'S',name:'候车室'}],shots:[{scene_id:'S',duration_sec:5,character_ids:[id],prop_ids:['P'],action:'林夏提起皮箱。',script_anchor:'林夏提起皮箱。',dialogue:'等一下。',dialogue_speaker:'林夏',narrative_purpose:'候车'}]}
  }}
  const draft=await writeScreenplay(bridge,{story:{body:'林夏重回车站，想起往事。',asset_bible:b}})
  assert.deepEqual(draft.visual_errors,[])
  const doc=await decomposeScreenplay(bridge,{body:draft.body,asset_bible:b,external_draft:true})
  assert.equal(calls.length,3)
  const [winter,summer,back]=doc.shots
  assert.deepEqual(summer.character_ids,['C1'])
  assert.deepEqual(doc.shots.map(s=>s.story_date),['2008-12-31','1998-06-03','2009-01-01'])
  const terms=s=>s.visual_specs.map(v=>v.zh).join('；')
  assert.match(terms(winter),/36岁.*红色羽绒服.*左侧开裂.*大雪/)
  assert.match(terms(summer),/夏季.*26岁.*蓝呢扣衫/)
  assert.doesNotMatch(terms(summer),/红色羽绒服|左侧开裂|沙哑|大雪/)
  assert.match(terms(back),/36岁.*红色羽绒服.*左侧开裂/)
  assert.equal(summer.independent_start,true)
  assert.equal(summer.start_frame_ref,'')
  const frame=compileBoundaryFrame({...winter,start_state:'林夏右手提箱'},'start')
  assert.match(frame.prompt_zh,/红色羽绒服/)
  assert.doesNotMatch(frame.prompt_zh,/1998|蓝呢扣衫/)
  const assets={characters:doc.characters,props:doc.items,scenes:doc.scenes}
  const prep=buildPreproductionAssets({shots:doc.shots,assets,meta:{}})
  assert.match(prep.audio.dialogues[0].direction,/低沉沙哑/)
  assert.doesNotMatch(prep.audio.dialogues[1].direction,/低沉沙哑/)
  assert.ok(prep.images.some(x=>x.variant_id && x.prompt_zh.includes('红色羽绒服')))
})
test('防止未确认身份、时间点、跨年未知生日及旧版本绕过',async()=>{
  const b=fixture(),plan=requireBible(b)
  const body=stampScript(plan.frames.map(scene).join('\n'),plan)
  assert.throws(()=>assertScript(body.replace('冬季','春季'),plan),/季节/)
  assert.throws(()=>assertScript(body.replace('林夏提起','林夏，18岁，提起'),plan),/周岁/)
  const stale=fixture()
  stale.timeline[0].changes=[]
  assert.throws(()=>requireBible(stale),/跨季/)
  stale.timeline[0].season_reason='室内恒温，制服不变，天气晴朗'
  assert.deepEqual(prepareBible(stale).errors,[])
  assert.throws(()=>assertScript(body,null),/缺少/)
  const updated=structuredClone(b)
  updated.characters[0].nationality='加拿大'
  updated.characters[0].en.nationality='Canadian'
  assert.throws(()=>assertScript(body,requireBible(updated)),/版本/)
  assert.throws(()=>applyTimeline([{timeline_id:'T9'}],plan),/有效剧情时间点/)
  assert.throws(()=>applyTimeline([{timeline_id:'T1',visual_specs:[{kind:'characters',name:'甲'}]}],plan),/不应出现/)
  b.characters[0].birth_date='待确认'
  assert.match(prepareBible(b).errors.join(''),/出生日期/)
  await assert.rejects(prepareMaterials({request:{stage:'plan',input:{asset_bible:updated,bible_version:plan.version}}}),/重新生成/)
})
