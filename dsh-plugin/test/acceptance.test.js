import assert from 'node:assert/strict'
import test from 'node:test'
import {precheckDelivery as check} from '../src/production/delivery-precheck.mjs'
import {readSections} from '../src/production/unit-audit.mjs'
import {renderDelivery} from '../src/production/delivery-document.mjs'
import {precheckScript} from '../src/production/script-precheck.mjs'
import {full,prompt} from './fixtures/handoff.mjs'
import {pack} from './fixtures/delivery-pack.mjs'

const accept=value=>check(value,{accept:true})
const unit=(id='U1',start=0)=>({id,durationSec:10,program:[start,start+6],takes:[[2,8]],
  vendor:'happywan@replicate',modality:'t2v',origin:'S02',sourceVersion:'cut-2',
  prompt:'[0-10s] 门开。\n声音设计：\n2s–6s 甲：“慢点。”'})
const doc=(...units)=>({schema:'film-delivery/v1',units})
const clip=(text,meta='',duration=10)=>['### U1 ['+duration+'s]',meta,'\x60\x60\x60text',text,'\x60\x60\x60'].join('\n')
const acceptPack=full.replace(prompt,pack.replace('（6 秒）','（6 秒） [vendor=happywan@replicate] [modality=ref_video]')
  .replace('抬手。','抬手。 1s–5s 甲：“走吧。”'))

test('固定验收分列制作、上游、渠道。双语按实际覆盖，品牌不会自动匹配渠道',()=>{
  const ok=accept(acceptPack)
  assert.equal(ok.ready,true,JSON.stringify(ok))
  assert.ok(Object.values(ok.checks).every(v=>v.ready))
  assert.ok(accept(acceptPack.replaceAll('双语提示词','资产提示词').replaceAll('双语生图提示词','资产提示词')).ready)
  const partial=accept(acceptPack.replaceAll('双语提示词','资产提示词').replaceAll('双语生图提示词','资产提示词').replace('empty studio','-'))
  assert.ok(partial.failures.includes('全案缺少章节 双语提示'))
  assert.ok(accept(acceptPack.replace('happywan@replicate','happywan')).warnings.some(m=>m.includes('缺少可核验的渠道')))
  const unknown=accept(acceptPack.replace('happywan@replicate','seedance25@vercel-gateway'))
  assert.equal(unknown.promptLimits[0].status,'unverified')
  assert.equal(unknown.ok,true)
  assert.equal(unknown.ready,false)
  const table=accept(acceptPack.replace(' [vendor=happywan@replicate] [modality=ref_video]','')+
    '\n| 模型 | alibaba/happywan（Replicate） |\n| 模态 | ref_video 参考图 |')
  assert.ok(table.checks.channel.ready)
  assert.ok(accept(acceptPack.replace(' [vendor=happywan@replicate] [modality=ref_video]','\n- 厂商：happywan@replicate｜渠道：happywan@replicate｜模态：ref_video')).ready)
})

test('发声估时紧只提醒，任意语速下无法取全和素材越界分别阻断',()=>{
  const a=clip('[0-10s] 推门。\n声音设计：\n0s–4s 甲：“等我。”\n6s–10s 乙：“快点。”',
    '映射原镜：S02 ｜ 成片取用 00:00–00:02.2 ｜ 2.2 秒')
  const r=readSections(a)
  assert.equal(r.units[0].durationSec,10)
  assert.equal(r.units[0].editSec,2.2)
  assert.equal(r.timeline.units[0].estimatedSpanSec,2.9524)
  assert.equal(check(a).status,'review_required')
  const impossible=a.replace('02.2 ｜ 2.2','00.1 ｜ 0.1')
  assert.deepEqual(accept(impossible).timeline.impossible,['U1'])
  assert.ok(check(impossible).failures.some(s=>s.includes('连续取用')))
  assert.ok(check(a.replace('6s–10s','6s–11s')).failures.some(s=>s.includes('发声时窗越界')))
  assert.equal(check(a.replace('2.2 秒','2.5 秒')).ok,false)
  assert.equal(check(a.replace('00:02.2','00:62.2')).ok,false)
})

test('多段取用按顺序投影两句原声，裁掉实录、伪造时码、不完整入出点均阻断',()=>{
  const u={...unit(),takes:[[0,3],[7,10]],prompt:'[0-10s] 对望。\n声音设计：\n0s–4s 甲：“等我。”\n6s–10s 乙：“快点。”',
    speech:[{line:1,route:'sync',source:[1,2],program:[1,2]},{line:2,route:'sync',source:[8,9],program:[4,5]}]}
  assert.ok(check(doc(u)).ready)
  for(const takes of [[[0,3],[8,11]],[[0,3],[7,9]],[[1,1]],[[0,6]],[],[[null,6]]])
    assert.equal(check(doc({...u,takes})).ok,false)
  for(const patch of [{line:3},{source:[2.5,3.5],program:[2.5,3.5]},{program:[2,3]},{text:'换词'},{route:'skip'}]){
    const bad=structuredClone(u)
    Object.assign(bad.speech[0],patch)
    assert.equal(check(doc(bad)).ok,false)
  }
  const raw=renderDelivery(doc(u))
  assert.ok(check(raw.replace(/^- 素材内取用：.*$/mu,'- 素材内取用：0–3s、7–10s')).ok)
  assert.equal(check(raw.replace('素材内取用：','素材内取用：?')).ok,false)
})
test('有依据的画外跨切和后配保留音轨复核，越出全片或挪用画内台词不放行',()=>{
  const shot={...unit(),takes:[[0,6]],prompt:'[0-10s] 门开。\n声音设计：\n6s–10s 甲（画外）：“慢点。”'}
  const second={...unit('U2',6),prompt:'[0-10s] 门停。'}
  assert.equal(check(doc(shot,second)).ok,false)
  const voice={line:1,route:'bridge',source:[7,9],program:[5,7]}
  const run=(v,w=shot)=>check(doc({...w,speech:[v]},second))
  assert.equal(run(voice).status,'review_required')
  assert.equal(run({line:1,route:'post',program:[6,8]}).status,'review_required')
  assert.equal(run({...voice,program:[11,13]}).ok,false)
  assert.equal(run(voice,{...shot,prompt:shot.prompt.replace('（画外）','')}).ok,false)
})

test('结构化交付与 Markdown 共用出入点、遮罩、独立片尾与灯态',()=>{
  const data=doc({...unit(),modality:'ref_video',light:'夜',prompt:'绑定图 @SCENE_01_小屋\n[0-10s] @SCENE_01_小屋 开门。'})
  data.lights=[{scene:'SCENE_01_小屋',key:'夜',source:'窗外',temperature:'5200K',contrast:'中',quality:'柔',shadow:'墙面补光'}]
  data.post_masks=[{id:'PM1',kind:'跟踪',unit:'U1',local:[1,2],program:[1,2],region:[0,0,1,1],text:'春',action:'贴字'},
    {id:'PM2',kind:'片尾插入',unit:'全片',local:[0,3],program:[6,9],region:'全幅',text:'片名',action:'合成'}]
  const text=renderDelivery(data)
  assert.deepEqual(accept(data),accept(text))
  assert.equal(accept(text).timeline.programEndSec,9)
  assert.equal(accept(text).timeline.insertSec,3)
  assert.equal(accept(text).coverage.overlays,1)
  assert.ok(check(text).ok)
  const converted=text.replace('| 镜内 |','| 素材内 |').replace('00:01.000–00:02.000','00:03.000–00:04.000')
  assert.ok(check(converted).ok)
  assert.ok(!check(text.replace('| 镜内 |','| 素材内 |')).ok)
  assert.ok(!check(text.replace('（0，0，1，1）','（0，0，1，1.2）')).ok)
  assert.ok(!check(text.replace('00:09.000','00:09.010')).ok)
  assert.ok(accept(text.replace('灯态编号：夜','灯态编号：白天')).warnings.some(m=>m.includes('灯态编号')))
})

test('同轨逐实体检查数量、持有人、身份、位置和灯态，闪回另轨，推断只提醒',()=>{
  const opening={identity:'甲',holder:'乙',position:'桌上',light:'暗',count:5}
  const closing={...opening,count:4,holder:'丙'}
  const row={id:'盒',before:opening,after:closing,delta:-1,reason:'递给丙，取出一件'}
  const a={...unit(),states:[row]},b=unit('U2',6)
  const run=(before,track='main')=>check(doc(a,{...b,states:[{id:'盒',before,after:before,track}]}))
  assert.ok(run(closing).ok)
  for(const k in opening){
    const changed={...closing,[k]:k==='count'?8:'别处'}
    assert.ok(!run(changed).ok)
    assert.ok(run(changed,'flashback').ok)
  }
  assert.ok(!check(doc({...a,states:[{...row,delta:0}]})).ok)
  const prose='绑定图 @PROP_01_花\n[0-10s] @PROP_01_花 静止。'
  const r=check(clip(prose,'道具状态：共五只。')+'\n'+clip(prose,'道具状态：带走一只，摊余八只。').replace('U1','U2'))
  assert.ok(r.ok && r.warnings.some(w=>w.includes('带走与余量')))
})

test('画外简写、绑定角色和顺序重新对齐。换人、锁词变动仍拦截',()=>{
  const script='师傅：[OS] 停一下。 LOCKED\n弟弟：[对白] 行。 LOCKED\n'
  const text=script+clip('绑定图 @CHAR_01_师傅\n[0-10s] @CHAR_01_师傅（画外）：“停一下。” 弟弟：“行。”')
  assert.ok(check(text).ok)
  assert.ok(!check(text.replace('（画外）','')).ok)
  assert.ok(!check(text.replace('弟弟：“','师傅：“')).ok)
  assert.ok(!check(text.replace('“停一下。”','“走吧。”')).ok)
  const a='甲：“稍等。” 甲：“再见。” 甲：“过来。”'
  const reordered=check(a.replaceAll(' ','\n')+'\n'+clip('[0-10s] 甲：“再见。” 甲：“稍等。” 甲：“过来。”'))
  assert.equal(reordered.warnings.filter(w=>w.includes('发言顺序')).length,1)
  const extra=check(a.replaceAll(' ','\n')+'\n'+clip('[0-10s] 甲：“先来。” '+a))
  assert.equal(extra.warnings.filter(w=>w.includes('发言顺序')).length,1)
})
test('文学独立追问保留锁定证据，不会抹掉原作或据口味阻断',()=>{
  const r=precheckScript('小云：[对白] 就要这个吧！ LOCKED\n众人齐声：[对白] 正好一人一个！ LOCKED\n小云：[对白] 就要这个吧！ LOCKED',
    {character_bios:{小云:{profile:'性格怕生'}}})
  assert.ok(r.ok)
  assert.deepEqual(new Set(r.literaryQuestions.map(i=>i.kind)),new Set(['character_choice','chorus','quantity','repetition']))
  assert.ok(r.literaryQuestions.every(i=>i.locked && i.line && i.quote))
})
test('原生镜头核对生成长度、素材剪辑点和剪入局部发声窗',()=>{
  const text='### 镜头 1\n- 生成时长：9 秒\n- 剪辑取用：4 秒\n- 时间范围：00:00–00:04\n- 剪辑依据：{"takes":[[2,6]]}\n- 镜内发声窗口：1–3 秒\n\x60\x60\x60text\n风吹过。\n\x60\x60\x60'
  assert.ok(check(text).ready)
  for(const bad of [text.replace('[2,6]','[6,10]'),text.replace('00:04','00:03'),text.replace('1–3','1–6')])assert.equal(check(bad).ok,false)
})

test('成片绝对发声时码反推素材位置，不能套用零起点，也不能跨过不相邻的取用段',()=>{
  const u={...unit(),prompt:'[0-10s] 门开。\n声音设计：\n成片 00:01–00:04 甲：“慢点。”'}
  const r=accept(doc(u))
  assert.deepEqual(r.timeline.units[0].voices[0].window,[3,6])
  assert.equal(check(doc({...u,takes:[[0,2],[6,10]]})).ok,false)
})

test('场记约束引擎与离线入口使用同一条跨镜证据',async()=>{
  const {detectDeterministicFindings}=await import('../src/production-constraints.mjs')
  const a={...unit(),states:[{id:'盒',before:{count:5},after:{count:8},delta:-1}]}
  const text=renderDelivery(doc(a))
  const report=accept(text)
  const live=detectDeterministicFindings({stage:'continuity',text})
  const issue=live.find(i=>i.category==='state_balance')
  assert.equal(issue.severity,'blocker')
  assert.ok(report.failures.includes(issue.claim))
  assert.match(issue.evidence,/跨镜状态/u)
})
