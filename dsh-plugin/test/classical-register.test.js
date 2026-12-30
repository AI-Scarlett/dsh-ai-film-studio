import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
const check=(source,body,bios=[])=>proseActionErrors(source,{body,events:[body],character_bios:bios})
test('职名后的人名须按完整汉字分开核查散官，不能截断扩展区姓名',()=>{
 for(const name of ['鱼全𬤇','郑某','欧阳子明']){
  const text='监军使'+name+'特进自京出发。'
  const issues=check(text,text,[{name:name+'特进'}])
  assert.equal(issues.length,1)
  assert.ok(issues[0].includes('character_bios[0].name') && issues[0].includes(name+'”'))
  assert.deepEqual(check(text,text,[{name}]),[])
 }
})
test('无前置官职、明示姓名或角色只称官衔时不擅自拆名',()=>{
 for(const s of ['王特进自京出发。','监军使王特进自京出发。','监军使郑明特进自京出发。其姓名为郑明特进。','「监军使郑明特进自京出发。」'])
  assert.deepEqual(check(s,s,[{name:'郑明特进'},{name:'特进'},{name:'王特进'}]),[])
})
test('区分传闻所述的发生频度与听者信念，保留引文和明确的相信',()=>{
 const s='虽闻泛言，往往而有。'
 for(const b of ['此事往往有人信以为真。','这传闻常有人深信不疑。'])
  assert.ok(check(s,b).some(e=>e.includes('往往而有')))
 for(const b of ['这事时有发生。','「往往有人信以为真。」','《信以为真》','他没有信以为真。'])
  assert.deepEqual(check(s,b),[])
 assert.deepEqual(check(s+'众人信之。','众人信以为真。'),[])
})
test('税驾不可凭空增加卸行装，显式卸装与直接引语保留',()=>{
 const s='至驿，方税驾。'
 assert.ok(check(s,'刚卸下行装。').some(e=>e.includes('税驾')))
 assert.deepEqual(check(s,'刚停车歇息。'),[])
 assert.deepEqual(check(s+'遂卸行装。','卸下行装。'),[])
 assert.deepEqual(check(s,'他说：「刚卸下行装。」'),[])
})
test('叙事中的编辑收束说明与小传写作指令单独核查，保留证据说明',()=>{
 const b='叙述者末了仍以疑问收住：何也？'
 const issues=check('何也？',b,[{behavior:'以文字褒赏，不把原文未载的内容补作发言。'}])
 assert.equal(issues.length,2)
 assert.match(issues[0],/^body /u)
 assert.match(issues[1],/^character_bios\[0\].behavior /u)
 assert.deepEqual(check('何也？','他问何故。',[{inner:'原文未写其内心。'}]),[])
 assert.deepEqual(check(b,b),[])
})
test('正文待改时不锁定旧稿末句字数，仅末句截短时仍给出明确范围',async()=>{
 const {writeReadableStory}=await import('../src/ai.mjs')
 for(const conflict of [false,true]){
  const draft={title:'别后',body:'山路迢迢，他离开家乡，独自往北方去。\n他到驿站时天已经黑了。\n院子里还有一盏灯。\n故人走出门来。\n'+(conflict?'叙述者末了仍以疑问收住':'他心里有个疑问')+'：何时回去？',ending:'何时回去？',character_bios:[],events:[]}
  let errors
  const bridge={stageReview:true,async completeJson(r){
   if(r.label.startsWith('故事首稿'))return draft
   errors=JSON.parse(r.prompt).errors
   throw Error('stop at review')
  }}
  await assert.rejects(writeReadableStory(bridge,{mode:'use',seed:'北行抵驿，见故人，问何时归。',inputKind:'prose',duration:'30秒'},{provider:'test',model:'fixture'},{production:true}),/stop at review/u)
  const issue=errors.find(e=>e.startsWith('ending '))
  assert.ok(issue)
  assert.equal(issue.includes('只改 ending'),!conflict)
  if(conflict)assert.match(issue,/修订后/u)
 }
})
