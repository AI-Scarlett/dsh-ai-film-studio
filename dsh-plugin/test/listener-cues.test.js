import test from 'node:test'
import assert from 'node:assert/strict'
import {listenerCue,listenerBrief,earlyListenerError} from '../src/crew/listener-cues.mjs'
const cast=[{name:'学生',id:'A'},{name:'方老师',id:'B'}]
const shot={script_anchor:'学生说“慢慢来。”方老师笑了。',dialogue_ids:['D1'],dialogue:'慢慢来。',dialogue_character_id:'A',character_ids:['A','B'],staging:{speech:{startSec:0.25,endSec:2}}}
test('原文引号后的具名反应与原话分开定位，不推断教师性别或覆盖同步动作',()=>{
  assert.equal(listenerCue(shot,cast).id,'B')
  assert.match(listenerBrief([shot],cast),/方老师.*未明确性别/su)
  for(const tail of ['方老师同时点头。','方老师没等话说完就走了。','学生笑了。','路人走过。','方老师说“慢慢来。”']){
    assert.equal(listenerCue({...shot,script_anchor:'学生说“慢慢来。”'+tail},cast),undefined)
  }
  assert.equal(listenerBrief([shot],[]),'')
})
test('前置等待不等于听见起声后的反应，拦下整个反应段早于发声的情况',()=>{
  const check=(action,time='0—0.25秒',character_id='B')=>earlyListenerError(shot,{character_id,micro_timeline:[{time,action}]})
  const action='听到学生开口后抬头。'
  assert.match(check(action),/听者反应/)
  assert.equal(check('等待听到学生开口后再抬头。'),undefined)
  assert.equal(check(action,'0—2秒'),undefined)
  assert.equal(check(action,'0—0.2秒','A'),undefined)
})
