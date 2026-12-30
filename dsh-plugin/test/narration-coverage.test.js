import test from 'node:test'
import assert from 'node:assert/strict'
import * as story from '../src/story-utterances.mjs'
const check=(source,body,events=[body])=>story.proseActionErrors(source,{body,events,character_bios:[{name:'甲'}]}).join()
test('小名释义留在正文，只有释义的摘录不能独立成场',()=>{
 const seed='鼎，衡小名也。'
 const line='鼎是匡衡的小名。'
 assert.match(check(seed,line),/events\[0\].*小名/u)
 for(const x of ['他叫出匡衡的小名。','他说：「鼎是匡衡的小名。」','鼎是匡衡的小名。他转身离开。'])
  assert.doesNotMatch(check(seed,x),/小名/u)
 assert.doesNotMatch(check(seed,'众人笑了。'+line,['众人笑了。']),/小名/u)
})
test('言语次数和不应答都要有依据，允许等义转述',()=>{
 const seed='又见之，言府君今日中当死。三言亦不应。'
 const line='那人说：「府君今日中当死。」太守仍没有回应。'
 assert.match(check(seed,line),/三言.*次数/u)
 for(const x of ['那人连说了三遍，太守仍没回答。','那人说了3次，太守还是不应。','一连三次说，太守没有回应。','那人三言，太守仍不应。'])
  assert.doesNotMatch(check(seed,x),/三言/u)
 assert.doesNotMatch(check('他说：「三言亦不应。」',line),/三言/u)
 assert.doesNotMatch(check('三言两语。',line),/三言/u)
})
test('误入与自称不能推定利用身份，保留明示意图、否定及本人原话',()=>{
 const seed='误造甲宅，自云同房姪。'
 const body='他误入甲宅，借同房姪的身份入宴。'
 assert.match(check(seed,body),/借.*身份/u)
 for(const x of ['他自称同房姪，主人请他入席。','他没有借同房姪的身份入宴。','他说：「借同房姪的身份入宴。」'])
  assert.doesNotMatch(check(seed,x),/借.*身份/u)
 assert.doesNotMatch(check(seed+'欲冒名赴宴。',body),/借.*身份/u)
})
import * as links from '../src/story-transitions.mjs'
test('离场后辨明身份不能补出眼前之人',()=>{
 const source='某馔毕，徐出。及细察之，乃何氏之子也。'
 const body='某吃完饭，慢慢离开。待主人细察，才认出眼前人乃何氏之子。'
 assert.match(check(source,body),/离场/u)
 assert.doesNotMatch(check(source,body.replace('眼前人','他')),/离场/u)
 assert.doesNotMatch(check(source.replace('徐出。','徐出。复入。'),body),/离场/u)
})
test('话未完即离开时先核对事件分界，保留原话与同时动作',()=>{
 const seed='曰：「明朝来。」语未毕遂去。'
 const events=['她说：「明朝来。」','话还没说完，她便离去。']
 assert.match(check(seed,events.join(''),events),/events\[1\].*同时/u)
 assert.doesNotMatch(check(seed,events.join('')),/同时/u)
 assert.doesNotMatch(check(seed.replace('未毕','毕'),events.join(''),events),/同时/u)
})
test('习惯性分食和本次进食无法确定同一份时保留状态否决，不要求改写原作',()=>{
 const a='凡住宿设宴之处，悉带着犬；所食有余，便连碗给犬吃。',b='犬正吃着，便丢下食物。'
 const issue={transition:{key:'P2',from:0,to:2},evidence:{asset:'余食',key:'P2',previous:{index:0,quote:a},current:{index:2,quote:b,before:'是否与前述余食为同一份，原文未交代'},quote:b}}
 const story={body:a+'有人来。'+b,events:[a,'有人来。',b]}
 assert.ok(links.unresolvedServing(issue,story))
 for(const x of [{asset:''},{key:'P1'},{quote:'缺证'},{current:{...issue.evidence.current,before:'仍为同一份'}}])
  assert.ok(!links.unresolvedServing({...issue,evidence:{...issue.evidence,...x}},story))
 assert.ok(!links.unresolvedServing(issue,{...story,events:[b,'有人来。',a]}))
})
test('布置后误认，原文未再使用的参照物要退回提取，混合错误或已退回则不能再派',()=>{
 const a='他把巾放在枕边，用被子盖住衣服，摆出像有人睡着的样子；自己藏在别处观察。',b='犬进了房门，以为他已经睡了。'
 const issue={code:'STORY_LINK',transition:{key:'P1',from:0,to:1},evidence:{asset:'枕',key:'P1',previous:{index:0,quote:a},current:{index:1,quote:b,before:'原文未载枕的位置或状态。'},quote:b}}
 const story={body:a+b,events:[a,b]}
 assert.match(links.extractionRetry([issue],story,[]),/参照物/u)
 for(const bad of [{code:'OTHER'},{evidence:null},{evidence:{...issue.evidence,asset:'被子'}}])
  assert.equal(links.extractionRetry([issue,{...issue,...bad}],story,[]),'')
 assert.equal(links.extractionRetry([issue],story,[{extractionOnly:true}]),'')
})
