import test from 'node:test'
import assert from 'node:assert/strict'
import {roomTone} from '../src/production/shot-master.mjs'
const step='脚步声与两人移动同步',foley='衣物与书包随动作产生的轻微现场声与动作同步'
const base='清晨站台环境声自然延续',start=base+'；'+step+'，来源在画内。无对白。'
const quiet='站台环境声低位延续'
const moved='他往前挪了半步，她也跟着挪过去。'
const facts={setting:'清晨的公交站台',scene:'L1',action:moved,actors:2,events:[moved],first:true}
const turn='孩子转身背起书包。'
const last={...facts,first:false,action:turn,events:[turn]}
const previous={mode:'ambience',sfxRoute:'native',sfx:base+'；'+step}
function cue(design=start,patch={},track={},prev,mode='native_sync'){
 const source={...facts,...patch}
 return roomTone(design,track,{audioMode:mode},[source.setting,source.action,...source.events],prev,[],source)
}
test('环境声依地点连续，画内脚步只落在对应动作，不复述对白',()=>{
  assert.equal(cue(),previous.sfx)
  const voice='小雨画内发声，口型与对白同步：“你听到了吗？”'+quiet+'；不另加画外重复声源。'
  assert.equal(cue(voice,last,{dialogue:'你听到了吗？'},previous),quiet)
  assert.equal(cue('无对白；站台环境声延续，'+foley+'，不额外强调或添加声源。',last,{},previous),'站台环境声延续；'+foley)
  assert.equal(cue('无对白；站台环境声延续，'+foley,{...last,events:['他看着书包。']},{},previous),'站台环境声延续')
  for(const patch of [{actors:1},{events:['她站着。']},{action:'两人对视。'},{events:['他说“'+moved+'”']}]){
    assert.equal(cue(start,patch),base)
  }
})
test('缺少已确认的前镜、同地点、原声或明确动作时不补录',()=>{
  for(const prev of [undefined,{...previous,sfxRoute:'post'},{...previous,sfx:'车站环境声自然延续'},{...previous,mode:'mute'}])
    assert.equal(cue(quiet,last,{},prev),'')
  for(const patch of [{scene:''},{setting:'清晨的码头'},{notes:['不加脚步声。']},{setting:'图书馆里，阿慧说“清晨的站台”'}])assert.equal(cue(start,patch),'')
  for(const d of ['“'+start+'”',start+'取消所有音效。',start+'仅在现场收音时保留。','建议'+start,start+'不保留脚步声。'])assert.equal(cue(d),'')
  for(const t of [{sfx:'已确认声效',sfxRoute:'native'},{mode:'silent'},{sfxRoute:'post'}])assert.equal(cue(start,{},t),'')
  assert.equal(cue(start,{},{},undefined,'post'),'')
})

test('动作现场声与明确的同场底声分轨核对，后镜只继承底声',()=>{
  const bed='值班室环境底声'
  const start='仅保留与画内掰开、收存动作同步的轻微现场声及'+bed+'；无对白，不添加画外声源。'
  const foley={sfx:'月饼掰开声、月饼放入铁盒的轻响，均与画内动作同步、克制呈现。',sfxRoute:'native'}
  const place={setting:'农历八月初八夜里的值班室，铁路巡检员齐山留板寸。',events:['齐山掰开月饼，把一半收进铁盒。'],action:'齐山掰开月饼，把一半收进铁盒。'}
  const next={...place,action:'齐山举起半块月饼',events:['齐山举起半块月饼。'],first:false}
  const after='延续'+bed+'；举起月饼不额外强化音效，无对白或画外声。'
  const old={...foley,sfx:foley.sfx+'；'+bed}
  assert.equal(cue(start,place,foley),bed)
  assert.equal(cue(after,next,{},old),bed)
  for(const t of [undefined,foley,{...old,sfxRoute:'post'},{...old,sfx:'厨房环境底声'},{...old,sfx:bed+'；厨房环境底声'},{...old,sfx:bed+'；停止'}])
    assert.equal(cue(after,next,{},t),'')
  for(const t of [{...foley,sfxRoute:'post'},old,{...foley,sfx:'仅保留掰开声'},{}])assert.equal(cue(start,place,t),'')
  for(const text of [start+start,'“'+start+'”','如有条件，'+start,'建议'+start,start+'停止底声。',start+'不保留环境底声。'])assert.equal(cue(text,place,foley),'')
  for(const p of [{setting:'远离值班室'},{setting:'说“值班室”'},{scene:''},{notes:['关闭声音。']},{action:'他望着月饼。'}])assert.equal(cue(start,{...place,...p},foley),'')
})
