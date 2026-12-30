import {sceneSpaceErrors,layoutText,countConflicts} from '../src/production/scene-space.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
const layout={points:{操作台中心:[0,0],蒸屉:[1,0],透明门帘:[0,1],玻璃窗:[1,1]},
 landmarks:['透明门帘','玻璃窗'],furniture:[{name:'操作台',count:1,places:['操作台中心'],facing:'沿东西摆放'}],
 slots:[{place:'蒸屉',item:'竹制蒸笼',structure:'敞口，无盖',forbidden:'不可添加盖子'}],
 openings:[{place:'透明门帘',kind:'固定隔断',operation:'固定透明门帘',passable:false},{place:'玻璃窗',kind:'窗',operation:'固定',passable:false}]}
const err=prompt=>sceneSpaceErrors({spatial_topology_locked:{layout},image_prompts:{prompt}},layout)
test('a separate window is not a conversion of a named partition into a window',()=>{
 assert.deepEqual(countConflicts('透明门帘为固定隔断，玻璃窗为窗。',layout),[])
 assert.match(countConflicts('透明门帘变成一扇窗。',layout).join(),/门窗性质/)
 assert.match(countConflicts('透明门帘是门。',layout).join(),/门窗性质/)
})
test('explicit unitless totals are checked, including wrong totals. A shelf index cannot prove quantity',()=>{
 const suffix='，沿东西摆放。蒸屉：竹制蒸笼，敞口，无盖，不可添加盖子。透明门帘为固定隔断（固定透明门帘，不可通行）；玻璃窗为窗（固定，不可通行）。'
 assert.ok(!layoutText(layout).includes('无不可'))
 assert.deepEqual(err('操作台总数1'+suffix),[])
 assert.match(err('操作台总数为2'+suffix).join(),/总数与场景/)
 assert.match(err('操作台1'+suffix).join(),/明确总数/)
 assert.match(err('操作台总数1.5'+suffix).join(),/明确总数/)
})

import {cameraConflicts} from '../src/production/scene-space.mjs'
test('voice-over does not move an on-screen character out of frame',()=>{
 const lock={layout:{points:{窗前:[-0.8,0]}},positions:[{character_id:'老秦',world_mark:'窗前'}],view:{eye:[0,-1],target:[0,0],hfov:100}}
 assert.deepEqual(cameraConflicts('老秦在画左，老秦画外音，画内人物不驱动对白口型。',lock),[])
 assert.match(cameraConflicts('老秦画外音，老秦站在画外。',lock).join(),/应为画左/)
 assert.match(cameraConflicts('画外的老秦。',lock).join(),/应为画左/)
 assert.match(cameraConflicts('老秦画外音，老秦在画右。',lock).join(),/应为画左/)
})
test('terminal punctuation from an operation cannot duplicate the opening delimiter',()=>{
 assert.equal(layoutText({openings:[{place:'玻璃窗',kind:'窗',operation:'固定关闭。',passable:false}]}).includes('固定关闭，不可通行'),true)
})
