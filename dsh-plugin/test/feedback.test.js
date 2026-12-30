import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
import {refreshBiographyFeedback} from '../src/source-obligations.mjs'
const raw='监军使郑甲特进自京至。其嫂方税驾。'
const check=(extra={},src=raw)=>proseActionErrors(src,{body:'其嫂刚停歇。',events:['其嫂刚停歇。'],character_bios:[{name:'郑甲'},{name:'嫂',...extra}]})
test('正文修正后仍查小传残留，称谓按身份与关系分开',()=>{
 const errors=check({portrait:'卸下行装后。',background:'郑甲特进的嫂。',relationships:'郑甲特进的嫂。'})
 assert.deepEqual(errors.map(s=>s.split(' ')[0]),['character_bios[1].portrait','character_bios[1].relationships','character_bios[1].background'])
 assert.deepEqual(check({portrait:'未说明是否卸下行装。',background:'郑甲的嫂。',relationships:'「郑甲特进的嫂。」'}),[])
 assert.deepEqual(check({portrait:'卸下行装。'},raw+'乃卸下行装。'),[])
})
test('旧引文不在两版中则标明无法核验，已修正文案与其他意见分开',()=>{
 const bio=value=>({character_bios:[{name:'甲乙',behavior:value}]})
 const edit=[{path:['character_bios',0,'behavior'],value:'送信至驿站。'}]
 for(const [quote,hint] of [['骑马送信','均不匹配'],['把信送达','已被替换']]){
  const note='甲乙小传 behavior 写成“'+quote+'”。另需核对收件人。'
  const fix=refreshBiographyFeedback([note],bio('把信送达。'),bio('送信至驿站。'),edit)[0]
  assert.ok(fix.includes(hint)&&!fix.includes(quote)&&fix.includes('另需核对收件人'))
  assert.deepEqual(refreshBiographyFeedback([note],bio('把信送达。'),bio('骑马送信。'),edit),[note])
 }
})
