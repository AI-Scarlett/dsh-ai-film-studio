import test from 'node:test'
import assert from 'node:assert/strict'
import * as utterances from '../src/story-utterances.mjs'
const source='某生病重，三日乃苏云。见一老翁。'
const errors=(body,seed=source)=>utterances.proseActionErrors(seed,{body},body)
test('苏醒者所述见闻须保留来源，不把见闻擅自移至醒后',()=>{
 assert.match(errors('某生三日乃苏。见一老翁。').join(),/body.*转述/u)
 assert.match(errors('某生三日乃苏。醒来后，他见了老翁。').join(),/醒后/u)
 assert.match(errors('某生三日后醒来，说自己醒来后看见老翁。').join(),/醒后/u)
 assert.match(errors('他清醒后便听到了铃声。','其人遂醒，言闻铃声。').join(),/转述/u)
})
test('间接引述、原句、转述时点及明确时间均不过度拦截',()=>{
 for(const body of [source,'他苏醒后说，曾见一老翁。','三日后，他醒来，称自己见过一位老翁。','据说他三日乃苏。见一老翁。','他三日后苏醒，自述见到一位老翁。'])
   assert.deepEqual(errors(body),[],body)
 for(const seed of ['三日而苏。见一老翁。','他道：「三日乃苏云。见一老翁。」','响遏行云。见高山。','醒后见一老翁。','他苏醒，云散月明。','他醒来，说醒后见过老翁。'])
   assert.deepEqual(errors('他苏醒后见到老翁。',seed),[],seed)
})
test('只有转述线索才向忠实散文作者和复核员提示归属',()=>{
 assert.match(utterances.reportedSpeechGuide(source),/转述.*醒后/u)
 assert.match(utterances.reportedSpeechGuide('或云，此物可食。'),/转述/u)
 for(const seed of ['人们争相传阅。','行云。见堂前一人。','他说：「或云此物可食。」'])
   assert.equal(utterances.reportedSpeechGuide(seed),'')
})
test('后续他人的说话不能替首次见闻提供转述依据',()=>{
 for(const body of ['某生三日乃苏。他见一老翁。老翁说：「请坐。」他又见桌上有笔。','他三日后醒来，看见老翁。后来听说另有一人。'])
   assert.match(errors(body).join(),/缺少.*转述/u)
 for(const body of ['他醒来，说见到老翁。','据说他三日乃苏。见一老翁。','他三日乃苏云。见一老翁。','他醒来后告诉众人，曾见一老翁。'])
   assert.deepEqual(errors(body),[])
})
const instruction='长者道：「人有病者，汝以此针刺之即愈。」试将疗病，刺之立差。'
test('明示向病人施治时，不把受治者写为操作者',()=>{
 assert.match(errors('他试着为人治病，病人一刺便好。',instruction).join(),/受治者/u)
 assert.match(errors('患者拿针刺了一下就好了。',instruction).join(),/受治者/u)
 for(const text of ['他用针一刺，病人就好。','病人被刺后好了。','他给患者施针。','病人说：「我一刺就好了。」'])
   assert.deepEqual(errors(text,instruction),[])
 assert.deepEqual(errors('病人一刺便好。','长者让病人自己施针。'),[])
})
test('医嘱与叙述都使用动词加之时，不能增补受治者为主语',()=>{
 assert.match(errors('他试着施治，病人刺之立差。',instruction).join(),/受治者/u)
 for(const text of ['他试着施治，刺之立差。','他为病人刺之立差。','他替患者刺之即愈。','请医者先给病人刺之即愈。'])
   assert.deepEqual(errors(text,instruction),[])
})
test('单独保留台词、题字、段内空格或少量引语提示时不要求改写原话',()=>{
 for(const s of ['「一二三四五六七八九十十一十二。」','门上写着〈一二三四五六七八九十十一十二〉','他说：「一年四季，今天我终于又见到你了。」'])
   assert.equal(utterances.sameNarration(s,'\n'+s),false)
 assert.equal(utterances.sameNarration('甲 乙丙丁戊己庚辛壬癸子丑','甲乙丙丁戊己庚辛壬癸子丑'),false)
})
