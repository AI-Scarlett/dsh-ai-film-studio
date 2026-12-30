import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as words from '../src/story-utterances.mjs'

const event={source_quote:'门上题有故园二字。',description:'文中“故园”为门上题字。'}
test('已审无发言事件给编剧的提示区分引文与题字，不泄露内容',()=>{
 const guide=words.silentCitationGuide([], [event])
 assert.match(guide,/事件下标 0.*引文.*可见动作.*题字.*不得新增/u)
 assert.doesNotMatch(guide,/故园/u)
 for(const turns of [undefined,[{speaker:'陌生人',text:'你好'}]])assert.equal(words.silentCitationGuide(turns,[event]),'')
 assert.equal(words.silentCitationGuide([],[{...event,description:'此人说“另一句话”。'}]),'')
})
test('无发言时精确定位引号，禁止将引文改为对白、字幕或新旁白',()=>{
 const link={event_id:'V7',from:11}
 const matched=[{line:11,text:'抬头。',dialogueIds:[]},{line:12,text:'原意“故园”不明。',dialogueIds:[]}]
 assert.match(words.actionQuoteError([],link,matched),/V7.*lines\[1\].*无发言.*不添加.*旁白/u)
 assert.doesNotMatch(words.actionQuoteError([],link,matched),/独立标记说话人|故园/u)
 assert.match(words.actionQuoteError([{speaker:'来人',text:'出发'}],link,matched),/已审发言/u)
 assert.match(words.actionQuoteError(undefined,link,matched),/独立标记说话人/u)
 assert.equal(words.actionQuoteError([],link,[{line:11,text:'门上题有〈故园〉。',dialogueIds:[]}]),undefined)
 assert.equal(words.actionQuoteError([],link,[{...matched[1],dialogueIds:['D01']}]),undefined)
})
