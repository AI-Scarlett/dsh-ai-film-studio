/**
 * Shot-language knowledge base.
 *
 * The System tab presents this library; the prompt engine actually calls it.
 * A genre gives a *baseline* visual grammar, the emotion map gives an override,
 * and the scene/light/colour hints give the physical context. The director must
 * still choose each shot from story + character + emotion, never from a fixed
 * genre template.
 */

export const GENRE_PROFILES = [
  { id: "urban_romance", name: "都市情感 / 霸总爱情", drive: "情绪", core: "爱情/阶层/误会/占有欲/身份反差", visual: "高级感/距离感/人物压迫感", scenes: "豪宅/办公室/酒店/餐厅", sizes: "中近景/特写", angles: "低机位/平视", moves: "缓推/跟拍", comp: "中心/对称", lighting: "柔主光+轮廓光，中高反差", palette: "暖金/中性白/深蓝", editing: "中慢速建立权力关系，关键台词用特写和反应", aliases: ["03_melodrama_romance", "都市情感", "霸总", "爱情"] },
  { id: "palace_intrigue", name: "古装权谋 / 宫斗", drive: "权力", core: "权力/阴谋/等级/背叛/博弈", visual: "秩序/纵深/对称/威严", scenes: "皇宫/朝堂/庭院/密室", sizes: "中景/全景", angles: "平视/俯拍", moves: "缓摇/横移", comp: "对称/纵深", lighting: "暖烛台+大面积暗部留白", palette: "墨青/黛石灰/暗金", editing: "克制、稳定，用站位、视线和空间距离表现权力", aliases: ["古装", "权谋", "宫斗"] },
  { id: "wuxia", name: "武侠 / 江湖", drive: "恩怨", core: "恩怨/复仇/门派/侠义/决斗", visual: "动态/力量/速度/空间感", scenes: "山崖/竹林/客栈/古镇", sizes: "全景/中景", angles: "低机位/侧拍", moves: "跟拍/环绕", comp: "对角线", lighting: "自然硬光/侧逆光，强调轮廓", palette: "墨绿/土黄/冷灰", editing: "动作方向、人物位置和身体连续性必须明确", aliases: ["08_martial_action", "武侠", "江湖", "动作"] },
  { id: "xianxia", name: "仙侠 / 玄幻", drive: "宿命", core: "修炼/飞升/宿命/神魔/力量觉醒", visual: "宏大/空灵/奇幻/超现实", scenes: "仙山/宗门/秘境/天宫", sizes: "大远景/全景", angles: "仰拍/俯拍", moves: "升降/环绕", comp: "留白/纵深", lighting: "体积光/逆光/柔雾", palette: "青白/淡金/雾蓝", editing: "仪式感、留白，奇观镜头给足呼吸", aliases: ["仙侠", "玄幻", "修仙"] },
  { id: "revenge", name: "复仇 / 逆袭", drive: "爽点", core: "羞辱/反击/翻盘/身份揭露", visual: "强对比/强势构图/戏剧性", scenes: "宴会厅/会议室/豪宅/法庭", sizes: "特写/中近景", angles: "低机位/平视", moves: "推进/拉远", comp: "中心/对峙", lighting: "高反差、硬光切脸", palette: "黑红/冷金", editing: "先压抑、再爆发，反转点用反应镜头强化", aliases: ["02_revenge_slap", "复仇", "逆袭", "打脸"] },
  { id: "suspense", name: "悬疑 / 推理 / 犯罪", drive: "未知", core: "线索/谜团/真相/反转/追踪", visual: "阴影/遮挡/未知/压迫", scenes: "案发现场/地下室/走廊/审讯室", sizes: "特写/中景", angles: "俯拍/侧拍", moves: "缓推/横移", comp: "遮挡/负空间", lighting: "低调光/单侧硬光/大面积阴影", palette: "冷蓝/青灰/黑", editing: "信息逐步释放，避免过早暴露关键人物和线索", aliases: ["06_suspense_horror", "悬疑", "推理", "犯罪"] },
  { id: "horror", name: "恐怖 / 灵异", drive: "恐惧", core: "未知/惊吓/心理恐惧/超自然", visual: "低照度/留白/阴影/异常空间", scenes: "老宅/医院/废弃建筑/地下", sizes: "大远景/特写", angles: "主观/低机位", moves: "缓推/固定", comp: "留白/遮挡", lighting: "低照度、局部硬光、异常色温", palette: "青绿/黑/惨白", editing: "长停顿+突然切镜，先安静后惊吓", aliases: ["恐怖", "灵异", "惊悚"] },
  { id: "family", name: "家庭伦理 / 婚姻情感", drive: "亲情", core: "亲情/婚姻/冲突/代际关系", visual: "生活化/情绪特写/真实感", scenes: "客厅/卧室/医院/餐桌", sizes: "中景/近景", angles: "平视/过肩", moves: "轻微推拉", comp: "三分法", lighting: "自然窗光/实用光源", palette: "低饱和暖灰", editing: "以表演和反应为主，镜头运动克制", aliases: ["01_family_ethics", "家庭", "婚姻", "伦理"] },
  { id: "rural", name: "乡村 / 现实生活", drive: "生活", core: "生活/奋斗/亲情/乡土/人情", visual: "自然光/纪实感/环境叙事", scenes: "村庄/田地/农舍/集市", sizes: "全景/中景", angles: "平视", moves: "跟拍/摇镜", comp: "纪实/自然", lighting: "自然光、窗光、黄昏侧光", palette: "土黄/灰绿/暖褐", editing: "慢节奏、环境叙事，保留生活声", aliases: ["乡村", "现实", "年代"] },
  { id: "time_travel", name: "穿越 / 重生", drive: "命运", core: "时空错位/改变命运/先知优势", visual: "时空对比/视觉转场/身份反差", scenes: "现代都市/古代街道/宫殿", sizes: "中景/特写", angles: "主观/仰拍", moves: "环绕/推进", comp: "时空对比", lighting: "两个时空做冷暖/明暗区分", palette: "冷现代/暖古代", editing: "用匹配剪辑、叠化、闪白做时空切换", aliases: ["穿越", "重生"] },
  { id: "scifi", name: "科幻 / 末日 / 未来", drive: "生存", core: "科技/灾难/生存/文明冲突", visual: "冷色调/机械感/空间尺度", scenes: "实验室/废墟/未来城市/基地", sizes: "大远景/全景", angles: "低机位/俯拍", moves: "升降/跟拍", comp: "几何/纵深", lighting: "冷色硬光、霓虹、体积雾", palette: "银灰/冷蓝/荧光", editing: "空间尺度+快速信息剪辑", aliases: ["05_scifi_cyberpunk", "科幻", "末日", "未来"] },
  { id: "workplace", name: "职场 / 商战", drive: "利益", core: "竞争/利益/权力/谈判/逆袭", visual: "理性/秩序/构图对峙", scenes: "会议室/办公室/金融机构", sizes: "中景/中近景", angles: "平视/低机位", moves: "缓推/横移", comp: "对称/对峙", lighting: "冷白顶光+玻璃反射", palette: "冷灰/蓝/白", editing: "对话节奏快，谈判用正反打和反应镜头", aliases: ["职场", "商战"] },
  { id: "youth", name: "青春 / 校园 / 成长", drive: "成长", core: "青春/友情/爱情/成长/遗憾", visual: "明亮/柔和/自然/轻盈", scenes: "教室/操场/天台/校园", sizes: "中景/近景", angles: "平视", moves: "跟拍/轻摇", comp: "三分法/留白", lighting: "高调光、自然窗光、柔光", palette: "柔和粉/浅蓝/米白", editing: "轻快、留白，情绪用反应镜头", aliases: ["04_youth_healing", "青春", "校园", "成长"] },
  { id: "comedy", name: "喜剧 / 搞笑 / 荒诞", drive: "误会", core: "误会/反差/夸张/包袱/反转", visual: "节奏感/反应镜头/喜剧停顿", scenes: "家庭/办公室/街道/餐馆", sizes: "中景/特写", angles: "平视", moves: "固定/快速摇", comp: "中心/反差", lighting: "高调、均匀、少阴影", palette: "高饱和/明亮", editing: "反应镜头+停顿，包袱落在剪辑点", aliases: ["07_comedy_absurd", "喜剧", "搞笑"] },
  { id: "war", name: "战争 / 军事 / 谍战", drive: "任务", core: "战争/牺牲/任务/信仰/潜伏", visual: "纪实/紧张/空间调度/动态", scenes: "战场/指挥部/街巷/交通站", sizes: "全景/中景", angles: "低机位/主观", moves: "手持/跟拍", comp: "不规则/纵深", lighting: "硬光、烟尘、低照度", palette: "土黄/军绿/冷灰", editing: "手持+短镜头，空间方向必须清晰", aliases: ["04_republic_retro", "战争", "谍战", "军事"] },
  { id: "medical", name: "医疗 / 医患 / 救援", drive: "生命", core: "生命/救治/抉择/责任/情感", visual: "真实/紧迫/细节/情绪", scenes: "手术室/急诊室/病房/走廊", sizes: "近景/特写", angles: "平视/俯拍", moves: "跟拍/快速推进", comp: "细节/对角线", lighting: "冷白无影灯+局部暖光", palette: "冷白/青绿/血色点缀", editing: "快节奏+细节特写，抢救段落加速", aliases: ["医疗", "救援", "医患"] },
  { id: "crime", name: "刑侦 / 警匪", drive: "正义", core: "追捕/调查/对抗/证据/正义", visual: "手持/跟拍/冷峻/紧张", scenes: "警局/审讯室/街道/仓库", sizes: "中景/特写", angles: "平视/低机位", moves: "手持/跟拍", comp: "遮挡/纵深", lighting: "冷硬顶光/低照度", palette: "冷蓝/灰/黑", editing: "证据链剪辑，审讯用正反打逼近", aliases: ["刑侦", "警匪", "犯罪"] },
  { id: "myth", name: "神话 / 民俗 / 志怪", drive: "因果", core: "神灵/妖怪/民俗/禁忌/因果", visual: "神秘/仪式感/奇观/传统美学", scenes: "古村/祠堂/祭坛/山林", sizes: "大远景/特写", angles: "仰拍/俯拍", moves: "缓摇/升降", comp: "对称/留白", lighting: "烛火/月光/体积雾", palette: "暗金/朱红/墨黑", editing: "仪式感、长停顿、奇观给足", aliases: ["神话", "民俗", "志怪"] },
  { id: "clan", name: "豪门 / 家族 / 继承", drive: "血缘", core: "继承权/家族秘密/利益/血缘", visual: "空间等级/人物对峙/精致华丽", scenes: "庄园/家族会议厅/宴会厅", sizes: "全景/中近景", angles: "平视/低机位", moves: "缓推/横移", comp: "对称/空间分层", lighting: "暖金吊灯+深色背景", palette: "暖金/深棕/墨绿", editing: "空间分层+对峙剪辑，台词落点给反应", aliases: ["豪门", "家族", "继承"] },
  { id: "survival", name: "无限流 / 生存游戏 / 惊悚冒险", drive: "规则", core: "规则/闯关/生存/团队/未知", visual: "空间压迫/快速剪辑/悬念", scenes: "密闭空间/迷宫/废弃学校/实验室", sizes: "全景/特写", angles: "主观/俯拍", moves: "手持/快速跟拍", comp: "框架/纵深", lighting: "低照度/局部强光/冷色", palette: "冷绿/铁灰/警示红", editing: "规则信息+快速闯关剪辑，危险点用短镜头", aliases: ["无限流", "生存", "惊悚"] },
  // The three existing rule genres that are not in the 20 reference list need
  // their own visual profiles; otherwise they would silently fall back to neutral.
  { id: "inspiring_craft", name: "正能量励志 / 非遗匠人", drive: "成长", core: "手艺/传承/困境/坚持/被看见", visual: "真实/手作/温度/细节", scenes: "工坊/老屋/集市/展馆", sizes: "中景/近景/手部特写", angles: "平视/侧面", moves: "固定/缓推/跟拍", comp: "中心/三分/细节", lighting: "自然窗光+实用灯，肤色自然", palette: "木色/暖褐/土黄", editing: "慢工细节，动作完整，收在成品", aliases: ["05_inspiring_craft", "励志", "匠人", "非遗", "手作"] },
  { id: "commercial", name: "商业种草 / 产品叙事", drive: "转化", core: "痛点/卖点/对比/使用场景/信任", visual: "干净/高光/质感/有序", scenes: "棚拍/居家/店铺/户外使用场景", sizes: "近景/特写/中景", angles: "平视/俯拍/微距", moves: "固定/缓推/环绕", comp: "中心/三分/留白", lighting: "高调柔光+产品轮廓光", palette: "品牌色/白/金属", editing: "痛点开场→演示→对比→行动号召", aliases: ["09_commercial_pitch", "商业", "种草", "产品", "广告"] },
  { id: "explainer", name: "知识科普 / 商业拆解", drive: "理解", core: "概念/因果/步骤/数据/结论", visual: "清晰/理性/信息图/层级", scenes: "讲解台/屏幕/图表/实拍示例", sizes: "中景/近景/信息图", angles: "平视", moves: "固定/缓推", comp: "中心/三分/信息层级", lighting: "均匀柔光，低干扰", palette: "蓝白/中性灰", editing: "问题→拆解→示例→总结，信息节奏清楚", aliases: ["10_knowledge_explainer", "科普", "知识", "拆解", "讲解"] },
]

/**
 * What each genre actually tells as a *story* — not just how it is shot.
 * The System tab is a learning surface, and 04/11 use this to keep the visual
 * grammar tied to the drama rather than decorative camera labels.
 */
export const GENRE_STORIES = {
  urban_romance: {
    story: "普通女孩/男孩撞进权力与财富的上层关系，先被轻视、误会或当成工具，在爱情与阶层差距里反复拉扯，最后靠真相、选择或一次公开反击赢得平等。",
    conflict: "爱与尊严 vs 阶层、身份、控制欲；误会和秘密不断把两个人推开。",
    audience: "想看高浓度情绪、身份反差、暧昧拉扯和“被坚定选择”的观众。",
  },
  palace_intrigue: {
    story: "朝堂或后宫里，各方围绕皇权、继承、家族存亡结盟又背叛；主角从棋子变成执棋人，每一次站队都有人掉脑袋。",
    conflict: "权力与生存 vs 忠诚、亲情、爱情；信息差和站队决定生死。",
    audience: "喜欢权谋博弈、群像、台词交锋和“每一步都在算计”的观众。",
  },
  wuxia: {
    story: "江湖恩怨、师门血仇或一场必须赴的决斗，把主角推进“报恩/复仇/守义”的选择；武打是人物关系的延伸。",
    conflict: "个人情义 vs 门派/江湖规矩；旧仇与新一代的立场冲突。",
    audience: "喜欢动作、侠义、师徒兄弟情和硬桥硬马对决的观众。",
  },
  xianxia: {
    story: "小人物在宗门/仙门中修炼、觉醒，被宿命、神魔或前世因果推着走；力量越强，选择越残酷。",
    conflict: "逆天改命 vs 天道/宿命；个人情感 vs 苍生与门派。",
    audience: "喜欢宏大世界观、修炼升级、宿命虐恋和奇观场面的观众。",
  },
  revenge: {
    story: "主角先被当众羞辱、夺走一切或踩到谷底，随后用隐藏身份、能力或证据一步步反击，让施害者当众付出代价。",
    conflict: "被压迫者 vs 权力/资本/伪善者；隐忍与爆发、证据与反咬。",
    audience: "想看强爽点、打脸、身份揭露和情绪释放的观众。",
  },
  suspense: {
    story: "一个谜团、失踪案或异常规则出现，主角在信息不全的情况下追查；每揭开一层，危险就逼近一步。",
    conflict: "真相 vs 谎言/权力；调查者 vs 看不见的对手；信息差制造恐惧。",
    audience: "喜欢推理、反转、细节伏笔和“直到最后一刻才明白”的观众。",
  },
  horror: {
    story: "老宅、医院、民俗禁忌或异常空间里，某些东西不该被看见/打开；主角越靠近真相，越发现自己也在规则里。",
    conflict: "活人 vs 超自然/禁忌；理智 vs 恐惧；过去造的孽回来索命。",
    audience: "喜欢心理恐惧、民俗怪谈、低照度压迫和突然惊吓的观众。",
  },
  family: {
    story: "一个家庭在婚姻、育儿、养老、代际观念里积累的矛盾，被一件事引爆；每个人都有自己的委屈和不得已。",
    conflict: "亲情 vs 利益/面子；代际观念冲突；隐忍与爆发。",
    audience: "喜欢生活流、真实情绪、家庭争吵与和解的观众。",
  },
  rural: {
    story: "村庄/土地/返乡生活里，普通人为了生计、亲情和尊严努力；环境本身就是人物命运的一部分。",
    conflict: "个人奋斗 vs 土地/传统/人情社会；城乡差距与返乡选择。",
    audience: "喜欢纪实感、乡土人情、慢火生活和真实质感的观众。",
  },
  time_travel: {
    story: "主角带着前世记忆/未来信息回到过去，试图改变命运、救回某个人或阻止一场灾难；每次改变都带来新的代价。",
    conflict: "改变命运 vs 历史惯性；先知优势 vs 新的未知；爱与牺牲。",
    audience: "喜欢重生复仇、命运改写、时空反差和“这次我不会再输”的观众。",
  },
  scifi: {
    story: "科技失控、末日灾难或文明冲突把人类逼到生存边缘；主角在资源、伦理和人性之间做选择。",
    conflict: "生存 vs 人性；科技 vs 伦理；个体 vs 系统/文明。",
    audience: "喜欢未来世界、灾难生存、科技伦理和冷峻空间尺度的观众。",
  },
  workplace: {
    story: "职场新人/中层在利益、权力、背锅与站队中求生，从被压榨到掌握规则，靠专业或一次关键谈判翻盘。",
    conflict: "专业与底线 vs 利益与权力；个人成长 vs 组织规则。",
    audience: "喜欢职场博弈、商战、逆袭和“说人话、办狠事”的观众。",
  },
  youth: {
    story: "校园/成长阶段的友情、暗恋、考试、家庭压力与遗憾；一件小事在青春里被放大成整个人生。",
    conflict: "自我认同 vs 家庭/同伴期待；喜欢与错过；成长必须付出的代价。",
    audience: "喜欢青春群像、治愈、遗憾美学和干净情绪的观众。",
  },
  comedy: {
    story: "一个误会、身份错位或过度自信的人，把简单事情越搞越乱；笑点来自反差、反应和节奏，而不是硬挠痒。",
    conflict: "人物自以为的聪明 vs 现实；误会不断升级；小人物对抗荒诞规则。",
    audience: "喜欢轻喜剧、反转、社死现场和密集包袱的观众。",
  },
  war: {
    story: "战争/潜伏/任务把普通人推上生死线；信仰、命令、战友与家人之间必须做选择，胜利往往带代价。",
    conflict: "任务 vs 人性；信仰 vs 生存；个人 vs 战争机器。",
    audience: "喜欢紧张任务、群像牺牲、谍战反转和硬核空间调度的观众。",
  },
  medical: {
    story: "急诊/手术/灾难救援中，医生在有限时间、有限资源和复杂人情里抢命；每一次选择都有人被放弃。",
    conflict: "救人 vs 规则/资源；职业理性 vs 个人情感；生命 vs 代价。",
    audience: "喜欢高密度生死抉择、专业细节和情绪释放的观众。",
  },
  crime: {
    story: "一桩案件牵出更大的网，警察/卧底/普通人沿着证据链追查；越接近真相，越发现身边人不可信。",
    conflict: "正义 vs 权力/犯罪；证据 vs 谎言；追捕者 vs 内鬼。",
    audience: "喜欢刑侦、追捕、证据链、审讯交锋和冷峻纪实的观众。",
  },
  myth: {
    story: "神灵、妖怪、民俗禁忌或祖辈因果进入普通人的生活；主角必须在敬畏、贪婪和守护之间选择。",
    conflict: "人 vs 神/妖/因果；传统禁忌 vs 现代欲望；守护 vs 献祭。",
    audience: "喜欢东方神秘、民俗仪式、志怪奇观和因果报应的观众。",
  },
  clan: {
    story: "豪门/家族围绕继承权、血缘秘密和利益展开明争暗斗；主角从被排斥到揭开身世或夺回位置。",
    conflict: "血缘/继承 vs 能力/选择；家族利益 vs 个人幸福；表面体面 vs 内里腐烂。",
    audience: "喜欢豪门恩怨、家族群像、身份揭露和高段位对峙的观众。",
  },
  survival: {
    story: "一群人被丢进规则怪谈/闯关游戏/密闭空间，必须破解规则、组队或背叛才能活；每轮都有新规则。",
    conflict: "生存 vs 规则；团队 vs 自保；已知规则 vs 规则被改写。",
    audience: "喜欢无限流、规则怪谈、闯关、群像博弈和高密度反转的观众。",
  },
  inspiring_craft: {
    story: "手艺人/普通匠人在生计、传承与时代变化之间坚持；一件作品从废料变成被看见的价值，人也重新被看见。",
    conflict: "手艺 vs 效率/资本；传承 vs 生存；被看见 vs 被淘汰。",
    audience: "喜欢真实手作、匠人精神、慢工细节和温暖励志的观众。",
  },
  commercial: {
    story: "从一个具体痛点/使用场景切入，展示产品如何解决问题；用对比、演示和真实反馈建立信任，最后给出行动理由。",
    conflict: "用户痛点 vs 旧方案；产品卖点 vs 怀疑；广告感 vs 真实感。",
    audience: "有明确购买/使用需求、想看真实演示和对比的观众。",
  },
  explainer: {
    story: "提出一个问题/概念，用案例、步骤、数据和图示拆开讲清；结尾给结论或可执行方法。",
    conflict: "复杂概念 vs 理解成本；错误认知 vs 事实；信息密度 vs 注意力。",
    audience: "想快速搞懂一件事、学会一个方法或判断一个观点的观众。",
  },
}

/**
 * Explicit existing-rule-genre → visual-profile map. The 10 rule genres are the
 * selectable production genres; these three extra profiles cover the rule
 * genres that are not in the 20-item reference list.
 */
export const RULE_GENRE_MAP = {
  "01_family_ethics": "family",
  "02_revenge_slap": "revenge",
  "03_melodrama_romance": "urban_romance",
  "04_youth_healing": "youth",
  "05_inspiring_craft": "inspiring_craft",
  "06_suspense_horror": "suspense",
  "07_comedy_absurd": "comedy",
  "08_martial_action": "wuxia",
  "09_commercial_pitch": "commercial",
  "10_knowledge_explainer": "explainer",
  "11_palace_intrigue": "palace_intrigue",
  "12_xianxia": "xianxia",
  "13_horror": "horror",
  "14_rural": "rural",
  "15_time_travel": "time_travel",
  "16_scifi": "scifi",
  "17_workplace": "workplace",
  "18_war": "war",
  "19_medical": "medical",
  "20_crime": "crime",
  "21_myth": "myth",
  "22_clan": "clan",
  "23_survival": "survival",
}

export const EMOTION_SHOT_MAP = [
  ["愤怒", "近景、低机位、快速推进"],
  ["悲伤", "特写、固定镜头、缓慢拉远"],
  ["恐惧", "主观镜头、遮挡、缓慢推进"],
  ["震惊", "特写、快速切镜、反应镜头"],
  ["暧昧", "近景、浅景深、缓慢横移"],
  ["威严", "低机位、中心构图、固定镜头"],
  ["孤独", "大远景、负空间、缓慢拉远"],
  ["紧张", "手持、快速跟拍、短镜头"],
  ["神秘", "逆光、剪影、遮挡构图"],
  ["爽感爆发", "低机位、快速推进、反应镜头"],
]

export const SHOT_LANGUAGE = {
  sizes: [["大远景 ELS", "宏大空间/环境/孤独"], ["远景 LS", "交代场景/人物位置"], ["全景 FS", "全身/动作/姿态"], ["中远景 MLS", "互动/调度/双人关系"], ["中景 MS", "对话/行为/日常"], ["中近景 MCU", "情绪/表情/肢体反应"], ["近景 CU", "情绪/眼神/台词重点"], ["特写 ECU", "眼睛/嘴唇/手指/关键细节"]],
  angles: [["平视", "客观/平等"], ["低机位", "威严/强势/压迫"], ["高机位", "弱势/孤独/被控制"], ["俯拍", "空间/渺小/秩序"], ["仰拍", "力量/震撼"], ["鸟瞰", "宏大/布局"], ["荷兰角", "混乱/不安"], ["过肩", "对话/对峙"], ["主观 POV", "代入/恐惧"], ["侧面", "冷静/疏离"], ["背面", "神秘/未知"]],
  moves: [["固定", "稳定/克制/AI 最稳"], ["推进", "情绪/发现真相"], ["拉远", "孤独/揭示环境"], ["横移", "空间/跟随/揭示"], ["摇镜", "观察/寻找/连接"], ["升降", "高度/仪式/宏观"], ["手持", "真实/紧张/纪实"], ["跟拍", "追逐/动作/移动"], ["环绕", "关系/张力/AI 风险"], ["变焦", "强调/压迫/发现"]],
  comps: [["三分法", "自然/平衡"], ["中心", "主角/权威"], ["对称", "权力/秩序/仪式"], ["框架", "囚禁/偷窥"], ["引导线", "视线/纵深"], ["对角线", "动态/冲突"], ["三角形", "关系/稳定"], ["负空间", "孤独/压抑"], ["前景遮挡", "偷窥/悬疑"], ["深度分层", "空间/层次"], ["留白", "情绪/意境"]],
  transitions: [["硬切", "普通叙事"], ["匹配剪辑", "动作/构图/时空关联"], ["跳切", "时间压缩/节奏"], ["交叉剪辑", "双线同步"], ["叠化", "回忆/时空转换"], ["闪白/闪黑", "冲击/记忆"], ["声音桥接", "场景衔接"]],
}

export const STYLE_HINTS = {
  "01_modern_urban": "现代都市/当代现实：落地窗、玻璃幕墙、冷灰石材，高位柔光+窗侧冷色轮廓，冷灰/珍珠白/墨蓝，干净锐利",
  "02_rural_nostalgia": "乡土纪实/年代怀旧：土坯墙、木门框、暖黄白炽灯，午后斜阳直射，土黄/赭红/灰绿，颗粒感",
  "03_ancient_chinese": "古风雅致/宫廷仙侠：木雕窗棂、素色屏风、黄铜烛台，暖烛光+大面积暗部，墨青/黛石灰/暗金",
  "04_republic_retro": "民国谍战/老上海：水磨石、铁艺门、霓虹招牌，单侧硬光切脸，墨绿/酒红/旧金，高反差",
  "05_scifi_cyberpunk": "硬核科幻/赛博朋克：金属、霓虹、雾，冷色硬光+荧光，银灰/冷蓝/荧光色，几何纵深",
  "06_commercial_studio": "商业高定棚拍：干净背景、精准布光、产品高光，中心构图，质感优先",
  "07_culinary_warm": "深夜美食暖调：暖色实用光源、蒸汽、浅景深，食物高光",
  "08_travel_cinematic": "文旅风光大片：大远景、自然光、黄金时刻，环境叙事",
  "09_anime_2d": "2D 日系/国风动漫：平涂、强轮廓光、风格化色板",
  "10_3d_stylized": "3D 动画/盲盒漫剧：干净材质、柔光、玩具质感",
}

export const STYLE_GUIDES = {
  "01_modern_urban": {
    summary: "现代都市实景：落地窗、玻璃幕墙、冷灰石材，高位柔光+窗侧冷色轮廓，干净锐利。",
    story: "霸总、职场、都市情感、现实题材。",
    bestFor: "需要高级感、距离感、当代真实感的办公室/豪宅/城市故事。",
    avoid: "古装、年代、奇幻；也不适合需要强颗粒/暗调的悬疑。",
  },
  "02_rural_nostalgia": {
    summary: "乡土纪实/年代怀旧：土坯墙、木门框、暖黄白炽灯，午后斜阳直射，土黄/赭红/灰绿，颗粒感。",
    story: "乡村、返乡、年代、家庭、土地与人情。",
    bestFor: "生活流、真实质感、慢火情绪、具有土地记忆的故事。",
    avoid: "赛博、奢华都市、需要高亮干净的商业棚拍。",
  },
  "03_ancient_chinese": {
    summary: "古风雅致/宫廷仙侠：木雕窗棂、素色屏风、黄铜烛台，暖烛光+大面积暗部，墨青/黛石灰/暗金。",
    story: "古装权谋、宫斗、仙侠、武侠、神话。",
    bestFor: "东方古典、秩序感、留白、仪式与权力空间。",
    avoid: "现代办公室、产品广告、强霓虹赛博。",
  },
  "04_republic_retro": {
    summary: "民国谍战/老上海：水磨石、铁艺门、霓虹招牌，单侧硬光切脸，墨绿/酒红/旧金，高反差。",
    story: "民国谍战、悬疑、虐恋、旧上海传奇。",
    bestFor: "复古、危险、暧昧、强明暗对比的年代故事。",
    avoid: "现代极简、仙侠、明亮青春校园。",
  },
  "05_scifi_cyberpunk": {
    summary: "硬核科幻/赛博朋克：金属、霓虹、雾，冷色硬光+荧光，银灰/冷蓝/荧光色，几何纵深。",
    story: "科幻、末日、未来城市、赛博、科技伦理。",
    bestFor: "冷峻科技感、空间尺度、未来压迫感。",
    avoid: "古装、乡土、温暖家庭生活流。",
  },
  "06_commercial_studio": {
    summary: "商业高定棚拍：干净背景、精准布光、产品高光，中心构图，质感优先。",
    story: "种草、产品广告、品牌短片、功能演示。",
    bestFor: "产品细节、卖点对比、需要干净高光的商业内容。",
    avoid: "纪实、暗调悬疑、需要复杂环境叙事的故事。",
  },
  "07_culinary_warm": {
    summary: "深夜美食暖调：暖色实用光源、蒸汽、浅景深，食物高光。",
    story: "美食、治愈、夜宵、生活、人情。",
    bestFor: "食欲、烟火气、温暖治愈、近距离细节。",
    avoid: "冷科幻、恐怖、需要大面积冷调压迫的题材。",
  },
  "08_travel_cinematic": {
    summary: "文旅风光大片：大远景、自然光、黄金时刻，环境叙事。",
    story: "文旅、乡村、公路、励志、目的地故事。",
    bestFor: "壮阔空间、自然光、目的地氛围与人在环境中的尺度。",
    avoid: "室内对话、密闭悬疑、需要强人工布光的棚拍。",
  },
  "09_anime_2d": {
    summary: "2D 日系/国风动漫：平涂、强轮廓光、风格化色板。",
    story: "漫剧、校园、奇幻、轻喜剧、二次元。",
    bestFor: "夸张表演、风格化情绪、非写实角色。",
    avoid: "写实纪实、真实产品实拍、严肃历史正剧。",
  },
  "10_3d_stylized": {
    summary: "3D 动画/盲盒漫剧：干净材质、柔光、玩具质感。",
    story: "漫剧、儿童、轻喜剧、品牌吉祥物、IP 短片。",
    bestFor: "可爱、风格化、可复用的 3D 角色与产品。",
    avoid: "严肃历史、写实情感、需要真实皮肤质感的题材。",
  },
}

/** Resolve the selected genre ids/names to one visual profile. */
export function resolveGenreProfile({ genreIds = [], genreNames = [] } = {}) {
  const labels = [...genreIds, ...genreNames].map((item) => String(item ?? "")).filter(Boolean)
  if (labels.length === 0) return null
  for (const label of labels) {
    const mapped = RULE_GENRE_MAP[label]
    if (mapped) {
      const profile = GENRE_PROFILES.find((item) => item.id === mapped)
      if (profile) return profile
    }
  }
  for (const label of labels) {
    const profile = GENRE_PROFILES.find((item) => item.id === label
      || item.name === label
      || (item.aliases || []).includes(label)
      || item.name.includes(label)
      || label.includes(item.name))
    if (profile) return profile
  }
  return null
}

/** Coverage of the selectable rule genres against the visual library. */
export function genreCoverage(ruleGenres = []) {
  return (Array.isArray(ruleGenres) ? ruleGenres : []).map((item) => {
    const profile = resolveGenreProfile({ genreIds: [item.id], genreNames: [item.zh || item.name || ""] })
    return {
      id: item.id,
      name: item.zh || item.name || item.id,
      profile: profile ? profile.name : null,
      profileId: profile ? profile.id : null,
      matched: Boolean(profile),
    }
  })
}

/**
 * The brief injected into 04/11 prompts. It is deliberately a *baseline*, not a
 * fixed template: emotion and scene always override the genre defaults.
 */
export function buildLanguageBrief({ genreIds = [], genreNames = [], styleId = "", emotion = "" } = {}) {
  const genre = resolveGenreProfile({ genreIds, genreNames })
  const lines = []
  if (genre) {
    const story = GENRE_STORIES[genre.id]
    lines.push(`【题材视觉基线｜${genre.name}】`)
    if (story) {
      lines.push(`故事=${story.story}`)
      lines.push(`核心冲突=${story.conflict}；受众=${story.audience}`)
    }
    lines.push(`驱动=${genre.drive}；核心=${genre.core}；视觉=${genre.visual}；常见场景=${genre.scenes}`)
    lines.push(`景别基线=${genre.sizes}；机位基线=${genre.angles}；运镜基线=${genre.moves}；构图基线=${genre.comp}`)
    lines.push(`光影=${genre.lighting}；色彩=${genre.palette}；剪辑=${genre.editing}`)
  } else {
    lines.push("【题材视觉基线】未指定题材：按剧情/人物/场景选择，不要套固定模板。")
  }
  const styleGuide = STYLE_GUIDES[styleId]
  if (styleGuide) {
    lines.push(`【画面风格】${styleGuide.summary}`)
    lines.push(`适合故事=${styleGuide.story}；最适合=${styleGuide.bestFor}；避免=${styleGuide.avoid}`)
  } else {
    const style = STYLE_HINTS[styleId]
    if (style) lines.push(`【画面风格】${style}`)
  }
  lines.push("【情绪→镜头映射】" + EMOTION_SHOT_MAP.map(([name, shot]) => `${name}→${shot}`).join("；"))
  lines.push("【镜头语言】" + SHOT_LANGUAGE.sizes.map(([name]) => name).join("/") + "；" + SHOT_LANGUAGE.angles.map(([name]) => name).join("/") + "；" + SHOT_LANGUAGE.moves.map(([name]) => name).join("/") + "；" + SHOT_LANGUAGE.comps.map(([name]) => name).join("/"))
  lines.push("【调用规则】题材只给视觉基线；剧情决定镜头选择，人物情绪决定镜头表达，场景决定摄影机调度。不要因为题材是霸总就整场低机位，也不要因为悬疑就整场暗光。每镜必须写 emotion（情绪）和 language_reason（为什么用这个景别/角度/运镜/构图/光影/转场），情绪与题材冲突时以剧情/人物为准。")
  if (emotion) lines.push(`【本镜情绪】${emotion}；优先按情绪映射选择镜头语言，再服从题材基线。`)
  return lines.join("\n")
}

export const LANGUAGE_REGISTRY = Object.freeze({
  zh: Object.freeze({ code: "zh", label: "简体中文", separator: "。", listSeparator: "，", noDialogue: "人物闭口，无对白", purity: "无字幕，无画面文字，无水印", referenceLabel: (index) => `图${index}` }),
  en: Object.freeze({ code: "en", label: "English", separator: ". ", listSeparator: ", ", noDialogue: "mouth closed, no dialogue", purity: "no subtitles, no on-screen text, no watermark", referenceLabel: (index) => `Picture ${index}` }),
})

export function languageProfile(code) {
  return LANGUAGE_REGISTRY[String(code || "").trim()] || null
}
