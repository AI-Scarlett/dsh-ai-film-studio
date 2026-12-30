import {test} from 'node:test'
import assert from 'node:assert/strict'
import {physicalBeats} from '../src/storyboard/staging.mjs'
import {roomTone} from '../src/production/shot-master.mjs'
import {unquoteEmphasis} from '../src/production/prompt-translation.mjs'

test('视线追随手势与实际接物分别计时',()=>{
  const verbs=s=>physicalBeats(s).map(b=>b.verb)
  assert.deepEqual(verbs('甲视线接住乙手势所在方向，举起双手。'),['举起双手'])
  assert.deepEqual(verbs('目光接住对方手势，接住皮球。'),['接住'])
  assert.deepEqual(verbs('手接住皮球。'),['接住'])
})
test('环境底噪限定时段、声轨与静音范围',()=>{
  const sound='冬夜环境声克制，仅保留自然底噪，不新增具体音源或家人声音'
  const hear=(s,context=['冬夜的街口'],audio={})=>roomTone(s,audio,{audioMode:'native_sync'},context)
  assert.equal(hear(sound+'。'),sound)
  assert.equal(hear(sound,['白天的街口']),'')
  for(const line of ['“'+sound+'”','建议'+sound,'全片无声；'+sound,sound+'；取消底噪'])assert.equal(hear(line),'')
  const field='无对白；手势为无声动作，不添加掌声或其他动作音，保留自然现场环境声。'
  assert.match(hear(field),/^自然现场环境声/u)
  assert.match(hear(field,['他举起双手无声地挥动。']),/^自然现场环境声/u)
  assert.equal(hear(field,['全程无声']),'')
  assert.equal(hear('全片静音；'+field),'')
  assert.equal(hear(field,[],{sfxRoute:'post'}),'')
  assert.equal(hear(field,[],{sfx:'鼓掌声',sfxRoute:'native'}),'')
})
test('只去除锁定对白前重读提示的引号，其他引语仍交给对白检查',()=>{
  const c={dialogue:'请坐前排。',audio:{speechRoute:'native',mode:'on_screen',tone:'轻声，重点落在前排，收住'}}
  const tokens=['On-screen dialogue with synchronized lips by','3.8 characters per second','"请坐前排。"']
  const line='⟦0⟧ Lee, emphasis on “front row,” unhurried, ⟦1⟧: ⟦2⟧.'
  const run=(s,cue=c,locked=tokens)=>unquoteEmphasis(cue,s,locked)
  assert.equal(run(line),line.replace('“front row,”','front row,'))
  for(const s of [line+' “Hello”',line.replace('emphasis on','says'),line.replace('⟦0⟧',''),line.replace('⟦1⟧','')])assert.equal(run(s),s)
  assert.equal(run(line,{...c,audio:{...c.audio,tone:'重点落在后排'}}),line)
  assert.equal(run(line,c,tokens.slice(0,2)),line)
})

import {screenText,screenMap,layoutText,rowCountErrors} from '../src/production/scene-space.mjs'
test('按排次命名的单件家具即背景锚点时只描述一次，坐标仍可回查',()=>{
  const desk='最后一排旧课桌'
  const layout={points:{[desk]:[0,1],窗:[0,2]},furniture:[{name:'旧课桌',count:1,places:[desk],facing:'朝前'}],landmarks:[desk,'窗']}
  const lock={layout,view:{eye:[0,0],target:[0,1],hfov:50}}
  assert.match(layoutText(layout),/^本次定位登记1张最后一排旧课桌/u)
  assert.equal(screenMap(lock,lock.view).length,3)
  assert.match(screenText(lock),/背景窗/u)
  assert.doesNotMatch(screenText(lock),/背景最后一排旧课桌/u)
  assert.equal(rowCountErrors('Only 1 old desk in the entire room.',layout).length,1)
  assert.equal(rowCountErrors('Set layout tracks 1 old desk in the last row.',layout).length,0)
  const other={...layout,furniture:[{...layout.furniture[0],name:'椅子'}]}
  assert.match(screenText({...lock,layout:other}),/背景最后一排旧课桌/u)
  assert.match(layoutText(other),/^全场仅1把椅子/u)
})
test('站稳之后的表演反应回指，仅同一主体和已完成站姿不复算起身',()=>{
  const before='甲鞠躬。，甲平稳直起身，回到站立姿态。，'
  const run=s=>physicalBeats(before+s).map(b=>b.verb)
  for(const text of ['直起身后，甲目光停在孩子脸上。','甲直起身后呼吸短暂停住。'])assert.deepEqual(run(text),['鞠躬','起身'])
  for(const text of ['乙直起身后呼吸短暂停住。','甲再次直起身后，视线收住。','直起身，随后转身。'])assert.equal(run(text)[2],'起身')
})

import {masterBlocking} from '../src/production/shot-master.mjs'
test('画内发言人全程注视且明确不跟转，仅保留对方转头，不能忽略实际转头',()=>{
  const a={name:'小宁',character_id:'A',facing:'坐姿朝北，转向老师',gaze_target:'乙位',screen_side:'right'}
  const b={name:'老师',character_id:'B',world_mark:'乙位',facing:'起幅朝北，随后转向小宁',screen_side:'left'}
  const lock={axis_id:'轴',camera_anchor:'南',camera_facing:'北',match_in:'并坐',match_out:'并坐',positions:[a,b],reference_ids:['A','B']}
  const pose={character_id:'A',start_pose:'身体朝北，视线落在老师身上',end_pose:'保持朝向老师，视线稳定落在老师脸上'}
  const run=(extra='',end=pose.end_pose)=>masterBlocking({actors:[a,b],action:'小宁看着老师，老师随后转向小宁，小宁不跟着转头。',cut:{type:'match',in:'并坐'}},
    {speaker:'小宁',mode:'on_screen',spatial:{lock},performances:[{...pose,end_pose:end,micro_timeline:[{action:'目光不移，随老师转向而不跟着转头。'+extra}]}]})
  assert.doesNotMatch(run(),/转向老师/u)
  assert.match(run(),/转向小宁/u)
  assert.match(run('随后转头。'),/转向老师/u)
  assert.match(run('','起身看向老师。'),/转向老师/u)
})
