import test from 'node:test'
import assert from 'node:assert/strict'
import {roomTone,soundForShot} from '../src/production/shot-master.mjs'
import {reviewStage} from '../src/stage-review.mjs'

const line='小何轻声说“回来啦。”；保留安静卧室的自然底噪，不额外指定声源。'
const hear=(design,track={},audioMode='native_sync',context=[])=>roomTone(design,track,{audioMode},context)

test('空环境声轨只采用明确的底噪分句，绝不重复人声',()=>{
  assert.equal(hear(line),'安静卧室的自然底噪')
  const sfx=hear('无对白；保留空教室的轻微自然底噪，不添加其他声源。')
  assert.equal(soundForShot({sfx,sfxRoute:'native'}).sfx,'空教室的轻微自然底噪')
  assert.equal(hear('无对白；保留自然楼道环境底声。'),'自然楼道环境底声')
  for(const text of ['无对白','不添加环境声；'+line,'老师说“保留室内底噪。”','保留室内底噪；保留自然底噪。',
    '保持安静，不虚构掌声或环境声。','建议保留安静卧室的自然底噪。','保留自然底噪并加入对白。','保留室内底噪，改为音乐。']){
    assert.equal(hear(text),'',text)
  }
})
test('已配音效、后期与静音不被底噪覆盖',()=>{
  assert.equal(hear(line,{sfx:'手指接触声',sfxRoute:'native'}),'安静卧室的自然底噪')
  assert.equal(hear(line,{sfx:'手指接触声与环境声',sfxRoute:'native'}),'')
  assert.equal(hear(line,{sfx:'手指接触声',sfxRoute:'post'}),'')
  for(const route of ['mute','silent_for_dubbing','post'])assert.equal(hear(line,{},route),'')
  for(const track of [{sfx:'门响'},{sfxRoute:'post'},{mode:'mute'},{mode:'post'}])assert.equal(hear(line,track),'')
  assert.equal(hear(line,{},'native_sync',['全片静音']),'')
})
const ids=['CLIP_001','CLIP_002']
const issues=ids.map(id=>id+'：对白预排按语速估算恰好容纳，余量为零，请试读确认。')
const group={decision:'warn',patches:[],issues,tickets:[{owner:'06',code:'speech_window',message:issues.join(''),shot_ids:ids}]}
const split={...group,tickets:issues.map((message,i)=>({...group.tickets[0],message,shot_ids:[ids[i]]}))}
function run(correct,first=group){
  let attempts=0
  return reviewStage({stage:'crew_video_prompt',role_id:'11',selection:{model:'fixture'},draft:{},
    ticketScope:{ids,owners:['06'],clips:ids.map((shot_id,i)=>({shot_id,dialogue_ids:['D'+i]}))},
    bridge:{stageReview:true,completeJson:async()=>attempts++?correct:first}})
}
test('一票多镜纠正后逐项锁定原片号，仍须收到新工单',async()=>{
  const {report}=await run(split)
  assert.equal(report.status,'warning')
  assert.deepEqual(report.tickets.map(t=>t.shot_ids),ids.map(id=>[id]))
  assert.equal(report.ticket_errors[0].code,'count')
  await assert.rejects(run(group),{code:'STAGE_REVIEW_BLOCKED'})
  const swapped=structuredClone(split)
  swapped.tickets[1].shot_ids=['CLIP_001']
  await assert.rejects(run(swapped),{code:'STAGE_REVIEW_BLOCKED'})
  const bad=structuredClone(group)
  bad.tickets[0].message+='另有遗漏'
  await assert.rejects(run(split,bad),{code:'STAGE_REVIEW_BLOCKED'})
})

test('明确延续环境声须对应原场地，保留对白后时序',()=>{
  const rainy='对白保持画内口型；雨夜环境声轻微延续，不盖对白。'
  assert.equal(hear(rainy,{},'native_sync',['雨夜，路口。']),'雨夜环境声轻微延续')
  assert.equal(hear(rainy,{},'native_sync',['白天的路口。']),'')
  assert.equal(hear('康复室环境声克制，不新增特定音源。',{},'native_sync',['康复室里，两人并坐。']),'康复室环境声克制')
  const after='对白后保留康复室自然底噪，不新增无依据的动作声或配乐。'
  assert.equal(hear(after,{dialogue:'请。',speechRoute:'native'}),'对白后保留康复室自然底噪')
  assert.equal(hear(after),'')
  assert.equal(hear('不保留雨夜环境声轻微延续。',{},'native_sync',['雨夜，路口。']),'')
})

test('同一试读提醒的汇总文字通过校验后才允许重新逐镜派票，硬错误仍然拒收',async()=>{
  const summary=structuredClone(group)
  summary.tickets[0].message='对白预排窗按给定均速估算无余量；请试读确认自然语气、停顿及尾音完整。'
  const {report}=await run(split,summary)
  assert.deepEqual(report.tickets.map(t=>t.shot_ids),ids.map(id=>[id]))
  for(const suffix of ['实测截词。','事实冲突。','另有遗漏。','CLIP_003 也是。']){
    const conflict=structuredClone(summary)
    conflict.tickets[0].message+=suffix
    await assert.rejects(run(split,conflict),{code:'STAGE_REVIEW_BLOCKED'})
  }
})

test('地点在底噪前时核对同场，保留轻放接触声，不带入异场和对白',()=>{
  const cue='角色说“好。”；保留自然楼道底噪，不添加其他声源。'
  const contact={sfx:'花盆轻放地面的短促声',sfxRoute:'native'}
  for(const audio of [{},contact]){
    assert.equal(hear(cue,audio,'native_sync',['午后的公寓楼道']),'自然楼道底噪')
    assert.equal(hear(cue,audio,'native_sync',['午后的客厅']),'')
    assert.equal(hear('小明说“保留自然楼道底噪。”',audio,'native_sync',['楼道']),'')
    assert.equal(hear(cue,audio,'native_sync',['楼道','全程静音']),'')
  }
  assert.equal(hear(cue,{...contact,sfxRoute:'post'},'native_sync',['楼道']),'')
})

test('保留现场自然底噪并只延续同场原生底噪，不重放动作声或添加画外台词',()=>{
  const start='“爸。”由画内阿树发声，口型同步；保留康复室自然底噪，不另造声源。父亲转向无强调音效。'
  const end='“再叫一声。”由画内父亲发声，口型同步；康复室自然底噪延续，不另造声源或补充画外台词。'
  const options={audioMode:'native_sync'},context=['康复室里，两人并坐。']
  const cue=roomTone(start,{},options,context)
  assert.equal(cue,'康复室自然底噪')
  assert.equal(roomTone(start,{},options,['厨房']),'')
  const previous={sfxRoute:'native',sfx:'接触声；'+cue}
  assert.equal(roomTone(end,{},options,[],previous),cue)
  for(const other of [undefined,{...previous,sfxRoute:'post'},{...previous,mode:'mute'},{...previous,sfx:'不保留'+cue},{...previous,sfx:'教室自然底噪'}])
    assert.equal(roomTone(end,{},options,context,other),'')
  assert.equal(roomTone(end,{mode:'silent'},options,context,previous),'')
  assert.equal(roomTone(end,{},options,['保持静音'],previous),'')
  assert.equal(roomTone(end+'取消底噪。',{},options,context,previous),'')
  assert.equal(roomTone(end.replace('康复室','不保留康复室'),{},options,context,previous),'')
})

test('对白结束后的环境底声保留时机且不用于无声镜头',()=>{
  const design='小满对白为画内同步声，近而清楚；对白结束后保留轻微教室环境底声，不添加额外音源。'
  assert.equal(hear(design,{speechRoute:'native',dialogue:'好。'}),'对白后保留轻微教室环境底声')
  assert.equal(hear(design),'')
  assert.equal(hear(design,{speechRoute:'post',dialogue:'好。'}),'')
})
test('只比对同一绑定发言人的英文姓名分词，不从台词取名',async()=>{
  const {speakerSpelling,spellingErrors}=await import('../src/production/prompt-translation.mjs')
  const c={speaker:'小荷',dialogue:'好。',audio:{speechRoute:'native'},bindings:[{id:'C01',name:'小荷',kind:'character'}]}
  const line='On-screen dialogue with synchronized lips by Xiao He, voice: soft.'
  const before=speakerSpelling(c,line)
  const next=speakerSpelling(c,line.replace('Xiao He','Xiaohe'))
  assert.equal(spellingErrors(before,next).length,1)
  assert.deepEqual(spellingErrors(before,{...next,id:'C02'}),[])
  assert.deepEqual(spellingErrors(before,{...next,english:'Xiaohua'}),[])
  assert.equal(speakerSpelling(c,'"'+line+'"'),undefined)
  assert.equal(speakerSpelling({...c,bindings:[...c.bindings,...c.bindings]},line),undefined)
})

test('已明确的试配音色仅保留一次，不投喂内部复核指令或更改原词',()=>{
 const note='声线无音频依据，建议03核对沉稳自然的可逆提案是否符合整体设定。'
 const track={speechRoute:'native',timbre:'原文无音频，稳定音色未定；可逆提案为沉稳、自然的日常说话音色。',tone:'句尾收住。'+note,dialogue:'建议03核对。'}
 const v=soundForShot(track)
 assert.equal(v.tone,'句尾收住。')
 assert.equal(v.timbre,track.timbre)
 assert.equal(v.dialogue,track.dialogue)
 assert.equal(track.tone,'句尾收住。'+note)
 for(const change of [{speechRoute:'post'},{timbre:'沉稳、自然'},{timbre:track.timbre.replace('沉稳','清亮')},{tone:'“'+note+'”'},{tone:'句尾收住。'+note+'保持轻声。'}]){
   const other={...track,...change}
   assert.equal(soundForShot(other).tone,other.tone)
 }
})
test('明确保留安静现场声时不得因无人说话而省略，禁止新增可辨认的声音',()=>{
  const field='保留安静的现场声，不新增可辨认的音源。'
  const design='无人说话；不以声音替代或暗示观众的回应。'+field
  assert.equal(hear(design,{},'native_sync',['双手无声地摇动。']),'安静的现场声，不新增可辨认的音源')
  for(const text of ['保留安静的现场氛围。','取消现场声。'+field,'建议'+field,'“'+field+'”','手势无声。',field+field]){
    assert.equal(hear(text),'',text)
  }
  for(const context of ['全片静音','禁止现场声','无任何声音','不保留现场声','全片无声'])assert.equal(hear(design,{},'native_sync',[context]),'')
  assert.equal(hear(design,{mode:'mute'}),'')
  assert.equal(hear(design,{sfx:'脚步声',sfxRoute:'native'}),'')
})

test('音色与语速字段的纯缺证说明不投喂，保留有实质内容的声线、方案、数字及引文',async()=>{
 const {voiceValue}=await import('../src/production/voice-cues.mjs')
 for(const v of ['原文未明。','原作未交代声线',' 原稿中未指定语速。','原文未明确'])assert.equal(voiceValue(v),'')
 for(const v of ['原文未明，建议轻柔。','原文未明确指出地域，保持低声。','「原文未明。」','慢慢地说','轻柔上扬',3.8])assert.equal(voiceValue(v),v)
})

test('当前场景明确的底声与动作音分层，画外、远近和对白压低要求不丢失',()=>{
 const facts={scene:'A',sceneName:'沿江街边书摊',action:'店主抬头。',events:['店主抬头。'],setting:''}
 const call=(design,track={},ctx=facts)=>roomTone(design,track,{audioMode:'native_sync'},[],undefined,[],ctx)
 const track={sfx:'无新增动作音。',sfxRoute:'native',dialogue:'你好'}
 assert.equal(call('画内说话；街边环境底声压低但不断。',track),'街边环境底声压低但不断')
 assert.equal(call('保留轻微街边环境底声，画外、远。',track),'保留轻微街边环境底声，画外、远')
 assert.equal(call('街边环境声延续，无新增声源。',{sfx:'轻触声',sfxRoute:'native'}),'街边环境声延续，无新增声源')
 assert.equal(call('保留现场同步声意图，不新增明确音源或动作声。'),'保留现场同步声，不新增明确音源或动作声')
 for(const s of ['街边环境声延续；取消环境声。','建议保留轻微街边环境底声。','“街边环境声延续。”','保持静音；街边环境声延续。','教室环境声延续。','无对白。'])assert.equal(call(s,track),'',s)
 assert.equal(call('街边环境声延续。',track,{...facts,sceneName:'室内看向街边'}),'')
 assert.equal(call('街边环境声延续。',{...track,sfxRoute:'post'}),'')
})

test('拟音取舍须有导演指定、音轨与正文三份相同证据，原始设计仍保留',async()=>{
 const {foleyChoice}=await import('../src/production/report.mjs')
 const director={shot_id:'S',sfx:'轻微布料摩擦声，与动作同步。',sound_design:'轻微布料与包装摩擦声。'}
 const c={id:'S',shotIR:{director},audio:{sfxRoute:'native',sfx:'布料摩擦声'},prompt:'环境音：布料摩擦声。'}
 assert.match(foleyChoice(c),/包装摩擦声不纳入/)
 for(const change of [{id:'T'},{prompt:'无对白。'},{prompt:'布料摩擦声及包装声。'},{audio:{sfxRoute:'none'}}])
  assert.equal(foleyChoice({...c,...change}),'')
 assert.equal(director.sound_design,'轻微布料与包装摩擦声。')
})

test('明确的场所底声在同场相邻镜延续，不把有条件的动作声当成实声',()=>{
 const facts={scene:'S',sceneName:'礼堂后台通道',action:'他低头',events:['他低头']}
 const read=(d,prev,edit={})=>roomTone(d,{}, {audioMode:'native_sync'},[],prev,[],{...facts,...edit})
 const start='无对白；仅保留与后台通道相符的轻微环境底声，不突出具体声源。'
 const sfx=read(start),prev={sfx,sfxRoute:'native'}
 assert.equal(sfx,'后台通道的轻微环境底声')
 const next='无对白；环境底声延续上一镜，不新增明确声源。'
 assert.equal(read(next,prev),sfx)
 assert.equal(read('无对白；收纳动作声若现场自然产生则与动作同步，不额外指定声源；环境底声延续。',prev),sfx)
 assert.equal(read(next), '')
 assert.equal(read(next,{...prev,sfxRoute:'post'}),'')
 assert.equal(read(next,prev,{sceneName:'舞台'}),'')
 assert.equal(read(start,null,{sceneName:'舞台'}),'')
 assert.equal(read('取消环境底声；'+start),'')
})

test('原生声音仅按现场依据延续掌声，纸衣声限真实收纳，不把将来声源提前',()=>{
 const read=(design,action,previous,track={})=>roomTone(design,track,{audioMode:'native_sync'},[],previous,[],{action,events:[action],sceneName:'中央舞台',scene:'S'})
 const cue='画外观众掌声从前镜连续延续，远处宽阔、与她覆手动作同步；无对白。'
 const prev={sfxRoute:'native',sfx:'画外观众起立鼓掌声'}
 const action='掌声从画外持续传来'
 const bed=read(cue,action,prev)
 assert.equal(bed,'画外观众掌声延续；远处宽阔')
 assert.equal(read('画外观众掌声持续延续，与回握动作同步；无对白，不添加其他声源。','掌声仍从画外传来',{...prev,sfx:bed}),'画外观众掌声延续')
 for(const p of [undefined,{...prev,sfx:'画外掌声已停止'},{...prev,sfxRoute:'post'}])assert.equal(read(cue,action,p),'')
 for(const a of ['她走上舞台','没有掌声持续传来','掌声不再持续'])assert.equal(read(cue,a,prev),'')
 assert.equal(read('无对白；保留现场底噪，不添加无依据的掌声或其他声源。','他站着'),'现场底噪')
 const paper='无对白；收纳动作只保留实际发生的轻微纸张与衣料声，不额外强化或添加声源。'
 assert.match(read(paper,'把车票收进衣袋'),/只保留实际发生/)
 assert.equal(read(paper,'车票已经在衣袋里'),'')
 assert.doesNotMatch(read('舞台空间声保持克制，CLIP_004的画外掌声此镜不提前进入。','他走上台'),/CLIP|掌声/)
})

import {directorOnset} from '../src/production/location-sound.mjs'
test('独立两栏一致的镜内音效入点写入原生单声源，保留约数和声源位置',()=>{
  const d={sfx:'画外台下观众掌声。',sound_design:'约1.75秒起，台下约8000名观众的掌声从画外传上舞台，与观众鼓掌同步。',
    info_change:'约0.25秒起，画外观众起立；约1.75秒起，画外掌声传上舞台。观众群保持画外。'}
  const a=soundForShot({sfx:d.sfx,sfxRoute:'native'})
  const run=(dir={},track={},sec=4,mode='native_sync',audio=a)=>directorOnset(audio,track,{...d,...dir},sec,mode)
  assert.equal(run(),'约1.75秒起，画外台下观众掌声')
  for(const text of ['约1.75秒起，画外没有掌声','约1.75秒起，画内掌声','约1.75秒起，门铃声','约1.75秒起，掌声与脚步声',
      '约1.75秒起，掌声；约2秒起，掌声','约1.25秒起，掌声','“约1.75秒起，掌声”','约1.75秒起，掌声持续至2秒'])
    assert.equal(run({info_change:text}),a.sfx,text)
  for(const fx of [run({},a),run({},{sfxRoute:'post'}),run({},{},1.75),run({},{},4,'post'),run({},{},4,'native_sync',{...a,mode:'mute'})])
    assert.equal(fx,a.sfx)
  const bell={sfx:'门铃声',sound_design:'2秒起，门铃声响起',info_change:'2秒起，门铃声响起'}
  assert.equal(run(bell,{},3,'native_sync',{...a,sfx:bell.sfx}),'2秒起，门铃声')
})
