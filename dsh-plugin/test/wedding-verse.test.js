import test from 'node:test'
import assert from 'node:assert/strict'
import {storyUtterances,writtenVerseCues,writtenVerseErrors} from '../src/story-utterances.mjs'
const poem='绣阁初开春色新。'
const title='催妆诗曰：「'+poem+'」'
test('独立催妆诗引录不计入发言，不移走前一条对白',()=>{
 for(const heading of [title,'催妝詩云：「'+poem+'」']){
  const start='友人曰：「快来。」门前已摆好喜轿。'
  const cues=writtenVerseCues(start+heading)
  assert.deepEqual(cues,[{turn:2,text:poem}])
  assert.equal(writtenVerseErrors(cues,start+heading).length,1)
  const body=start+'催妆诗写道：〈'+poem+'〉'
  assert.deepEqual(writtenVerseErrors(cues,body),[])
  assert.equal(storyUtterances(body).turns.length,1)
 }
})
test('有明确吟诵、指令、复引、普通诗曰或人名时不作独立婚诗引录',()=>{
 for(const s of ['客诵'+title,'新郎唱道，'+title,'令客读之。'+title,title+'众人随声吟诵。',title+title,'贺诗曰：「'+poem+'」','诗曰：「'+poem+'」','某催妆诗曰：「'+poem+'」']){
  assert.deepEqual(writtenVerseCues(s),[])
 }
})
