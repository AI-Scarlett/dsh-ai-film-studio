import test from 'node:test'
import assert from 'node:assert/strict'
import * as cast from '../src/crew/visible-role-action.mjs'
import * as boundaries from '../src/review-boundaries.mjs'

const quote='楼上的人来来往往，有的倚着，有的站着。'
function example(){
 return {story:'眼前现出海市蜃楼。'+quote,events:[{event_id:'V3',source_quote:quote,required_characters:[],required_props:[],speech:[],required_actions:['有人来往']}],
  links:[{event_id:'V3',source_ids:['E004']}]}
}
test('原文景象内的无名人影提示只供核实，保留动作，不改变出镜校验',()=>{
 const source=[{id:'E004',text:'楼上人影来往，有人倚着。',dialogueIds:[]}]
 const h=example()
 const hint=cast.imageFigureGuide(h,source)
 assert.match(hint,/E004.*景象.*动作.*编号/u)
 assert.doesNotMatch(hint,/楼上/u)
 for(const mutate of [q=>q.story=quote,q=>q.links.push(q.links[0]),q=>q.events[0].required_props=['P1'],
  q=>q.events[0].required_characters=['C1'],q=>q.events[0].speech=['走。'],q=>delete q.events[0].required_characters,
  q=>q.events[0].source_quote='楼上有人来往，随后把钱交给店员。']){
  const q=example();mutate(q);assert.equal(cast.imageFigureGuide(q,source),'',String(mutate))
 }
 for(const change of [{text:'楼上人影向客人招手。'},{refs:['C1']},{dialogueIds:['D1']},{id:'E005'}])
  assert.equal(cast.imageFigureGuide(h,[{...source[0],...change}]),'')
 assert.equal(cast.visibleRoleIssues({events:[{id:'E004',text:'行人走入'}]}, {event_ids:['E004'],action_and_dialogue:[{type:'action',content:'行人走入。'}]}).length,1)
})
test('同一篇不同人物先后得知，按主体分别成对登记，禁止顺带补道具',()=>{
 const hint=boundaries.knowledgeGuide('他察觉伤情。她后来知道事情缘故。')
 assert.match(hint,/同一主体.*不同人物.*动作前后.*道具/u)
 for(const x of [undefined,'他醒了。','她得知实情。'])assert.equal(boundaries.knowledgeGuide(x),'')
})
