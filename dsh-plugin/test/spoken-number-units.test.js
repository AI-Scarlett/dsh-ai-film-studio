import test from 'node:test'
import assert from 'node:assert/strict'
import {speechTokens,voice,oiiSpeechSeconds} from '../src/production/speech-clock.mjs'

test('中文读数按语音单位估时，保留年份、普通数词和小数末尾的零',()=>{
  for(const [source,reading] of [
    ['2026年','二零二六年'],['２０２６年','二零二六年'],['2026元','二千零二十六元'],
    ['12年','十二年'],['１０年','十年'],['3.14','三点一四'],['0.010','零点零一零'],
    ['30%','百分之三十'],['１２．５０％','百分之十二点五零'],['编号0012','编号零零一二'],
  ]){
    for(const speaker of ['阿明','小女孩']){
      assert.equal(oiiSpeechSeconds({speaker,text:source}),oiiSpeechSeconds({speaker,text:reading}),source)
    }
  }
})

test('读数词组不拆开，分片后仍能逐字符还原全角原文和引号',()=>{
  const text='2026年，降了１２．５０％！”\n余3.14。'
  const tokens=speechTokens(text)
  assert.deepEqual(tokens,['2026年，','降','了','１２．５０％！”\n','余','3.14。'])
  assert.equal(tokens.join(''),text)
})

test('非数字分词仍将标点和空白附着在前词，保留语速与停顿',()=>{
  assert.deepEqual(speechTokens(''),[])
  assert.deepEqual(speechTokens('走…… Don’t stop! 好。'),['走…… ','Don’t ','stop! ','好。'])
  const clock=voice({},true)
  assert.equal(clock.rate,3.8)
  assert.equal(clock.measure('走……好。'),Math.ceil((2/3.8+0.2)*1000)/1000)
  assert.equal(voice({direction:'哽咽'},true).rate,3)
})
