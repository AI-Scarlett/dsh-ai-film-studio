import test from 'node:test'
import assert from 'node:assert/strict'
import {scriptBeats,playableLines,misplacedLocks,markScriptMoments,momentBrief} from '../src/production/script-craft.mjs'
const actions=['阿姨拿起雨伞','阿姨却把雨伞留在门旁']
const bios=[{name:'阿姨',tier:'A',evidence:actions[1],inner:'不愿多说',choice:'保留体面'}]
const bible={world_and_assets:{characters:[{name:'阿姨',character_id:'A'}]},character_bios:bios,
  visual_events:actions.map((description,i)=>({description,scene_id:'s',event_id:'V'+i,required_characters:['A'],
    required_props:['p'],preconditions:{p:i?'手中':'桌面'},end_state:{p:i?'门旁':'手中'},speech:i?[{speaker:'阿姨',text:'不送了。'}]:[]}))}
const links=[{event_id:'V0',from:2,to:2,source_ids:['a']},{event_id:'V1',from:3,to:4,source_ids:['b','c']}]

test('编剧按准确引文回到当事人的动作，限域改稿不带入相邻事件或未揭露心理',()=>{
  assert.deepEqual(scriptBeats(bible),[{event:'V1',bio:['阿姨'],prop_from:[['p','V0']],check_contrast:true}])
  assert.equal(scriptBeats(bible,bible.visual_events.slice(0,1)),undefined)
  assert.deepEqual(scriptBeats(bible,bible.visual_events.slice(1)),[{event:'V1',bio:['阿姨'],check_contrast:true}])
  const b=structuredClone(bible)
  b.visual_events[1].scene_id='new'
  b.visual_events[1].source_quote='阿姨读出“阿姨却把雨伞留在门旁”。'
  assert.equal(scriptBeats(b),undefined)
  assert.deepEqual(scriptBeats({...bible,character_bios:[...bios,...bios]})[0].bio,undefined)
})
test('剧本动作和对白按当前行定位，锁定复述只提示，反问或画外音不作冗余',()=>{
  const header='第1场 内 屋里\n阿姨拿起雨伞。\n'
  const speaker='阿姨',text='我拿起雨伞了。'
  const report=playableLines(header+'阿姨：“'+text+'”\n阿姨内心十分难过。',[{speaker,text}])
  assert.deepEqual(report,[{line:3,speaker,check:'对白复述相邻动作',before:2,after:4,locked:true},{line:4,check:'心理概括'}])
  for(const copy of ['阿姨：“我拿起雨伞了？”','阿姨（画外音）：“我拿起雨伞了。”','阿姨：“我没拿起雨伞。”',''])assert.equal(playableLines(header+copy),undefined)
})
test('不同人物的同句只在同场提示，换场不推断角色声音雷同',()=>{
  const line='：“明天再来吧。”'
  const x='第1场 内 屋里\n阿姨'+line+'\n',y='小明'+line
  assert.equal(playableLines(x+y)?.[0]?.same,2)
  assert.equal(playableLines(x+'第2场 外 站台\n'+y),undefined)
})
test('逐句锁定不仅要求全篇顺序，也要核准所属事件。重复和分片不猜归属',()=>{
  const l={speaker:'阿姨',text:'不送了。'}
  const verify=(events,turns)=>misplacedLocks(events,[l],links,turns)
  const turns=[{...l,line:2}]
  assert.match(verify(bible.visual_events,turns)[0],/V0.*V1/)
  assert.deepEqual(verify(bible.visual_events,[{...l,line:3}]),[])
  assert.deepEqual(verify(bible.visual_events,[...turns,...turns]),[])
  assert.deepEqual(verify(bible.visual_events.map(e=>({...e,speech:[l]})),turns),[])
  assert.deepEqual(verify(bible.visual_events.map((e,i)=>({...e,speech:[{...l,text:i?'了。':'不送'}]})),turns),[])
})
test('导演和表演只接收当前剧本实际保留的选择动作，拆镜、重名和假设情节不泄漏',()=>{
  const source={characters:[{name:'阿姨',id:'C3'}],events:[{id:'b',line:3,text:actions[1]},{id:'c',line:4,text:'不送了。',dialogueIds:['D']}]}
  const shot={shot_id:'S1',event_ids:['b'],character_ids:['C3'],action:actions[1]}
  const read=(shots,doc=source)=>{
    const result=structuredClone(shots)
    markScriptMoments(bible,links,doc,result)
    return momentBrief(result)
  }
  assert.match(read([shot]),/S1.*C3.*阿姨却把雨伞留在门旁/)
  assert.doesNotMatch(read([shot]),/保留体面|不愿多说/)
  assert.equal(read([shot,{...shot,shot_id:'S2'}]),'')
  assert.equal(read([shot],{...source,characters:[...source.characters,...source.characters]}),'')
  for(const patch of [{action:'刚才看见“'+shot.action+'”'},{action:'想象'+shot.action},{event_ids:['c']},{character_ids:[]}])assert.equal(read([{...shot,...patch}]),'')
})
