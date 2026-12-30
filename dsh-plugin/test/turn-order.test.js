import test from 'node:test'
import assert from 'node:assert/strict'
import * as text from '../src/story-utterances.mjs'
import {extractionRetry} from '../src/story-transitions.mjs'
import * as paragraphs from '../src/paragraph-break.mjs'
const check=(source,events)=>text.proseActionErrors(source,{body:events.join(''),events,character_bios:[{name:'甲'}]}).join()
const source='她曰：「明朝来。」语未毕遂去。'
test('未说完便走，首稿和摘录都要保持同一时点',()=>{
 for(const line of ['她的话尚未说完，便离去。','她话还没说完就离开。','语未毕，她遂去。']){
  const quote='她说：「明朝来。」'
  assert.match(check(source,[quote,line]),/同时/u)
  assert.doesNotMatch(check(source,[quote+line]),/同时/u)
  assert.doesNotMatch(check(source.replace('未毕','毕'),[quote,line]),/同时/u)
 }
})
test('只提示确有依据的原文，区分角色发言中的叙述',()=>{
 assert.match(text.turnOrderGuide(source),/同段.*同一事件/u)
 assert.equal(text.turnOrderGuide('他说：「语未毕遂去。三言亦不应。」'),'')
 assert.equal(text.turnOrderGuide('他走了。'),'')
})
const seed='云：「前话。」复见，言今昼将至。三言亦不应。乃言其故。'
test('三言在乃言之前，转述不能改为新直引或靠第三句凑数',()=>{
 const line='他说：「前话。」又说：「今昼将至。」三次说过，他都未回应。又说：「其故。」'
 assert.match(check(seed,[line]),/新增直引/u)
 assert.match(text.turnOrderGuide(seed),/乃言.*转述/u)
 assert.doesNotMatch(check(seed,['他说：「前话。」他将今昼抵达的消息说了三次，对方仍未回答。随后他说明理由。']),/三言|新增直引/u)
 assert.doesNotMatch(check('她说：「三言亦不应。」',[line]),/新增直引/u)
})
test('引文跨越分段候选时提示同步修订，不擅改引文',()=>{
 const events=['甲来了。','乙走了。','下雨了。','天黑了。','他回家。']
 const body=events.join('\n').replace('。\n','。')
 const draft={body,events,ending:'',character_bios:[{evidence:events[0]+events[1]}]}
 assert.match(paragraphs.breakWarning(draft),/character_bios\[0\].*evidence/u)
 assert.equal(paragraphs.breakWarning({...draft,character_bios:[{evidence:events[1]}]}),'')
 assert.equal(paragraphs.breakWarning({...draft,body:events.join('\n')}),'')
 assert.equal(paragraphs.withEventBreak(draft),body)
})
const a='那人倒穿着鞋离去。',b='他追上去说：「先生留步。」'
const issue={code:'STORY_LINK',transition:{key:'P1',from:0,to:1},evidence:{key:'P1',asset:'鞋',quote:b,previous:{index:0,quote:a},current:{index:1,quote:b,before:'此刻是否仍为倒穿状态及鞋的具体位置未另说明。',after:'原文未交代此刻鞋的穿着状态。'}}}
const story={body:a+b,events:[a,b]}
test('追赶时没有再次使用穿戴物，保留否决仅重新提取一次',()=>{
 assert.match(extractionRetry([issue],story,[]),/穿戴/u)
 assert.equal(extractionRetry([issue],story,[{extractionOnly:true}]),'')
 for(const patch of [{key:'P2'},{asset:'衣服'},{quote:'缺证'},{current:{...issue.evidence.current,before:'仍穿在脚上'}}])
  assert.equal(extractionRetry([{...issue,evidence:{...issue.evidence,...patch}}],story,[]),'')
})
test('发言中提到物件、发生交接或混合问题不得仅退提取',()=>{
 for(const t of ['他追上去说：「请还我鞋。」','他追上去把鞋交给他。','他追上去递给他一件衣服。']){
  const evidence={...issue.evidence,quote:t,current:{...issue.evidence.current,quote:t}}
  assert.equal(extractionRetry([{...issue,evidence}],{body:a+t,events:[a,t]},[]),'')
 }
 assert.equal(extractionRetry([issue,{code:'OTHER'}],story,[]),'')
})
test('邀请入宴只在两端均未确认饭食状态时退回提取，不掩盖摆放交接',()=>{
 const first='主人要办家宴，说道：「请入宴。」',next='客人吃完饭，走了。'
 const review=(line=first,before='饭食具体摆放、是否正在取用，原文未载。')=>{
  const evidence={key:'P1',asset:'饭食（菜品未载）',quote:next,previous:{index:0,quote:line,after:'饭食是否已摆出、具体变化原文未载。'},current:{index:1,quote:next,before}}
  return extractionRetry([{...issue,evidence}],{body:line+next,events:[line,next]},[])
 }
 assert.match(review(),/入宴/u)
 assert.equal(review(first+'主人将饭摆上桌。'),'')
 assert.equal(review(first,'饭食已摆好。'),'')
 assert.equal(review('主人说：「请入宴。」'),'')
})
import * as transitions from '../src/story-transitions.mjs'
test('保留已否决的物件关系，后续审稿仍需独立举证',()=>{
 const previous={index:0,quote:'他便连碗给犬吃。'},current={index:1,quote:'犬正在吃，便弃食。',before:'盛有剩食的碗给犬吃；具体位置未交代'}
 const evidence={previous,current,key:'P1',asset:'盛剩食的碗',reason:'不能证明两处所说的是同一只碗或同一份剩食。',quote:current.quote}
 const story={body:previous.quote+current.quote,events:[previous.quote,current.quote]}
 const focus=e=>extractionRetry([{...issue,evidence:e}],story,[])
 assert.match(focus(evidence),/分食/u)
 for(const bad of [{key:'P3'},{reason:'已经证实同一只碗'},{quote:'错引'},{asset:'床'}])
  assert.equal(focus({...evidence,...bad}),'')
 const history=new Map()
 transitions.rememberDisputes(history,[{...issue,evidence},{...issue,evidence:{...evidence,key:'P8'}}],story)
 assert.deepEqual([...history.values()],[{from:0,to:1,key:'P1',quote:evidence.quote,reason:evidence.reason}])
})
