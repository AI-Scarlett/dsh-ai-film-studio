import test from 'node:test'
import assert from 'node:assert/strict'
import {writerCastIds} from '../src/crew/writer-cast-ids.mjs'
import {reframeReview} from '../src/crew/reframe-review.mjs'
import {developStory} from '../src/story-development.mjs'
import {events,body,prose,plan} from './fixtures/gate-evidence.mjs'

const project=()=>({writer_source:{characters:[{id:'C008',name:'甲'},{id:'C001',name:'乙'}]},
 story_handoff:{world:{characters:[{character_id:'C1',name:'甲'},{character_id:'C2',name:'乙'}]}}})
const draft=(...ids)=>({scene_blocks:[{scene_block_id:'E1',characters:ids,visible_ids:ids.slice(0,1),
 voice_only_ids:ids.slice(1),action_and_dialogue:[{speaker:'甲',line:'C1'}]}]})
test('两份名单按唯一姓名对齐，不能按数字补零，保留原稿与对白',()=>{
 const {normalize,guide}=writerCastIds(project()),raw=draft('C1','C2')
 assert.deepEqual(normalize(raw),draft('C008','C001'))
 assert.deepEqual(raw,draft('C1','C2'))
 assert.match(guide,/C1.*C008.*甲/u)
 const canonical=draft('C008','C001')
 assert.equal(normalize(canonical),canonical)
})
test('缺表、OII 不转换，重名、未登记、重复编号和映射后重复拒绝',()=>{
 const p=project()
 assert.equal(writerCastIds({...p,writer_source:{...p.writer_source,oii:true}}),undefined)
 assert.equal(writerCastIds({}),undefined)
 const {normalize}=writerCastIds(p)
 for(const d of [draft('C1','C008'),draft('C9')])assert.throws(()=>normalize(d),/冲突/u)
 for(const extra of [{id:'C4',name:'甲'},{id:'C008',name:'丙'},{id:'C1',name:'乙'}]){
   const a=project()
   a.writer_source.characters.push(extra)
   assert.throws(()=>writerCastIds(a).normalize(draft('C1')),/冲突/u)
 }
 for(const extra of [{character_id:'C3',name:'甲'},{character_id:'C1',name:'丙'},{character_id:'C008',name:'乙'}]){
   const a=project()
   a.story_handoff.world.characters.push(extra)
   assert.throws(()=>writerCastIds(a).normalize(draft('C1')),/冲突/u)
 }
})
const batch=['A','B','C'].map(shot_id=>({shot_id,scene_id:'L1',character_ids:['C1']}))
const shots=()=>batch.map((b,i)=>({...b,spatial_lock:{cut_type:['reestablish','reframe','match'][i],
  match_in:'接上',match_out:'接上',layout:{points:{门:[2,0]}},view:{eye:[0,-1],target:[0,0],hfov:45},
  positions:[{character_id:'C2',world_mark:'门'}]}}))
test('同场接点依据当前切法、逐字内容和机位重算',()=>{
 const rows=shots()
 rows[1].edit_cue='持物连续，切近看手'
 const a=reframeReview(batch,rows)
 assert.match(a,/切点联合核对.*持物连续，切近看手.*不要求逐字重复/)
 assert.match(a,/"B","reframe",null.*"C","match",true.*offscreen/u)
 rows[1].spatial_lock.cut_type='match'
 rows[1].spatial_lock.match_out+=' '
 for(const r of rows)r.spatial_lock.view.target=[2,0]
 const next=reframeReview(batch,rows,true)
 assert.match(next,/"B","match",true.*"C","match",false/u)
 assert.doesNotMatch(next,/切点联合核对|"offscreen"/u)
})
test('场次切换、乱序、重复镜号和空接点不能产生逐字相等证据',()=>{
 const rows=shots()
 rows[1].spatial_lock.match_out=rows[2].spatial_lock.match_in=''
 assert.match(reframeReview(batch,rows),/"match",false/u)
 rows[1].spatial_lock.match_out=rows[2].spatial_lock.match_in='接上'
 for(const list of [[...rows,rows[2]],[rows[1],rows[0],rows[2]],[...rows.slice(0,2),{...rows[2],scene_id:'L2'}]])
   assert.doesNotMatch(reframeReview(batch,list),/"match",true/u)
})
test('退回后新造未登记编号，即使前后状态配齐也整份回滚',async()=>{
 const prompts=[]
 const out=await developStory({completeJson:async r=>{
  if(r.label.includes('圣经1'))return plan()
  if(r.label.includes('状态判读'))return {rows:[{id:'T1',kind:'conflict',quote:events[2],reason:'交接未交代'}]}
  if(r.label.includes('圣经')){
   prompts.push(r.prompt)
   return {patches:[
    {field:'visual_events.2.required_props',value:['P12']},
    {field:'visual_events.2.preconditions',value:{P12:'在码头'}},
    {field:'visual_events.2.end_state',value:{P12:'仍在码头'}}]}
  }
  assert.fail(r.label)
 }},{logline_idea:body},{prose,targetSec:25,repairLimit:3,faithfulProse:true,sparseStateReview:true})
 assert.equal(out.failed_items[0].code,'PATCH_REJECTED')
 assert.deepEqual(out.bible.visual_events[2].required_props,['P1'])
 assert.equal(prompts.length,2)
 assert.match(prompts[1],/未登记的人物或道具编号/u)
 assert.equal(out.handoff,null)
})

import {onsetBrief} from '../src/crew/cut-contract.mjs'
test('相邻切点指明掌声起点与接触回应，定向重交不把隔镜当相邻',()=>{
 const cuts=['他走上台','人群起立鼓掌，他停住','她覆上他的手背','他回握'].map((action,i)=>({shot_id:'S'+i,scene_id:'L',action}))
 assert.match(onsetBrief(cuts,cuts),/S0.*S1.*核对停步时点.*核对声源起点.*S2.*S3.*核对接触与回应/)
 assert.equal(onsetBrief([cuts[0],cuts[3]],cuts),'')
 cuts[1].scene_id='M'
 cuts[2].action='她说“覆上他的手背”'
 assert.equal(onsetBrief(cuts,cuts),'')
})

import {cutReadback} from '../src/crew/reframe-review.mjs'
test('按全片相邻已审导演锁解释逐字段，不把改构图视作匹配剪辑',()=>{
 const rows=shots()
 rows[1].spatial_lock.match_in='取景收紧'
 rows[2].spatial_lock.match_in='新动作'
 assert.match(cutReadback(batch,batch,rows),/"B","reframe",null.*"C","match",false.*不要求全文复写.*shadow_detail/)
 const acting=cutReadback(batch,batch,rows,undefined,'06')
 assert.match(acting,/"B","reframe",null.*"C","match",false.*end_pose.*start_pose.*行进.*micro_timeline/u)
 assert.doesNotMatch(acting,/shadow_detail|提示词/u)
 assert.equal(cutReadback([batch[2]],batch,[rows[0],rows[2]]),'')
 assert.equal(cutReadback([batch[2]],batch,[...rows,rows[1]]),'')
})

import {matchOptics} from '../src/crew/reframe-review.mjs'
test('同机位匹配按水平视角给出等效参考，重构图、变焦与移动视点不套用',()=>{
 const rows=shots()
 for(const s of rows){s.camera='固定机位';s.spatial_lock.view.hfov=52}
 const note=()=>matchOptics([batch[2]],batch,rows)
 assert.match(note(),/"B","C",52,36.9.*不能覆盖原稿指定参数/)
 rows[2].camera='固定机位变焦'
 assert.equal(note(),'')
 rows[2].camera='固定机位'
 rows[2].spatial_lock.view.eye[1]=-2
 assert.equal(note(),'')
 assert.equal(matchOptics([batch[1]],batch,rows),'')
})

test('成稿按前镜收幅对本镜起幅复算，不能把本镜收幅错当成前镜',()=>{
 const rows=shots()
 rows[1].spatial_lock.match_out=rows[2].spatial_lock.match_in='掌声开始'
 const segments=[{shot_id:'B',shot_master:{cut:{out:'掌声开始'}}},{shot_id:'C',shot_master:{cut:{type:'match',in:'掌声开始',out:'掌声持续'}}}]
 const check=()=>cutReadback([batch[2]],batch,rows,segments)
 assert.match(check(),/B\.cut\.out.*C\.cut\.in.*"equal":true,"agreesWithDirector":true/)
 segments[0].shot_master.cut.out='掌声持续'
 assert.match(check(),/"equal":false,"agreesWithDirector":false/)
 segments.push(segments[0])
 assert.doesNotMatch(check(),/成稿切点复算/)
})

test('表演岗只拦截前后明确同行但起姿已停稳，不能混淆机位和人物',async()=>{
 const {prematureStop}=await import('../src/crew/reframe-review.mjs')
 const plan=['S1','S2'].map(shot_id=>({shot_id,scene_id:'X',character_ids:['A','B']}))
 const a={...plan[0],spatial_lock:{match_out:'两人仍在移动；镜头稳住。'}}
 const b={...plan[1],spatial_lock:{cut_type:'reframe',match_in:'朝前走，两人仍在行进。'}}
 const check=(start_pose,ds=[a,b])=>prematureStop(plan[1],{shot_id:'S2',character_id:'A',start_pose},plan,ds)
 assert.ok(check('已在台上站稳，右手持物。'))
 for(const pose of ['尚未站稳','仍在前行，镜头已停稳。','随后已站稳','不是已经站稳。'])assert.equal(check(pose),false)
 for(const ds of [[a],[a,b,b],[a,{...b,scene_id:'Y'}],[{...a,spatial_lock:{match_out:'两人停步'}},b]])assert.equal(check('已停稳',ds),false)
})

test('固定机位同视角校验跨批两侧的全幅等效焦距，不能对变焦或不同视点套用',async()=>{
 const {lensConflicts}=await import('../src/crew/reframe-review.mjs')
 const rows=shots()
 for(const s of rows)s.spatial_lock.view.hfov=50
 const spec=(shot_id,f)=>({shot_id,camera_motion:{primary:'固定'},focal_length:f+'mm（全画幅等效）'})
 const a=spec('B',50),b=spec('C',38.6)
 const check=(cs=[a,b],prev,next)=>lensConflicts(batch.filter(s=>cs.some(c=>c.shot_id===s.shot_id)),batch,rows,cs,prev,next)
 assert.match(check()[0],/B 50mm.*C 38.6mm.*38.6mm/)
 for(const focal_length of ['全画幅等效50mm','全画幅等效焦距：50 毫米','50 mm (全画幅等效)']){
   assert.match(check([{...a,focal_length}],undefined,b)[0],/B 50mm.*C 38.6mm/)
 }
 assert.match(check([a],undefined,b)[0],/仅核实本批 B 的/)
 assert.match(check([b],a)[0],/仅核实本批 C 的/)
 for(const c of [spec('C','50.0'),{...b,camera_motion:{primary:'变焦'}},{...b,focal_length:'38.6mm'}])assert.deepEqual(check([a,c]),[])
 rows[2].spatial_lock.view.eye[1]=-2
 assert.deepEqual(check(),[])
})

test('终审按编译后的逐镜时窗区分画外声与后期字幕，拒绝缺镜、歧义和无效时窗',async()=>{
 const {captionReadback}=await import('../src/crew/reframe-review.mjs')
 const segments=batch.map(s=>({shot_id:s.shot_id,compiled_prompt:'画外脚步声延续'}))
 assert.equal(captionReadback(batch,segments),'')
 segments[2].post_captions=[{from:15,to:18,text:'等了三年。'}]
 const read=()=>captionReadback(batch.slice(1),segments)
 assert.match(read(),/"B",\[\].*"C",\[\[15,18,"等了三年。"\]\].*仅听/u)
 assert.doesNotMatch(read(),/"A"/)
 assert.equal(captionReadback(batch,[...segments,segments[2]]),'')
 assert.equal(captionReadback(batch,segments.slice(1)),'')
 segments[2].post_captions[0].to=14
 assert.equal(read(),'')
})
