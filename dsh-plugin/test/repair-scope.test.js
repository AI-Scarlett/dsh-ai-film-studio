import test from 'node:test'
import assert from 'node:assert/strict'
const load=()=>import('../src/production/repair-scope.mjs')
test('引用名中的分隔符可逆，槽位编号只从最后的标识读取',async()=>{
 const {manifestRows,referenceLabel}=await import('../src/reference-manifest.mjs')
 const names=['东门→西廊','东门；\x60故址\x60 西廊','景王宴饮席间；具体地点未载','<Subject 8> &#96;']
 const rows=names.map((name,i)=>({id:'L'+i,name,slot:'<Picture '+(i+1)+'>'}))
 const back=manifestRows(rows.map(referenceLabel).join('；'))
 assert.deepEqual(back.map(b=>b.name),names)
 assert.deepEqual(back.map(b=>b.picture),[1,2,3,4])
 assert(!back.some(b=>b.subject))
 assert.equal(manifestRows('\x60A\x60 东门→西廊 → @图')[0].name,names[0])
 assert(manifestRows('\x60A\x60 东门；\x60故址\x60 西廊 → @图').includes(null) || manifestRows('\x60A\x60 东门；\x60故址\x60 西廊 → @图').length!==1)
})
test('仅唯一原句可定位，时间、引文和未知不冒充事实',async()=>{
 const {sourceWindows}=await load()
 const body='他笑了。生前他看过榜文。位置未载。他笑了。'
 const a=sourceWindows(body,['他笑了。','生前他看过榜文。','位置未载。','虚构'])
 assert.deepEqual(a.map(r=>r.index),[1,2])
 assert.equal(a[0].markers.length,2)
 assert.equal(body.slice(a[1].start,a[1].end),'位置未载。')
})
test('分场修复按稳定编号，不能改动相邻场或漏项',async()=>{
 const {scriptScope,mergeScript}=await load()
 const rows=['V1','V10','V11'].map(event_id=>({event_id,lines:['原文']}))
 const s=scriptScope(rows,{rows,errors:['事件 V10 缺失']})
 assert.deepEqual(s.write,['V10'])
 assert.equal(s.neighbors.length,2)
 assert.deepEqual(mergeScript(rows,s,rows),rows)
 assert.equal(mergeScript([{...rows[0],lines:['越权']},...rows.slice(1)],s,rows),undefined)
 assert.equal(mergeScript([],s,rows),undefined)
 const result=mergeScript([{event_id:'V10',lines:['新文']}],s,rows)
 assert.equal(result[0],rows[0]);assert.equal(result[2],rows[2])
 assert(!scriptScope(rows,{rows,errors:['全局错误']}))
})
test('同一修复没有任何进展才停止，变更证据或目标允许继续',async()=>{
 const {repairTracker}=await load(),track=repairTracker()
 const apply=(text,field,v)=>track('screenplay','01',{draft:1},text,[{path:[field],value:v}],'semantic')
 assert(!apply('a','b',1).repeated)
 assert(!apply('a','b',2).repeated)
 assert(apply('a','b',1).repeated)
 assert(!apply('c','b',1).repeated)
 assert(!apply('c','d',1).repeated)
})
test('单个场景引用误派时按原句补登记，拒绝越权、重名候选与无来源新增',async()=>{
 const {sceneRegistration,registerScene}=await import('../src/scene-candidate.mjs')
 const quote='他骑马经过山门。',evidence='路旁还有一间小店。'
 const bible={visual_events:[{scene_id:'L1',source_quote:quote}],world_and_assets:{core_scenes:[{scene_id:'L1',name:'村口'}]}}
 const story={body:quote+evidence,events:[quote]},issue={rule_id:'AI_MATERIAL_LOGIC_ERR',field:'visual_events[0].scene_id',status:'FAIL',evidence,fix_instruction:'补登记有依据的现场'}
 const plan=sceneRegistration(bible,story,[issue],{})
 assert.equal(plan.id,'L2')
 const patch={field:issue.field,value:{scene_id:'L2',name:'山门'}}
 assert.equal(registerScene(plan,{patches:[patch]}).row.name,'山门')
 assert(!registerScene(plan,{patches:[patch,patch]}))
 assert(!registerScene(plan,{patches:[{...patch,value:{scene_id:'L2',name:'码头'}}]}))
 assert(!sceneRegistration(bible,story,[issue],{max_core_scenes:1}))
 assert(!sceneRegistration(bible,story,[{...issue,evidence:'不存在'}],{}))
 assert.equal(bible.world_and_assets.core_scenes.length,1)
})

test('同事件分片只发相邻编号，不泄露下一分片动作或扩展写权限',async()=>{
 const {splitActionScope}=await import('../src/crew/runner.mjs')
 const shots=[{shot_id:'C1',event_ids:['E1']},{shot_id:'C2',event_ids:['E1'],action:'转头笑'},{shot_id:'C3',event_ids:['E2']}]
 const note=splitActionScope([shots[0]],shots)
 assert.match(note,/\["C1",null,"C2"\]/u)
 assert.doesNotMatch(note,/转头笑|C3/u)
 assert.equal(splitActionScope([shots[2]],shots),'')
})

test('首镜预留同场双边界和门扇约束，不传后续剧情到首镜，时间提示仅给本镜',async()=>{
 const {spatialBrief}=await import('../src/crew/runner.mjs')
 const shots=[{shot_id:'C1',scene_id:'L1',action:'站立'},{shot_id:'C2',scene_id:'L1',action:'过了些时日，他在两棵树之间打开门，收到礼物。'},{shot_id:'C3',scene_id:'L2',action:'他走来'}]
 const s=spatialBrief([shots[0]],shots)
 assert.match(s,/两个不同的 points/u);assert.match(s,/door.id/u);assert.doesNotMatch(s,/礼物|时间省略/u)
 const brief=spatialBrief([shots[1]],shots)
 assert.match(brief,/时间省略镜号 C2.*连续机位.*view\.target/u)
 assert.doesNotMatch(brief,/跳切/u)
 assert.equal(spatialBrief([shots[2]],shots),'')
})

test('轮行和门边动作需要首镜布点，不能靠虚构新动作改变站位',async()=>{
 const {spatialBrief}=await import('../src/crew/runner.mjs')
 const shots=['她开门','小女孩转动轮圈，灯光闪烁'].map((action,i)=>({id:'S'+i,scene_id:'L1',action}))
 const brief=spatialBrief(shots.slice(0,1),shots)
 assert.match(brief,/伸手可及/u)
 assert.match(brief,/收幅点/u)
 assert.doesNotMatch(brief,/小女孩|灯光闪烁/u)
})

test('把交付指令标记为待核，不能把授权或知情当成实物转移的证据',async()=>{
 const {sourceWindows}=await load()
 const events=['站长要求将货物送往北站。','司机说：「等一下。」','列车驶离车站。']
 const rows=sourceWindows(events.join(''),events)
 assert.match(rows[0].markers[0],/实际执行.*物理状态/u)
 assert.equal(rows[1].markers,undefined)
 assert.equal(rows[2].markers,undefined)
})
