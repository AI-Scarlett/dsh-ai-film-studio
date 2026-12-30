import test from 'node:test'
import assert from 'node:assert/strict'
import {directorCastPlan,projectedInputs} from '../src/crew/runner.mjs'
import {ROLES} from '../src/crew/roles.mjs'
const rows=Array.from({length:11},(_,i)=>({shot_id:'V'+i,scene_id:'A',beat_id:'B',duration_sec:3,character_ids:i===9?['C003']:['C001','C002'],action:'转头'}))
test('同场首次规划只列后续可见人物编号，排除画外声源、其他场景和旧布局',()=>{
 const data=structuredClone(rows)
 Object.assign(data[7],{dialogue_mode:'voice_over',dialogue_character_id:'C004',action:'不得提前泄漏的后续动作'})
 data[8]={...data[8],scene_id:'B',character_ids:['C005']}
 const brief=directorCastPlan(data[0],data)
 assert.match(brief,/C003.*预留.*不得.*positions/u)
 assert.doesNotMatch(brief,/C004|C005|C001|C002|泄漏|V9/u)
 assert.equal(directorCastPlan(data[1],data),'')
 assert.equal(directorCastPlan(data[0],data.slice(0,8)),'')
 data[0].spatial_lock={layout:{points:{点:[0,0]}}}
 assert.equal(directorCastPlan(data[0],data),'')
})
test('同场后续换人变更首镜输入指纹，后续动作文本不改变首镜',()=>{
 const shots=structuredClone(rows)
 const scoped={project_id:'p',shots,auto_draft:true,shot_order:shots.map(s=>s.shot_id)}
 const role=ROLES.find(r=>r.id==='04')
 const get=()=>projectedInputs(scoped,{},role,'system',{provider:'fake',model:'test'},'').hashes.V0
 const original=get()
 shots[9].action='转身'
 assert.equal(get(),original)
 shots[9].character_ids=['C006']
 assert.notEqual(get(),original)
})
