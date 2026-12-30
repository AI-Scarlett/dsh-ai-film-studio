import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {appendCoverageReview,nativeCoverage,voiceEvidence} from '../src/production/coverage-appendix.mjs'
import {productionTables} from '../src/production/production-tables.mjs'
import {inspectAudit} from '../src/production/unattended-review.mjs'

const line='妈妈，到了。'
const voice='Off-screen voice of Daughter, no source audio; softly, 3.8 characters per second: "'+line+'"'
const scene='@STATION 夜里车站的灯还亮着。'
const hash=s=>createHash('sha256').update(s).digest('hex')
const turn={id:'D1',eventId:'E1',speaker:'女儿',characterId:'C',mode:'voice_over',text:line}
const clip={id:'CLIP_001',sourceKind:'crew',mode:turn.mode,speaker:turn.speaker,
  dialogueIds:['D1'],dialogue:line,audio:{speechRoute:'native'},bindings:[],copy_prompt:voice}
const table=bindings=>productionTables({clips:[{...clip,bindings}],source:{dialogues:[turn]},assets:[]}).join('\n')

test('画外人物及其变体已挂图时不再出具仅原声证明',()=>{
  assert.match(table([{id:'L'}]),/原声画外音依据/u)
  for(const b of [{id:'C'},{id:'C_alt',parentId:'C'}])assert.doesNotMatch(table([b]),/原声画外音依据/u)
})

test('画外音须同时引用明确声源及完整原句，区分表演指令和引号内原词',()=>{
  for(const q of [voice,'voice-over: 「'+line+'」','旁白：『'+line+'』',
    '女儿画外音，画内人物不驱动对白口型，每秒约3.8字：“'+line+'”']){
    assert.ok(voiceEvidence(scene+q,q,line),q)
  }
  const text='不能加旁白，no voice-over at all。',q='女儿画外音：“'+text+'”'
  assert.ok(voiceEvidence(q,q,text))
  for(const [body,cite] of [
    ['no voice-over at all: "'+line+'"'],['No voice-over: "'+line+'"','voice-over: "'+line+'"'],
    ['Sound: without any off-screen voice: "'+line+'"'],['Off-screen lamp: "'+line+'"'],
    ['无画外音：“'+line+'”'],['本镜不要画外音：“'+line+'”'],['旁白取消：“'+line+'”'],
    ['画外音：无；女儿说：“'+line+'”'],['Off-screen voice of Daughter. On-screen dialogue: "'+line+'"'],
    [voice,voice.split(':')[0]],[voice,voice.slice(0,-2)],[voice.replace(line,'啊，'+line)],
    ['References '+voice,voice],['subject_definitions: '+voice,voice],
    ['No voice-over at all. '+voice,voice],['不使用旁白。'+voice,voice]
  ])assert.equal(voiceEvidence(body,cite??body,line),false,body)
})

test('明确的声源署名须与台账一致，陌生英文姓名不能用猜译来否决',()=>{
  for(const [speaker,label,ok] of [
    ['母亲','母亲画外音',true],['母亲','父亲的画外音',false],
    ['母亲','Off-screen voice of Father',false],['父亲','voice-over by Mother',false],
    ['母亲','voice-over: Father',false],['母亲','画外音（轻声）',true],
    ['母亲','Off-screen voice of Mother',true],['母亲','Off-screen voice of Mei',true],
    ['值班员','值班员画外音',true],['值班员','船长画外音',false],
    ['值班员','画外音：船长',false],['值班员','Off-screen voice of Keeper',true],
    ['女儿','Off-screen voice of Daughter',true],['成年儿子','Off-screen voice of Adult son',true]
  ]){
    const prompt=label+'：“'+line+'”'
    assert.equal(voiceEvidence(prompt,prompt,line,speaker),ok,label)
  }
})

function review(prompt=voice,citation=prompt,route='native',parentId){
  const copy_prompt=scene+prompt
  const c={...clip,copy_prompt,audio:{speechRoute:route},events:['E1'],bindings:['L'],cited:{q:citation,s:scene},
    auditRows:[{id:'C',use:'voice_only',speaker:turn.speaker,dialogue:line},{id:'L',use:'direct'}]}
  const body=['### 角色','#### 女儿（主资产 · 未直接挂图） `C`',table([]),
    '### 事件台账 · 分配 1/1','- E1 原稿 → CLIP_001',''].join('\n')
  const packet={original:line,sourceHash:hash(line),markdownHash:hash(body),source:[{id:'E1',dialogueIds:['D1']}],
    dialogues:[turn],assets:[{id:'C',kind:'character'},{id:'L',kind:'scene',parentId}],clips:[c]}
  const raw={events:[{id:'E1',ids:['C','L'],evidence:'车站与女儿的声音'}],
    assets:c.auditRows.map(a=>({id:a.id,use:a.use,quoteId:a.id==='C'?'q':'s',shot:c.id,basis:'逐镜核对'})),
    shots:[{shot:c.id,dialogueIds:['D1'],direction:'亮灯',speech:'女儿画外音',quoteId:'s'}],
    coverage_qc:{passed:true,missing_entities:[]}}
  const audit=inspectAudit(packet,raw)
  // A forged pass on a saved appendix must still fail independent readback.
  const md=appendCoverageReview(body,{...audit,passed:true,missing:[]})
  const reg={nativeIds:new Map([['C','C'],['L','STATION']]),used:new Set(['STATION']),warn(){}}
  const traced=nativeCoverage(reg,md,[{...c,bindings:[{id:'L',parentId}]}])
  return {audit,reg,traced}
}

test('送审及独立附录回读都拒绝否定句、错句、后期配音和变体入画',()=>{
  const ok=review()
  assert.deepEqual(ok.audit.missing,[])
  assert.deepEqual(ok.traced,['C'])
  for(const args of [
    ['no voice-over at all. '+voice,voice],[voice,voice.split(':')[0]],['无画外音：“'+line+'”'],
    [voice.replace(line,'还没到。')+' 女儿画内发声：“'+line+'”'],[voice,voice,'post'],[voice,voice,'native','C'],
    [voice.replace('Daughter','Father')],['父亲画外音：“'+line+'”']
  ]){
    const {audit,reg,traced}=review(...args)
    assert.equal(audit.passed,false,JSON.stringify(args))
    assert.match(audit.missing.join('\n'),/画外音缺少本镜发言证据/u)
    assert.equal(reg.negative,true,JSON.stringify(args))
    assert.deepEqual(traced,[])
  }
})

test('缺少原始录音与画外音本身缺失分开判断，不忽略静音、禁止或换人',()=>{
  const note='source audio absent, stable voice undetermined; reversible proposal:'
  const request='Off-screen voice of Daughter, '+note+' soft, clear. 3.8 characters per second: "'+line+'"'
  const good=q=>voiceEvidence(q,q,line,'女儿')
  assert.ok(good(request))
  assert.ok(good(request.replace(note,'no original recording to verify the usual timbre; reversible voice proposal:')))
  for(const bad of ['voice absent','source audio absent','source audio absent, turn the voice off',
    note+' muted',note+' dialogue absent','no voice-over, '+note,note+' no speech']){
    assert.equal(good(request.replace(note,bad)),false,bad)
  }
  assert.equal(good(request.replace('Daughter','Father')),false)
  assert.equal(good(request.replace(line,'另一句。')),false)
})
