import {test} from 'node:test'
import assert from 'node:assert/strict'
import {planProduction} from '../src/production/plan.mjs'
import {parseSource} from '../src/production/source.mjs'
import {parsePack} from '../src/production/audit.mjs'
import {physicalBeats} from '../src/storyboard/staging.mjs'
import {createAutomaticService} from '../src/production/automatic.mjs'

test('a room name after a verb does not create a second door action',()=>{
 const operations=value=>physicalBeats(value).map(a=>a.verb)
 assert.deepEqual(operations('他掀开门房里的锅盖，接着关门。'),['掀开','关门'])
 assert.deepEqual(operations('他离开门房，开门后走进屋。'),['开门','走进'])
 assert.deepEqual(operations('她打开门房的木门。'),['打开'])
})

test('verbatim narration preserves Unicode, dialogue marks and source lines without adding a cast',async()=>{
 const paragraph='𠀀客问：「王曰『何往』，何也？」舟子对曰：「随波所至。」'
 const text=paragraph.repeat(5)+'\n\n附录：仍须读出。'
 const options={inputKind:'narration',mode:'faithful',modality:'t2v'}
 const r=await planProduction({text,options},{adaptive:true})
 assert.equal(r.status,'draft')
 assert.ok(!r.approved)
 assert.ok(r.issues.some(i=>i.code==='narration_visual_review'))
 assert.equal(r.source.dialogues.at(-1).line,3)
 assert.equal(r.source.characters.length,0)
 assert.ok(r.source.dialogues.every(t=>t.mode==='voice_over'&&t.locked))
 const read=parsePack(r.markdown)
 assert.ok(read.length>2)
 assert.equal(read.map(c=>c.dialogue).join(''),text.replaceAll('\n',''))
 assert.equal(parseSource('阿蓝：“回家。”').dialogues[0].speaker,'阿蓝')
})

test('automatic production cannot silently relabel a generated script as a voiceover',async()=>{
 const service=createAutomaticService({dir:':memory:'})
 try{
  await assert.rejects(service.dispatch({action:'start',text:'读一段文字。',options:{inputKind:'narration'},selection:{provider:'fixture',model:'offline'}},{}),/仅供本地预排/u)
 }finally{await service.close()}
})
