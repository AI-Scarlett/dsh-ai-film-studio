import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
const parse=(line,name='陈（茶店掌柜）')=>parseSource('《茶馆》\n角色1：'+name+'\n第1场\n场景：茶馆\n'+line)
test('完整登记名的括注与独立语气分别读取，不凭空生成新身份',()=>{
 for(const [name,mark,mode] of [['陈（茶店掌柜）','（轻声）','on_screen'],['小田(队长)','(画外音)','voice_over'],['阿林（学徒）','','on_screen']]){
  const s=parse(name+mark+'：“坐吧。”',name)
  assert.equal(s.characters.length,1)
  const [t]=s.dialogues
  assert.equal(t.speaker,name)
  assert.equal(t.text,'坐吧。')
  assert.equal(t.mode,mode)
  assert.equal(t.direction,mark.slice(1,-1))
  assert.equal(t.characterId,'C001')
 }
})
test('简称、未登记括注、动作行和真实语气不猜作登记名',()=>{
 for(const tag of ['发怒','茶店掌柜，发怒','邻居']){
   const s=parse('陈（'+tag+'）：“走吧。”')
   assert.equal(s.dialogues[0].speaker,'陈')
   assert.equal(s.dialogues[0].direction,tag)
 }
 assert.equal(parse('陈（茶店掌柜）转身。').dialogues.length,0)
 assert.equal(parse('陈（茶店掌柜）：“走吧。”','陈（茶店掌柜）\n角色2：陈').dialogues[0].speaker,'陈')
})
