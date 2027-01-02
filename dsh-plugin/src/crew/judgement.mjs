import {writerIdentity} from './writer-contract.mjs'
import {craftByRole} from '../craft.mjs'
// One short brief per call. Professional viewpoints are not extra model calls.
import {photographyBrief} from '../production/optics.mjs'
const eventDuties={
  '00':'开工先把来源事实、作者硬要求、可改编细节分列。审后不得删减必要事件或重写原任务。',
  '01':'关键动作写明谁对谁做了什么，动作前提、即时结果、反应、现场声或后配分别落在本场。留白也要有可见或可听的结果。',
  '02':'逐项用原稿反查场次。将触发删掉或换个人做，若观众仍会误判就指出原句和受影响的场次。',
  '03':'逐人核对当时能听见或看见什么、尚不知道什么。交接前后说明谁做决定及为何轮到此人。',
  '04':'为关键事件定位镜号、可见动作或画外声音、反应与可剪点。时间跳变交代依据，叠化预留素材。',
  '05':'只拍手就把焦点落到手上。逐镜核对光圈、光向、主光和色温变化的动机，勿让通用影调覆盖本镜决定。',
  '06':'核对左右手、已占用的手、起落姿势和可执行动作数。刺激尚未到达时不得先演结果。',
  '07':'锁定单侧识别物、服装脱穿与归属。依附主体的局部出镜写清遮挡范围，避免新增独立主角。',
  '08':'场景时段图归入基础地点。逐场核对固定家具、通道和门窗，临时灯态在事件实际触发时才出现。',
  '09':'把主道具和随身辅助物分开记账。核对材质、数量、收纳层、持有人、接稳和松手，拍不到的动作声明画外结果。',
  '10':'按具体模态和画幅制作资产图或文字锚点。逐镜核对真实上传顺序与构图安全区，起幅不得提前出现结局。',
  '11':'只核可复制正文。动作句明确主客体，关键声响写素材入点和反应。转场及另配声另交剪辑，禁项、审片引文和标题不能代替事件。',
  '12':'分别核对静音、声音和合看三遍，逐项引用本镜证据及判断。按真实剪入顺序复查先后及交接，缺证写待核，冲突写责任岗和复验点。',
}
const entries = {
  '00':['制作统筹','辨别作者的硬事实、可调整的拍法和纯示例。给每句发言与每次无声反应找到出处。','从交付倒查原稿：谁的哪句话、哪次动作没有去向？数量相等不等于覆盖。排期压力不能改变故事。','来源冲突退原文整理；机位选择交04、05，不要求制片人逐项决定。'],
  '01':['编剧与故事策划','先站在人物当下：他知道什么、想让谁做什么、怕暴露什么？区别嘴上说的、心里想的和手上做的。','再站在观众一侧：只看场景、光线、景别、运镜和人物动作，能否读出同一动机？关掉画面听对白，称谓、停顿、语气是否符合关系？责备中保护人可以成立，不把潜台词改成旁白。','保留原句；动机缺触发交02，镜头泄底或错置重心交04，表演偏差交06。'],
  '02':['剧本医生与文学编辑','先为原写法寻找最强的合理解释，再找反证。查谁先知道、何时误会、为何此刻转变。','把反应移到触发之前或删掉一句，因果、尊严、反转是否受损？区分生活口语、刻意反差和真漏洞，不以个人审美虚构禁词。','能靠停顿、表演或拆镜解决的不删词；只给有原文依据的最小修改和复验点。'],
  '03':['人物关系与心理设计','如有 character_bios，按同名小传理解人物，用本场行动检验，不另编身世。分别从说话者和倾听者建立知情边界、权力关系、公开目标和未说出口的顾虑。','同一句换个人说是否仍成立？谁听得到，谁只是观众知道？把情绪变化关联到触发、可见反应与下一决定。','区分稳定音色和当下语气；心理是表演假设，不能补写病史、创伤或家世。'],
  '04':['分镜导演','以观众第一次看到故事为准，逐镜指定观众先看谁、何时发现信息、为何此处换镜。','从下一镜起幅倒推上一镜必须留下什么视线、手位、动作和声音。若镜头提前暴露答案、看错人或缺少反应，重新调度而非挤短对白。','锁定地标、轴线与跨场原因；把能否看清交05、如何表演交06。'],
  '05':['摄影指导','充当现场取景器：站到指定实物一侧，沿视线检查遮挡、画外边界、景深、光向与动作空间。','从想让观众读到的细节倒推机位、焦段、光圈、焦点和运动终点。两人不同纵深能否同时清晰？镜头移动会不会越轴、穿墙或裁掉接触点？','参数必须服务表演；能用固定镜头看清的，不为炫技绕行。无法成像退04或08。'],
  '06':['表演指导','代入角色试读：此刻是求证、遮掩、安慰还是阻止？回应对方真实的上一动作，别提前演出结局。','从眼神、气口、重心和手部反推心理；先受刺激再回应。说话与吞咽分开，听者不跟读；无对白不等于闭口。避免每句叠加同一种笑或哭。','给一个主变化和可复现的收势；不改原词，给03反馈声线问题，给04反馈时间不足。'],
  '07':['角色造型设计','从人物生活、年龄、职业和当下处境判断哪些外观细节有依据，区分识别特征与一次性表情。','遮住姓名和剧情，靠轮廓、发型、衣料还能辨认谁是谁吗？反查造型是否把贫困、年长或身份刻板化，是否把后期泪痕带回开场。','只保留有辨识价值的锚点；不猜族裔或用同一笑容锁死全部表演。'],
  '08':['场景美术设计','像搭实景一样安排固定地标、遮挡、光源与可通行区域；空间要允许人物按导演意图行动。','从摄影机反看场景：操作者站哪侧，门扇绕哪根轴，扫过哪里，人物怎样避让，开到何处才露出脸？室内光源从室外是否真能看到？','同一场景跨角度不镜像；缺少空间证据给可行提案，不能说设计假设已由参考图证实。'],
  '09':['道具与服装设计','把每件物品当作叙事证据：谁拥有、谁接触、观众何时能看见内部，服饰如何承接身体动作。','从收幅倒推可行的操作顺序。区分自己双手交握和两人握手、递出和接稳、数量和可见数。单手被占用时还能完成另一动作吗？','同一状态复用资产；只在外形或交互确实变化时新增变体。交接不成立退04、06。'],
  '10':['图像提示词工程','区分制作首帧用图与视频实际输入，后期叠字另列。按这张图要消除的不确定性选最少参考；身份图、空间图和动作接触图不能互相替代。','只看拟生成的单帧，是否能区分人物、机位侧、物品归属与动作起点？不要把结果态、台词或两个时间点画进起幅。','能复用不新增，缺参考明确报缺；未见真实图只能审文字，不能认定图像一致。'],
  '11':['视频提示词工程','按当前入口和模式单独投递，避免未到出场时刻的主体提前入画。检查主体、槽位、动作发起者、受力对象、接触过程、收势、镜头和发声归属。','假设模型只看到这一镜，会不会误解谁推谁拉、谁在说谁在听、谁最终微笑？核对镜头能否同时容纳动作与表情，禁止用同义改写掩盖身份互换。','只转换表达，不代导演补造站位、不改参考顺序；缺摄影证据退05，素材错绑退10。'],
  '12':['连续性监制与观众代理','先不看创作说明，从成文和挂图反推观众实际看到、听到的故事，再对照原文、上游决定和相邻镜头。','做三遍检查：静音看动作与空间；只听核实声源、入点、可辨信息与局限，有明确人声再查说话人和语气；合看查潜台词与运镜是否相互支持。不能只因字段齐全就判通过。','结论定位镜号、来源、唯一主责、最小修复与复验条件。无法核验标缺证，未审镜头不可计入通过。']
}
export const judgementFor = id => {
  const row=entries[id]
  if(!row) return null
  const [name,mission,reverse,boundary]=row
  return {name,mission:mission+eventDuties[id]+(craftByRole[id]||'')+(id==='05'?photographyBrief:''),reverse,boundary}
}
export function roleBrief(id) {
  const p=judgementFor(id)
  return p ? `【${id} ${p.name}｜专业视角】${p.mission}\n【反向验证】${p.reverse}\n【责任边界】${p.boundary}` : ''
}

// Only emit the active role's schema. Chinese display labels and editorial
// rationale must never become a wrapper around a parseable delivery.
const delivery = {
  '01':{title:'',logline:'',scene_blocks:[{scene_block_id:'',scene_name:'',scene_id:'',event_ids:[],time_weather:'',characters:[],visible_ids:[],voice_only_ids:[],prop_ids:[],prop_states:[],beat_result:'',action_and_dialogue:[{type:'action',content:'',after_dialogue_id:''},{type:'dialogue',speaker:'',line:'',emotion_cue:''}],sfx_cue:''}]},
  '02':{overall_score:0,issues:[{issue_id:'',severity:'A|B|C',location:'',original_content:'',problem:'',evidence:'',suggestion:'',revised_content:''}],final_recommendation:''},
  '03':{
    characters:[{character_id:'',name:'',age:null,identity:'',behavior:'',distinctive_details:'',
      psychology:{desire:'',fear:'',arc:''},
      voice_profile:{voice_id:'',timbre:'',speaking_rate:'',verbal_habits:'',basis:''}}],
    relations:[{relation_id:'',source_character:'',target_character:'',actual_relation:'',
      knowledge_boundary:'',power_balance:'',public_goals:'',unspoken_concerns:'',change_trigger:''}]
  },
  '04':{shots:[{shot_id:'',scene_id:'',beat_id:'',event_ids:[],duration_sec:0,narrative_purpose:'',trigger:'',goal:'',info_change:'',reaction:'',prop_handoff:'',edit_cue:'',audience_focus:'',sound_design:'',sfx:'',shot_size_intent:'',camera:'',action:'',dialogue:'',spatial_lock:{axis_id:'',camera_side:'',camera_anchor:'',camera_facing:'',cut_type:'',transition_reason:'',match_in:'',match_out:'',positions:[],reference_ids:[]}}]},
  '05':{shot_camera_specs:[{shot_id:'',shot_size:'',focal_length:'',aperture:'',focus_target:'',depth_of_field:'',camera_height:'',camera_angle:'',composition:'',framing_must_include:[],camera_motion:{primary:'',start_framing:'',speed:'',path:'',end_framing:''},color_temperature:'',lighting_contrast:'',light_quality:'',shadow_detail:'',lighting_change:'',lighting:{key_light:'',fill_light:''}}]},
  '06':{shot_performances:[{shot_id:'',character_id:'',start_pose:'',end_pose:'',micro_timeline:[{time:'',action:''}],listening_response:'',vocal_direction:''}]},
  '07':{character_visual_assets:[{character_id:'',visual_dna_locked:{age_appearance:'',hair:'',skin_and_marks:'',body_proportion:''},base_reference_sheet_spec:{views:['front','side','back'],background_mode:'white',base_attire:'',consistency_anchor_prompt:'',prompt_zh:'',prompt_en:''}}]},
  '08':{scenes:[{scene_id:'',scene_name:'',spatial_topology_locked:{landmark:'',doors:[]},light_source:'',color_temperature:'',lighting_contrast:'',light_quality:'',shadow_detail:'',lighting_purpose:'',lighting_variants:[],image_prompts:{prompt:'',prompt_en:''}}]},
  '09':{costumes:[{costume_id:'',character_id:'',description:'',condition:'',field_evidence:[],applicable_blocks:[]}],props:[{prop_id:'',name:'',quantity:null,visual_details:'',reference_sheet_spec:{prompt_zh:'',prompt_en:''},state_timeline:[{shot_id:'',holder:null,position:'',condition:''}]}]},
  '10':{image_tasks:[{shot_id:'',task_type:'ASSET|VARIANT|I2V_KEYFRAME',target_model:'',aspect_ratio:'',reference_slots:[{asset_id:'',purpose:''}],prompt:'',negative_prompt:''}]},
  '11':{shots:[{shot_id:'',scene_id:'',beat_id:'',duration_sec:0,asset_refs:[],action_sequence:{起势:'',物理过程:'',落点:''},camera_intent:'',performance_intent:'',dialogue:''}]},
  '12':{reviews:[{shot_id:'',context_compared:[],prompt_quote:'',visual_check:'',audio_check:'',combined_check:'',verdict:'APPROVED|REVISION_REQUIRED',issues:[],rework_tasks:[]}]},
}

const guidance={
  '01':'首稿先做场尾到下一场开头的无声试演：逐人核对谁先知道什么、站坐、左右手、持物、衣着与位置。前一拍双手被占用，后一拍若要牵手或做别的事，先给合理的放置或接手动作，不能让道具消失。只在原文允许范围内补最小过渡并标注提案，绝不改变原句或核心事实。保留发言、说话人、画外来源及听者动作，按场景顺序交完整scene_blocks；台词逐字只交一次，动作只写本拍可见变化，背景不重复，不复述自检过程。',
  '02':'独立反证：先查01是否已经补齐，不重复报原稿旧错。分数为0到100；无问题交空数组。A/B需逐字引用确实矛盾的原句、场号和最小可执行修改。口语、重复修辞、建议片长及可用调度解决的偏好不算硬错。',
  '03':[
    '逐一对照本批角色名单，沿用角色编号与姓名，含沉默的听者。每人只交一条。独角戏的 characters 只有一条，relations 填 []，不得把关系记录放进 characters。behavior 摘录该人原有动作或措辞，distinctive_details 写换人测试的具体结果，说明互换后哪件事不成立。独角戏用本人的辨识点，不虚构对手。',
    '按人物分别核对事件先后。psychology.desire 只写开场可证的公开目标，不能倒填后续反应或他人的愿望。fear 写有依据的顾虑。arc 按原场写初始认知、触发、冲突、选择、实际代价或观众理解的变化。坚持不变也要指出行动依据。',
    'relations 只连本批有依据的双方，无关系填 []。actual_relation 写真实关系，knowledge_boundary 分别写双方在触发前后各知道什么，区分观众所知和人物所知。power_balance 写谁能做何决定，public_goals 和 unspoken_concerns 分列双方目标与顾虑。change_trigger 写触发在先、各自反应在后。',
    '没说出口不能证明不知情。缺证的心理、代价和知情程度注明原文未明，表演推测须写明是假设及其依据。无依据不猜族裔。每人独立的 voice_id，voice_profile.timbre 仅写跨镜稳定的音色，禁用镜号，哭腔、停顿等临时变化交06。basis 标清声线、语速和措辞的原文依据或创作提案，不替无声者加台词。'
  ].join(''),
  '04':'本批每个场景第一镜在 spatial_lock 提交完整 layout 和本镜 view，即使单人也须列出所有出镜者的 world_mark 和坐标，只有一个人时也要交。后镜可用 spatial_lock.layout_ref 引用本批同场首镜 shot_id，省略 layout，仍填本镜 view 和 positions。镜头切换不能增删固定地标。shot_size_intent 只填单个明确景别（如特写），构图、必入画主体和理由另列，勿拼接进景别。每镜先定 shot_size_intent、相对地标的 camera_anchor 与 camera_facing，交给05设计焦距、焦点和运动。每镜一行；凡需跟踪遮罩、后期叠字或屏幕替换，按本镜可见区间在 post_masks 列对象 target、asset_id、跟踪区域 region、动作 action、text、镜内秒数 start_sec 与 end_sec，区分叠加和独立字卡。按本次镜号与时长，dialogue 是原句字符串，无则空串。每项用短句说明上镜触发、人物此刻想办的事、观众何时看到何事、听者反应、动作落点、现场声与剪辑点。背景参考不等于换场；挂图不等于人都在画内。逐件核对双手占用、接稳后松手、再次使用前如何放置。spatial_lock 按空间约定，match_in/out 记录可见起落变化；不复抄整套动作或资产表。分批仅交shots，不交全局导演阐述。短窗眨眼、抬头与开口同步；在edit_cue注明试读风险，按前后镜号提出画外音或后配可用的声先入、声延续及余量，不能挤占下句、重复念、截字、加速、擅改画内口型或时码。',
  '05':'继承04的机位朝向和景别，shot_size 逐字沿用 shot_size_intent，不能增删描述。静机 camera_motion 仅填 primary 为固定，不输出空的运动子字段。不复写空间锁。胶片格式不能替代焦距，不重复动作和剧情，禁止备选方案。',
  '06':'每位画内人物各一行，逐镜覆盖character_ids，画外者明确标画外，不补其可见动作。禁止用斜杠、顿号或合并ID。无对白人物不跟读；按台词触发与局部时间写听者从何处看向何处、接触点及停止姿态。vocal_direction只写本镜情绪、语调、轻重和节奏，不引述原话、不写镜号、不重复03常态音色；时间轴和动作不再复述台词。空镜只记录必要可见动作，不新增人物。',
  '07':'每位角色一份中英白底三视图，正、侧、背等比例；只填已有生物事实，文化服饰与族裔分离。无人物时 character_visual_assets 交空数组。',
  '08':'每场一份中英无人场景三视图（正、左、右），明确地标、方向和光源。平开门逐扇继承04的 id、active_leaf、hinge_side、swing。',
  '09':'服装必须有非空且唯一的 costume_id。同一角色多套时 applicable_blocks 必须按 01 的 scene_block_id 逐套互斥列明，不能用 scene_id 或镜号。单套全程沿用填空数组。道具必须有非空且唯一的 prop_id。逐件给出中英白底道具三视图（正、侧、背）。时间线只写初态和发生变化的真实 shot_id，交接先接稳再松，未见数量不臆造，无对应项用空数组。',
  '10':'同一个 shot_id 只交一个 image_tasks 对象，一套 reference_slots。参考视频或多图参考只设计一张起幅关键帧 I2V_KEYFRAME，落幅仅供连续性检查，禁止另列尾帧任务或把两个时刻画在一起。保留摄影表焦距、机位和清晰范围。逐字保留色温、反差、光质和阴影。每镜一行，reference_slots 按本镜 refs 与 visual_specs 原序继承变体图 ID 与序号。parentId、componentIds 不是替代ID。复用只写本镜用法，不复抄资产主档、对白和动作时间轴。reference_slots 每项必填 asset_id 和 purpose。人物身份用 identity，场景布局用 scene，道具形态用 prop。仅画风 style、仅构图 composition、仅动作 action、仅机位 camera、前后衔接 continuity。按本镜真实用途选一项，不新增槽位。变体注明state_source；无参考填[]。',
  '11':'摄影设计由05在分镜阶段锁定，按其焦点和起落幅写表演，缺项退05，禁止临时选择焦距或改变运镜。每镜一行，asset_refs 原序照抄10号 reference_slots 的 asset_id；dialogue 仅填本片逐字原话，无则空串。动作三段各一句：起势→一个主变化与可见听者反应→落点。用目光、手位和节奏承接情绪，不切镜、不写心理解释、不重复演同一动作。',
  '12':'确认摄影表与正文逐镜一致，包括机位朝向、景别、焦距光圈、构图、焦点景深、光源色温、运镜速度路径和起落幅。逐镜比对 final_segments 的实际 compiled_prompt、reference_list 与原文和接点。每镜 prompt_quote 从本镜正文逐字引用至少8字，或原样复制 prompt_fingerprint；context_compared 含本镜及存在的实际前镜ID。无冲突时两数组为空。区分硬冲突和试读估算。若唯一疑点是自然语速估时偏紧，且无实测截词或必然冲突依据，只在 issues 记录 C 级试读建议，不能据此判定必须返工。已确认超窗、动作与口型不可兼容、对白缺失仍须退回并引用证据。APPROVED仅代表语义认可，非人工审批。退回时 issues 含 severity(A/B/C/D)、location、problem、evidence、suggestion、responsible_agent；一处缺陷只写一次，不在rework_tasks复述。',
}
export const autoCrewFields=id=>Object.keys(delivery[id] || {})
// A silent block has no spoken anchor. Preserve the grouping chosen by
// the previous writer, including scenes that span several source events.
// Projection uses the assembled screenplay's indices, never those of
// a one-scene response. The writer's original event order stays locked.
export function sceneReviewPermission(draft,ids,path){
  if(!ids?.length)return true
  const [root,index,field]=path
  return root==='scene_blocks' && Number.isInteger(index) && path.length>=3 &&
    !['scene_block_id','event_ids'].includes(field) &&
    ids.includes(draft.scene_blocks[index]?.scene_block_id)
}

export function sceneRepairBrief(previous,lockEvents=false,writableScenes){
  const {turns}=writerIdentity()
  const rows=(previous?.scene_blocks||[]).map(b=>[b.scene_block_id,...(lockEvents?[b.event_ids]:[]),turns(b.action_and_dialogue)])
  const fields=lockEvents?'scene_block_id、event_ids、发言表':'scene_block_id、发言表'
  const events=lockEvents?'无声场也按下表原场号交付，逐场照录完整 event_ids，不得拆场、合场或用场内某个事件号另编场号。':''
  const scope=lockEvents && writableScenes?.length?'\n本次仅可修改 '+writableScenes.join('、')+'。只返回这些完整原场，其他场由程序继承。以下是待修场的当前版本，保留与意见无关的已审修改。'+
    JSON.stringify(previous.scene_blocks.filter(b=>writableScenes.includes(b.scene_block_id))):''
  return '\n原场号和发言顺序锁定，片号不是场号。只交受影响的完整原场。返工意见不得重排、增删或改写对白和说话人，只校正意见指明的动作、反应时机或 prop_states 道具衔接，场内人物及原始事件不变。同步表演写入发言 emotion_cue，仅整句结束后的独立反应标 after_dialogue_id。无法兼容请列 unresolved_issues。'+
    events+'原场表各列为 '+fields+'。发言表每行是说话人、原话、是否画外。'+JSON.stringify(rows)+scope
}
// For a targeted literary repair, scene IDs can be localized. Match by the
// complete spoken sequence (never fuzzy text or array position alone).
export function mergeSceneDraft(previous,patch,characters,lockEvents=false,writableScenes){
  const before=previous?.scene_blocks,after=patch?.scene_blocks
  if(!Array.isArray(before)||!before.length)return patch
  const reject=(message,reason='speech')=>{throw Object.assign(new Error(message+'，保留上一版'),{code:'SCENE_MISMATCH',reason})}
  if(!Array.isArray(after)||!after.length)reject('返工未交付分场','missing_blocks')
  const {turns}=writerIdentity(characters)
  const turnsOf=b=>{
    const rows=turns(b?.action_and_dialogue)
    if(rows.some(([id])=>id===null))reject('发言人重名，须按登记编号唯一定位')
    return rows
  }
  if(lockEvents){
    const originals=new Map(before.map(b=>[b.scene_block_id,b]))
    const seen=new Set()
    const reference=b=>JSON.stringify([b.scene_block_id,b.event_ids]).slice(0,600)
    for(const [i,row] of after.entries()){
      const label='返修第'+(i+1)+'块'
      const old=originals.get(row?.scene_block_id)
      if(!old){
        const ids=row?.event_ids
        const found=Array.isArray(ids)&&ids.length?before.filter(b=>JSON.stringify(b.event_ids)===JSON.stringify(ids)):[]
        const tip=found.length===1?'请按原场表重交 '+reference(found[0]):'请按原场表核对完整 event_ids 与场号'
        reject(label+'场号未登记，'+tip,'unknown_scene')
      }
      if(seen.has(old))reject(label+'重复交付，请合成一个完整原场 '+reference(old),'duplicate_scene')
      seen.add(old)
      if(JSON.stringify(row.event_ids)!==JSON.stringify(old.event_ids))
        reject(label+'事件范围或次序不符，请按原场重交 '+reference(old),'scene_events')
      if(after.length>=before.length && old!==before[i])reject(label+'整稿场序不符，应为 '+reference(before[i]),'scene_order')
    }
  }
  if(lockEvents && writableScenes?.length){
    // Validate even an over-broad response before retaining only the
    // commissioned scenes. Never trust the patch's own patched_scenes.
    const touched=new Set(writableScenes)
    const selected=after.filter(b=>touched.has(b.scene_block_id))
    if(selected.length!==touched.size)reject('必须交齐指定原场 '+writableScenes.join('、'),'missing_target')
    if(selected.length<before.length){
      return mergeSceneDraft(previous,{...patch,scene_blocks:selected},characters,true)
    }
  }
  if(after.length>=before.length){
    if(JSON.stringify(before.flatMap(turnsOf))!==JSON.stringify(after.flatMap(turnsOf)))reject('整稿发言、说话人或顺序改变')
    return patch
  }
  const key=b=>JSON.stringify(turnsOf(b))
  const seen=new Set(),rows=before.slice()
  for(const b of after){
    const matches=before.filter(old=>key(old)===key(b))
    const named=b.scene_block_id && before.some(old=>old.scene_block_id===b.scene_block_id)
    const candidates=named?matches.filter(old=>old.scene_block_id===b.scene_block_id):key(b)==='[]'?[]:matches
    const idx=before.indexOf(candidates[0])
    if(!matches.length){
      const unordered=row=>JSON.stringify(turnsOf(row).map(pair=>JSON.stringify(pair)).sort())
      const same=before.filter(row=>unordered(row)===unordered(b))
      if(same.length===1)reject(`发言顺序改变，请按原场逐句交付 ${JSON.stringify([same[0].scene_block_id,turnsOf(same[0])]).slice(0,1200)}`)
    }
    if(candidates.length!==1 || seen.has(idx))reject('局部剧本无法按发言和说话人唯一定位，请沿用原场号和完整发言')
    rows[idx]={...b,scene_block_id:before[idx].scene_block_id};seen.add(idx)
  }
  return {...patch,title:previous.title||patch.title,logline:previous.logline||patch.logline,scene_blocks:rows,patched_scenes:[...seen].map(i=>rows[i].scene_block_id)}
}
export function autoCrewSchema(id){
  if(!delivery[id]) throw new Error(`未定义岗位交付：${id}`)
  return [JSON.stringify({status:'REVIEW',...delivery[id],unresolved_issues:[]}),guidance[id],firstCheck[id],readingCheck[id]].filter(Boolean).join('\n')
}
const readingCheck={
  '01':'以分场正文或原镜台词栏为唯一对白源。核对联合读稿的伏笔与修复约束，不把创作分析、引语示例、原片错误、画内文字写成新剧情或发言。',
  '02':'对照原文证据与联合读稿逐次检查发言、声源和无声反应；分清原片观察与二次创作的修复约定。若仅读到索引，不声称看过成片。',
  '03':'分清画内人物、画外发声者、仅被提及者与影像中的人物。照片、画作中的形象是道具内容，不新增演员、声纹或出场；同一人不同年龄的影像不生成第二个发声身份。',
  '04':'对照本镜证据，先判断此刻观众可见什么；不要因读到后段真相就提前露出关键物件。画外发声不等于入画，照片内的人不是现场站位。',
  '05':'原镜注明的焦距、焦点与观察角度优先，胶片质感不是镜头焦距；仅见局部时不要求整张脸。镜内画作或相片不单独配演员。',
  '06':'画外音只做声线和气口，听者可有反应但不对口型；跨镜尾音不重念。表演栏中的示例词不能新增发言。',
  '07':'角色以登记表为准；照片、画作或回忆文字中的形象交道具岗位，不因素材参考新增真人。',
  '08':'同一地点多个视角共用地标与方向；空间图中可保留已登记的照片与绘画，禁止让画中人实体化。',
  '09':'画中、相片中的人物只作为物件内容。以联合读稿修复约束维护持物、存放、服饰和外观，不照搬已指出的穿帮。',
  '10':'画内影像按物件或场景细节绑定，不用真人立绘替换；只使用当前时点已经出现的状态。',
  '11':'原镜的剪辑说明和背景分析不能成为拍摄动作；保留实际机位、表演和声源，不让仅在照片或画中出现的人走出画面。',
  '12':'对照本镜原始证据与联合读稿，核验画内外身份、揭示时机和物件状态。以本片实际分配对比，不强求把相邻镜台词补回。',
}
const firstCheck={
  '04':'首镜建轴；同场match逐字承接收幅，反打不自动换A/B。越轴必须reestablish，非match写可见过渡transition_reason。只在实际操作门时锁门扇，不从静态门景猜开向。逐镜核对发言人：on_screen不可标offscreen，画外发声不等于露脸。全场角色不等于本镜入画名单；画外站位、听者和视线目标不自动列入reference_ids，只引用本片refs，保留变体ID。腾手和再次持物须给有据可查的接点。双手分持逐物登记 asymmetry，absent 只填对侧没有的物件名。持物不变逐字沿用 feature 和 absent。实际换手在本项 change_evidence 引用 action 中单个动作分句。',
  '05':'按04画内边界取景，绝不能同时写后景有人和人物不入画。机位所在侧不等于朝向。必入画只列明确可见物；不在身上不等于不入画，物在旁边也不等于必须入画。对焦点与清晰范围须可同时成立。',
  '07':'角色与衣着只做基准图，临时状态分列；不为每个镜头再设计基础外观。',
  '08':'地标只锁固定场地和门扇，不把某镜临时道具位置、人物是否背负或是否入画写成全场禁令。逐镜比对04的axis_id、camera_side和camera_anchor；不能按朝向反推机位侧，矛盾须列镜号和证据。',
  '09':'每件物品逐次校验谁持有、交接双方、何时腾手、下一次出现位置；分清物件归属、背负、放置与出画，未见放下或取回依据须明列前后镜号及缺口，不补造交接。英文描述只允许实物印字使用原语言引号。',
  '10':'先对照04画内可见性。候选参考不等于必须露脸；角色在画外时不得强制其入画。',
  '11':'摄影参数、正式对白与音效由编译器独立绑定，不写入动作三段。camera_intent 和 performance_intent 只填短意图，不抄整表、不说“同上”。',
  '12':'字段、计数、时码、参数格式归程序，禁止重做机械校验。画内外和空间接点归04，可视性归05，表演归06，场景归08，物件状态归09，选图归10，仅表达歧义归11。唯一责任岗只填01至11，不可填12或多岗。'
}
export const reverseReview='【成文反查】把候选当作唯一可见成片说明，先核对谁做、对谁做、谁说、谁听、谁发生变化；再从当事人当时知道的事实、目标和顾虑，核对称谓、语气、动作、表情是否成立。最后从观众视角反查场景、影调、景别和运镜是否看得清关键反应、保留揭示时机。允许言行有意反差；没有证据的心理解释不作事实，不以偏好改台词。只报可定位的结论、依据与最小修复，禁止把分析写进投喂正文。'
export function sceneEvidence(shot={}) {
  const fields=['script_anchor','narrative_purpose','emotion','emotion_from','emotion_to','trigger','goal','reaction','info_change','relation_change','blocking_summary','language_reason']
  return Object.fromEntries(fields.filter(k=>typeof shot[k]==='string' && shot[k].trim()).map(k=>[k,shot[k].slice(0,400)]))
}

// Some providers wrap the payload with the human-readable contract title.
// Unwrap only an exact title, never infer a field from arbitrary nested data.
export function unwrapDelivery(role,data) {
  const title=role?.output
  if(typeof title!=='string' || !Object.hasOwn(data,title))return data
  const inner=data[title]
  if(!inner || typeof inner!=='object' || Array.isArray(inner))return data
  const primary={'01':'scene_blocks','02':'overall_score','03':'characters','04':'shots','05':'shot_camera_specs','06':'shot_performances','07':'character_visual_assets','08':'scenes','09':'props','10':'image_tasks','11':'shots','12':'reviews'}[role.id]
  if(!primary || !Object.hasOwn(inner,primary))return data
  const result={...data}
  for(const [k,v] of Object.entries(inner)) {
    if(['__proto__','constructor','prototype','status','version','project_id','updated_at','audit_status','gate_reason','source_ids','source_field_refs'].includes(k) || k.startsWith('production_constraint_'))continue
    if(Array.isArray(data[k]) && Array.isArray(v) && ['unresolved_issues','open_questions','issues','findings','rework_tasks'].includes(k)) {
      result[k]=[...new Map([...data[k],...v].map(x=>[JSON.stringify(x),x])).values()];continue
    }
    if(k===primary && Array.isArray(data[k]) && Array.isArray(v) && [...data[k],...v].every(x=>typeof x?.shot_id==='string' && x.shot_id)) {
      const rows=new Map()
      for(const row of [...data[k],...v]) {
        const id=JSON.stringify([row.shot_id,row.character_id,row.asset_id])
        if(rows.has(id) && JSON.stringify(rows.get(id))!==JSON.stringify(row))throw new Error(`岗位 ${role.id} ${row.shot_id} 同版返回冲突，需返工`)
        rows.set(id,row)
      }
      result[k]=[...rows.values()];continue
    }
    if(Object.hasOwn(data,k) && JSON.stringify(data[k])!==JSON.stringify(v))throw new Error(`岗位 ${role.id} 顶层与内层 ${k} 不一致，需返工`)
    result[k]=v
  }
  delete result[title]
  return result
}
