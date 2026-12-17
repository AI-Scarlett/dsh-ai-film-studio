import test from 'node:test'
import assert from 'node:assert/strict'
import {inspectLocks,bindBreakdown,shotTerms} from '../src/visual-lock.mjs'
import {writeScreenplay,decomposeScreenplay} from '../src/ai.mjs'
import {validateRewrittenPrompt} from '../src/storyboard/prompt-integrity.mjs'
const lines=['【人物锁】小乔｜25岁｜162cm｜挺背瘦削｜方脸细眉｜黑色短发｜蓝衣｜Qiao 25, 162cm, thin upright, square face thin brows, short black hair, blue coat','【场景锁】站台｜20×4m｜东西向｜石凳｜Platform 20×4m, east-west, stone bench','【道具锁】旧箱｜60×40×20cm｜棕色｜牛皮｜方形｜Brown leather rectangular case 60×40×20cm']
test('拒绝空值、模糊尺寸、单位缺失和重复实体',()=>{
  for(const [from,to] of [['162cm','162'],['黑色短发','待确认'],['20×4m','宽广'],['60×40×20cm','0×5cm'],['棕色','']]) {
    assert.ok(inspectLocks(lines.map(s=>s.replace(from,to))).errors.length,from)
  }
  assert.ok(inspectLocks([...lines,lines[0]]).errors.length)
  assert.deepEqual(inspectLocks([...lines.slice(0,2),'【道具锁】无']).errors,[])
})
test('改写上游身高后即使中英一致也不能拆解',async()=>{
  const body=lines.join('\n').replaceAll('162cm','180cm')+'\n第一场\n【状态锁】时间：早上；地点：站台；天气：晴；服装：小乔=蓝衣；手持物：小乔=旧箱\n小乔提箱。'
  const bridge={current:()=>({provider:'test',model:'writer'}),complete:async()=>body}
  const draft=await writeScreenplay(bridge,{story:{body:'小乔提箱。',visual_locks:lines}})
  assert.equal(draft.delivery_blocked,true)
  assert.match(draft.visual_errors.join(''),/改动.*小乔/)
  await assert.rejects(decomposeScreenplay(bridge,{external_draft:true,body,visual_locks:lines}),{code:'VISUAL_LOCK_INVALID'})
})
test('按镜头绑定；空镜不带人物道具，润色丢失设定报警，未知ID拒绝',()=>{
  const doc={characters:[{id:'c',name:'小乔'}],items:[{id:'p',name:'旧箱'}],scenes:[{id:'s',name:'站台'}],shots:[{scene_id:'s',character_ids:['c'],prop_ids:['p']},{scene_id:'s',action:'空镜'}]}
  const {rows}=inspectLocks(lines)
  assert.deepEqual(bindBreakdown(doc,rows),[])
  assert.equal(shotTerms(doc.shots[0]).length,3)
  assert.deepEqual(shotTerms(doc.shots[1],true),[rows[1].en])
  const check=validateRewrittenPrompt({text:'站台空镜',shot:doc.shots[1],modality:'t2v'})
  assert.match(check.errors.join(''),/改写丢失视觉设定/)
  doc.shots[0].prop_ids=['bad']
  assert.match(bindBreakdown(doc,rows).join(''),/bad/)
})
