import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveTransitions} from '../src/story-transitions.mjs'
import {dreamEventGuide,dreamGap} from '../src/story-utterances.mjs'

const first='小方夜梦看灯，尽兴而归。',report='后来他告诉阿宁，阿宁说：「记得留个记号。」',again='其夕熟寐，又往。'
const body=first+report+again
test('两次入梦之间漏摘的现实发言须提示核对场景，摘录覆盖和同梦对话不重复提示',()=>{
 const note=dreamEventGuide(body,{body,events:[first,again]})
 assert.match(note,/第1条发言.*场景.*梦中/u)
 assert.equal(dreamEventGuide(body,{body,events:[first,report,again]}),'')
 assert.equal(dreamEventGuide(body,{body,events:[first,'后来他告诉阿宁，阿宁说：',again]}),'')
 const together=first+'梦中阿宁说：「记得留个记号。」'+again
 assert.equal(dreamEventGuide(together,{body:together,events:[first,again]}),'')
})
test('古文寤而与真实醒来均须核对，不把题字和书名当作醒来',()=>{
 for(const marker of ['寤而具启','醒来后去报信']){
   const row='他回头。'+marker+'。'
   assert.match(dreamEventGuide(first+row,{body:first+row,events:[first,row]}),/梦醒边界/u)
 }
 for(const tail of ['他写〈寤而具启〉。','他写《寤而具启》。']){
   assert.equal(dreamEventGuide(first+tail,{body:first+tail,events:[first,tail]}),'')
 }
})
test('实物跨梦醒时两次核对取得中间原句，旧结论不跨不同边界复用，退回保留',async()=>{
 const verified=new Map()
 for(const gap of ['寤而具启。','醒来后有人搬走屏风。']){
   const lines=['他梦见在内室屏风上印手文。',gap,'后来在道观发现屏风。']
   const bible={world_and_assets:{core_props:[{prop_id:'P1',name:'屏风'}]},visual_events:lines.map((source_quote,i)=>({
    event_id:'E'+i,source_quote,description:source_quote,preconditions:{P1:'发现前位置未交代'},end_state:{P1:'内室留印'}}))}
   const errors=[{message:'核对',transition:{key:'P1',from:0,to:2}}],calls=[]
   const result=await resolveTransitions({verified,request:{},prose:{body:lines.join('')},bible,errors,round:1,report:()=>{},repairLimit:1,
    bridge:{async completeJson(r){
      calls.push(r)
      const p=JSON.parse(r.prompt)
      assert.equal((p.changes||p.proposed)[0].between,gap)
      assert.match(r.system,/梦境.*现实.*地点.*搬运/u)
      return {rows:[{id:'T1',quote:gap,reason:'核实两处场景及移动依据',...(calls.length===1?{kind:'elapsed'}:{status:gap.startsWith('寤')?'PASS':'FAIL'})}]}
    }}})
   assert.equal(calls.length,2)
   if(gap.startsWith('寤'))assert.equal(result.length,1)
   else{
    assert.equal(result.length,0)
    assert.equal(errors[0].evidence.between,gap)
   }
 }
})

test('别人的梦话、题名和引述不标作实物跨梦醒',()=>{
 for(const [story,gap] of [['《梦记》。醒来。','醒来。'],['夜梦。甲说：「醒来。」','甲说：「醒来。」'],['夜梦。写〈寤而〉。','写〈寤而〉。']])assert.equal(dreamGap(story,gap),false)
})
