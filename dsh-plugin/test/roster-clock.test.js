import test from 'node:test'
import assert from 'node:assert/strict'
import {writerCastIds} from '../src/crew/writer-cast-ids.mjs'
import {cardTiming} from '../src/story-development.mjs'

const project=()=>({writer_source:{characters:[{id:'C008',name:'甲'},{id:'C001',name:'乙'}]},
 story_handoff:{world:{characters:[{character_id:'C1',name:'甲'},{character_id:'C2',name:'乙'}]}}})
const raw={scene_blocks:[{characters:['甲','乙'],visible_ids:['C008'],voice_only_ids:['C001']}]}
test('人物栏使用实名时须两表唯一且与本场画内外编号一致，回包只读',()=>{
 const {normalize}=writerCastIds(project())
 assert.deepEqual(normalize(raw).scene_blocks[0],{...raw.scene_blocks[0],characters:['C008','C001']})
 assert.deepEqual(raw.scene_blocks[0].characters,['甲','乙'])
 for(const b of [{characters:['甲'],visible_ids:['C001']},{characters:['甲'],visible_ids:[]},
  {characters:['甲','C008'],visible_ids:['C008']},{characters:['甲先生'],visible_ids:['C008']}])
   assert.throws(()=>normalize({scene_blocks:[b]}),/冲突/u)
 const p=project()
 p.story_handoff.world.characters.push({character_id:'C3',name:'甲'})
 assert.throws(()=>writerCastIds(p).normalize(raw),/冲突/u)
})
test('后期字幕首审分别列发言、动作下限和阅读，不能把总字数或相加值当作定论',()=>{
 const table=cardTiming({quote:'这是十个字一共十个字。'},[{event_id:'V1',required_actions:['他点头。'],speech:[]}])
 assert.deepEqual(table.rows.map(([k,s])=>[k,s]),[['V1',0]])
 assert.equal(table.readSec,2.2)
 assert.equal(table.minimumSec,table.rows[0][2])
 assert.equal(cardTiming(null,[]),undefined)
})
