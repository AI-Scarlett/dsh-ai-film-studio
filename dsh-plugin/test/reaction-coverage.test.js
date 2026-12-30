import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
const see='他见帖子，写着〈请缓办。〉'
const act='县令大怒，反而催得更紧。'
const end='次日，他更加愤怒，下令当日办结。'
const raw='见帖子，公大怒，更促之。次日，公益怒，令当日毕。'
const check=(events,source=raw,body=see+act+end)=>proseActionErrors(source,{body,events,character_bios:[]})
test('反应后的督促须进入事件，不能由次日的愤怒和限期代替',()=>{
 for(const events of [[see,end],[see,'县令大怒',end]]){
  const issues=check(events)
  assert.ok(issues.some(e=>e.startsWith('events ')&&e.includes('催得更紧')))
 }
 for(const events of [[see+act,end],[see,act,end],[see,'县令大怒','反而催得更紧。',end]])assert.deepEqual(check(events),[])
})
test('保留原话，否定、题字或缺少原文依据不追加督促',()=>{
 for(const source of ['公大怒，未再催办。','纸上写着〈公大怒，更促之。〉','公见帖子，不置一词。'])
  assert.deepEqual(check([see,end],source),[])
 for(const phrase of ['并未加紧催办','并没有催得更紧','题字为〈催得更紧〉'])
  assert.deepEqual(check([see,end],raw,see+'县令大怒，'+phrase+'。'+end),[])
})
test('无关人物、异名、不同措辞与现代催办',()=>{
 const events=['使者回来。','他走了。']
 const issues=check(events,'使归，主簿震怒，加紧催办。乃去。','使者回来。主簿震怒，随即加紧催办。他走了。')
 assert.ok(issues.some(e=>e.includes('加紧催办')))
})
