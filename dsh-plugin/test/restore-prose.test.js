import test from 'node:test'
import assert from 'node:assert/strict'
import {scriptCastGuard} from '../src/production/script-cast.mjs'
const input={original:'将逃，以此马奔而鞴之，马见鞍，辄蹄啮不得近，乃止。',story:'他要骑马逃走。',world:{characters:[]},events:[{event_id:'V1',source_quote:'他要骑马逃走。'}]}
const row={text:'他骑着这匹马奔出。',line:7,dialogueIds:[]}
test('恢复分场核实受阻行动，旧行、意图和对白不受更改',()=>{
 const g=scriptCastGuard(input)
 const snapshot=structuredClone(row)
 assert.match(g.checkRestored('V1',row),/V1 第7行.*受阻/u)
 assert.deepEqual(row,snapshot)
 assert.equal(g.checkRestored('V1',{...row,text:'他打算骑马奔出。'}),undefined)
 assert.equal(g.checkRestored('V1',{...row,dialogueIds:['D1']}),undefined)
 assert.equal(g.checkRestored('V1',{...row,text:'路人走来。'}),undefined)
 assert.equal(scriptCastGuard({...input,original:'他骑马奔出。'}).checkRestored('V1',row),undefined)
})
