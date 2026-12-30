import test from 'node:test'
import assert from 'node:assert/strict'
import {writerIssues} from '../src/crew/writer-contract.mjs'
const event=(id,text)=>({id,text,scriptScene:1,dialogueIds:[]})
const messenger=event('E1','前后发使案问，无获贼者。')
const officials=event('E2','太宗召诸御史目之。')
const rows=(content,visible_ids=[])=>({scene_name:'殿前',characters:visible_ids,visible_ids,voice_only_ids:[],action_and_dialogue:[{type:'action',content}]})
function check(row,characters=[],e=messenger){
 const source={events:[e],characters,dialogues:[]}
 const data={scene_blocks:[{scene_block_id:'SB2',event_ids:[e.id],...row}]}
 return writerIssues({writer_source:source},data)
}
test('编剧与独审补写现场动作后都须核对执行者是否登记',()=>{
 const msg=check(rows('以不突出身份的使者往来、案问动作呈现前后发使案问无果。'))
 assert.match(msg.join(' '),/SB2.*使者.*visible_ids/u)
 const cast=[{id:'C1',name:'太宗'},{id:'C2',name:'李义琛'}]
 assert.match(check(rows('太宗召诸御史，诸御史受召而来。',['C1','C2']),cast,officials).join(' '),/SB2.*诸御史/u)
})
test('已有群体别名、画外叙述与未入画的召令不引入新人物',()=>{
 assert.deepEqual(check(rows('诸御史受召而来。',['C3']),[{id:'C3',name:'御史们',aliases:['诸御史']}],officials),[])
 for(const text of ['太宗召诸御史。','不呈现诸御史受召而来。','字幕交代诸御史受召而来。','画外音：“诸御史受召而来。”','若诸御史受召而来，将如何？','画中诸御史受召而来。'])
  assert.deepEqual(check(rows(text),[],officials),[],text)
 assert.deepEqual(check(rows('使者往来。',['C1']),[{id:'C1',name:'使者'}]),[])
 assert.deepEqual(check(rows('使者往来。'),[],event('E1','别处的风景。')),[])
})
test('仅登记在画外的执行者无法承担本场可见动作',()=>{
 const row={...rows('使者走入。'),voice_only_ids:['C1']}
 assert.match(check(row,[{id:'C1',name:'使者'}]).join(' '),/使者.*C1/u)
})
