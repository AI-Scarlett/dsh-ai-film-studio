import test from 'node:test'
import assert from 'node:assert/strict'
import {checkpointSummary,draftArtifacts} from '../src/production/draft-delivery.mjs'
import {parseSource} from '../src/production/source.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {draftZip} from '../client-src/draft-zip.mjs'
test('a stopped writer exposes a readable checkpoint without silently promoting it',async()=>{
 const state={runId:'demo',preflight:{writerFacts:{beats:[{},{}]}},checkpoints:{'01':{draft:{scene_blocks:[{scene_block_id:'S001',action_and_dialogue:[{type:'dialogue',speaker:'甲',line:'停车！'}]}]}}}}
 assert.deepEqual(checkpointSummary(state),[{role_id:'01',completed:1,total:2}]);const artifacts=draftArtifacts(state)
 assert.match(artifacts[1].data,/未完成断点/);assert.match(artifacts[1].data,/停车！/);assert.equal(artifacts[0].data.approved,false)
 const zip=draftZip({runId:'demo',artifacts:[...artifacts,{id:'../../escape',data:{k:1}}]});const bytes=await zip.arrayBuffer();assert.equal(new DataView(bytes).getUint32(0,true),0x04034b50);assert.doesNotMatch(new TextDecoder().decode(bytes),/\.\.\//)
})
test('series intake separates notes from speech and plans per episode without adding dialogue',async()=>{
 const text=['剧名：巡路','单集时长：10-20秒','画幅：9:16竖屏','故事大纲','第1集《巡路》：行走','场次信息','第1集共1场：外景','第一集 巡路','第1场','场景：外景 山路','内外景：外景','状态锁：警示筒','场景描述：班车车门打开。','人物动作：他挥手。','人物对白：','甲：「等一下！」','情绪标注：焦急','音效提示：喇叭','结尾钩子：黑场','第二集 返回','第2场','场景：外景 同一路段','人物动作：他回头。','（无对白）'].join('\n')
 const doc=parseSource(text);assert.equal(doc.episodes.length,2);assert.equal(doc.scriptScenes.length,2);assert.equal(doc.dialogues.length,1);assert.equal(doc.aspectRatio,'9:16');assert.equal(doc.scriptScenes[1].silent,true)
 const p=await planProduction({text,options:{vendor:'minimax-h3',aspect_ratio:'9:16'}});assert.ok(p.source.episodes.every(e=>e.plannedSec>=10&&e.plannedSec<=20));assert.equal(p.clips[0].spatial.hinged,false);assert.equal(p.coverage.dialogues.covered,1)
})

test('readable reviewed storyboard and image drafts survive a downstream stop without leaking stale inputs',async()=>{
 const shots=[{id:'S',speaker:'甲',dialogue:'等一等',editSec:2,durationSec:4}]
 const delivery=data=>({generation_status:'completed',version:1,stage_reviewed:true,data})
 const state={runId:'test',preflight:{shots},status:'blocked',progress:['04','10'].map(id=>({id,status:'draft'})),outputs:{
   '04':delivery({shots:[{shot_id:'S',action:'甲抬手',dialogue:'等一等',duration_sec:4}]}),
   '10':{...delivery({image_tasks:[{shot_id:'S',prompt:'路口',negative_prompt:'无文字',reference_slots:[{asset_id:'L'},'C']}]}),dependencies:{'04':1}}
 }}
 const artifacts=draftArtifacts(state)
 assert.deepEqual(artifacts.map(a=>a.id),['storyboard-md','keyframes-md'])
 assert.match(artifacts[0].data,/未经人工批准.*\n[\s\S]*甲抬手[\s\S]*甲　等一等/)
 assert.match(artifacts[1].data,/L → C[\s\S]*路口[\s\S]*无文字/)
 const bytes=new TextDecoder().decode(await draftZip({runId:'test',artifacts}).arrayBuffer())
 assert.match(bytes,/分镜草稿\.md/);assert.match(bytes,/逐镜图像提示词草稿\.md/)
 assert.deepEqual(draftArtifacts({...state,retainedPrevious:true}),[])
 state.outputs['04'].version=2
 assert.deepEqual(draftArtifacts(state).map(a=>a.id),['storyboard-md'])
 state.outputs['04'].stage_reviewed=false
 assert.deepEqual(draftArtifacts(state),[])
 state.outputs['04'].stage_reviewed=true
 state.outputs['04'].data.shots[0].dialogue='别动'
 assert.deepEqual(draftArtifacts(state),[])
})
