import test from 'node:test'
import assert from 'node:assert/strict'
import {runMatrix} from '../../scripts/vendor-prompt-benchmark.mjs'
import {readStyle,restoreStyle} from '../src/storyboard/style-lock.mjs'
import {validateRewrittenPrompt} from '../src/storyboard/prompt-integrity.mjs'
import {compileShotPrompt} from '../src/storyboard/video-prompt-compiler.mjs'

test('all vendor/mode pairs: style restoration is idempotent; conflicting style and missing audio cannot pass',()=>{
  const pairs=new Set()
  for (const {profile,mode,shot,assets,index} of runMatrix()) {
    if (index!==0) continue
    const key=profile.id+' '+mode
    pairs.add(key)
    const en=profile.lang==='en'
    const tone=en?'concerned':'心疼发颤'
    const music=en?'delicate piano':'轻柔钢琴'
    const source={...shot,music,voice_profile:{...shot.voice_profile,tone,speaking_rate:'slow'}}
    const segment=compileShotPrompt(source,{vendor:profile.id,modality:mode,assets,deliveryKind:'prompt_text',audioMode:profile.supports_audio?'native_sync':'silent_for_dubbing'})
    const text=segment.compiled_prompt
    const d=segment.prompt_dialect
    const check=prompt=>validateRewrittenPrompt({text:prompt,segment,shot:source,assets,capability:profile,modality:mode}).errors
    assert.equal(segment.status,'success',key+segment.errors.join(';'))
    assert.deepEqual(check(text),[],key)
    const missing=text.replace(/【风格】[^【]+|(?:影调风格|Tone & Style)[：:][^\n]*/u,'')
    assert.notEqual(missing,text,key)
    const repaired=restoreStyle(missing,segment.tone_style,d)
    assert.equal(readStyle(repaired),segment.tone_style,key)
    assert.equal(restoreStyle(repaired,segment.tone_style,d),repaired,key)
    assert.deepEqual(check(repaired),[],key)
    const changed=text.replaceAll(segment.tone_style,en?'wrong tone':'错误影调')
    assert.equal(restoreStyle(changed,segment.tone_style,d),changed,key)
    assert.match(check(changed).join(';'),/影调/,key)
    if (profile.supports_audio) {
      for (const [value,error] of [[music,/配乐/],[tone,/语气/],[shot.voice_profile.timbre,/音色/],[en?'slow':'放慢语速',/语速/],[shot.sfx,/环境音/]]) {
        assert.ok(value && text.includes(value),key+' '+value)
        assert.match(check(text.replaceAll(value,'')).join(';'),error,key+' '+value)
      }
    } else {
      assert.ok(!text.includes(music) && !text.includes(tone),key)
      assert.match(check((en?'Music: piano. ':'配乐：钢琴。')+text).join(';'),/静音/,key)
    }
  }
  assert.equal(pairs.size,49)
})

test('do not synthesize translations or treat dialogue as a style section',()=>{
  const en={lang:'en'}
  assert.equal(restoreStyle('A room.','冷光',en),'A room.')
  assert.equal(restoreStyle('','cool',en),'')
  const result=restoreStyle('She asks: "Tone & Style: what?"','cool',en)
  assert.equal(readStyle(result),'cool')
  assert.equal(result,'She asks: "Tone & Style: what?". Tone & Style: cool.')
})
