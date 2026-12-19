import test from 'node:test'
import assert from 'node:assert/strict'
import {jointRead,visibleActor} from '../src/production/joint-reader.mjs'
test('partial views do not create new actors or collapse depicted and speaking identities',()=>{
 const s={characters:[{name:'修表师',aliases:['师傅']}]}
 for(const label of ['修表师（背影）','师傅的右手','师傅（前景左虚化）'])assert.equal(visibleActor(s,label)?.name,'修表师')
 for(const label of ['师傅（照片）','师傅（画外音）','师傅的徒弟'])assert.equal(visibleActor(s,label),null)
})
const text='镜头 1\n角色：阿星\n台词对白：阿星：“出发。”'
const source={oii:true,characters:[{id:'C001',name:'阿星'}],shots:[{line:1,oii:{castIds:['C001']}}],dialogues:[{line:3,text:'出发。',mode:'on_screen',speaker:'阿星'}]}
const ok={evidence:[1],cast:['阿星'],summary:'启程',shots:[{line:1,visible:['阿星']}],turns:source.dialogues}
test('independent first read never receives parser guesses, mismatch goes to the original lines, cached success is not rerun',async()=>{
 const calls=[],checkpoint={};const ctx={text,source,checkpoint,selection:{provider:'test',model:'example'},bridge:{async completeJson({prompt}){calls.push(JSON.parse(prompt));return calls.length===1?{...ok,turns:[]}:ok}}}
 const result=await jointRead(ctx);assert.equal(result.ok,true);assert.deepEqual(Object.keys(calls[0]),['lines']);assert.deepEqual(calls[1].targets,[3]);assert.equal(checkpoint.parts[0].conflicts[0].kind,'dialogue');await jointRead(ctx);assert.equal(calls.length,2)
})
test('wrong voice attribution or extra actor never passes by matching counts',async()=>{
 for(const reply of [{...ok,turns:[{...source.dialogues[0],mode:'voice_over'}]},{...ok,shots:[{line:1,visible:['路人']}]}]){
 const result=await jointRead({text,source,bridge:{completeJson:async()=>reply}});assert.equal(result.ok,false);assert.ok(result.issues.length)
 }
})
