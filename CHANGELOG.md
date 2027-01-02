# Changelog

## 1.18.27（正式版）

- 自动制作和无人值守支持独立中文剧情事件清单。任务快照绑定原始要求，续跑和旧验收回执会核对依据是否变化。
- 核对动作主体、对象、前置事件、实际投喂正文、后配声响和剪入时窗。分别显示镜头分配与事件证据，无人值守在独审前和封存前分别回读。
- 检查错场对白、手别与持有人、物件数量、焦点、光圈、灯态和转场余量。修正场景时段重复告警及资产回查附注误报。
- 更新六个技能与统筹、制片各岗的交接要求。保持十二章阅读版和资产提示词紧邻投喂正文的顺序。文字检查不证明实拍、生成效果或厂商接收。

## 1.18.26（正式版）

- 自动识别全量包。保留单独分镜检查，旧格式给出迁移提示。按最终阅读版字节复核，桌面可展开查看分组问题。
- 核对逐句画内外、剪辑概述、上传槽次、时段灯态、节拍覆盖、质检与交付声明。纯后期卡仍检查时码和排版，不要求实拍摄影参数。
- 识别多级分镜标题、短镜号和有内容的逐句表，定位来源冲突。修正清晨、黄昏等场景别名与重复告警。
- 可选任务对照、旧回执复检和本地实图清单校验。文字、编译、渠道、实图与实际提交状态分别展示。没有新增网络请求或自动付费行为。

## 1.18.25（正式版）

- 统一全量包阅读版的十二章顺序。第八章末尾的双语资产提示词紧接第九章逐单元视频投喂正文，便于对照。阅读版只用 Markdown，技术归档单独下载。
- 新增阅读版规范、模板和 `--accept --reading` 中文验收报告。按单元核对参考图、动作与持物、摄影与灯态、剪辑取用和发声时间。
- 生产统筹可填写改编目标、锁定台词和资产上限。无人值守流程记录格式返修，避免重复请求，并分开展示草稿独审、编译与文件验收结果。

## 1.18.24（正式版）

- 原生单声源编译拦截多角色、混合画内外的分句表。全案回读按镜核对分镜表台词、投喂声源与剪入风险，区分剧本文字、投喂发言、实际标注的时窗和画面字卡。
- 严格验收新增可选的原稿与平行渠道对照，按顺序核对台词、说话人和画内外，记录对照文件哈希。明确标注的跨镜尾词可只读一次。
- 支持回溯场、引号后时窗、编号参考图、带字母的资产编号、摄影行和灯态键，以及带标题的剪辑与遮罩 JSON 附录。独立后期标题卡单列，不计入生成秒数。
- 核对原生槽位副本、同镜载体遮罩与同文贴字，提示备注独有的摄影信息、残留批注和过短的片名卡。回执按重复原因汇总提醒，保留逐条证据。

## 1.18.23（正式版）

- 原生镜头、外部单元和结构化剪辑按实际取用检查动作段、净发声时间和数量。极短发声窗阻断，普通超速提示试读。逐句估时不再重复计入整镜缓冲。
- 剪辑、拟音与配乐按成片时间累计到毫秒。保留多段素材取用和重绘前的剪辑依据，检查正文与剪辑附录是否一致，识别配乐表失效的单元号。
- 核查逐镜后期目标、区域和时窗，识别同镜多条遮罩漏项、数量别名冲突、灯态和群声矛盾。人物资产可明确指定五视图，扩展中英资产标题及摄影字段回读。
- 导出页分列制作、全案、渠道和实投状态。工作室拆镜规则与厂商能力分别说明。请更新工作室和离线检查器，对每份最终文件单独运行 `--accept`。

## 1.18.22（正式版）

- 跨 Agent 统一验收。使用 `node pre-check.bundle.mjs --accept film.md` 同时核对制作包、全案和渠道限制。回执包含输入和检查器的 SHA-256、失败数、提醒数及退出码。存在提醒时需复核。
- 分开核算生成素材、素材入出点、成片取用和逐句发声窗，核对多段剪辑、跨切、后配、插入段与后期遮罩。
- 支持 `film-delivery/v1` 结构化交付和回读，补齐渠道、模态、别名和原镜版本检查。按镜核对人物、物件数量、归属、位置和灯光连续性。
- 文学复核区分忠实保留与授权改编，分别列出数量矛盾、人物选择、重复台词和齐声表达等复核项。
- 汇入无人值守制作、独立场记逐镜复核、定向返修与安全断点续跑。文字验收通过后仍保留草稿，不自动生成或发布媒体。

## 0.18.21 b383（测试分支）

- 无人值守任务按镜核对动作时点、人物站位、固定机位和物件状态，支持将局部冲突交回对应岗位返修。
- 场景灯光按分镜顺序核对前镜引用、光源与色温。区分画外声音延续和实际换光。
- 跨镜字幕使用同一编号，按真实导出顺序核对原句和时窗。图像、视频岗收到的动作提示排除明确标记的背景字卡。
- 终审核对每镜正文指纹和逐字引文。独立场记核对事件、资产及画外动作。严格文字回读和渠道提示词长度检查分别报告。
- 本构建用于测试，尚未发布正式安装包。

## 0.18.21（本机验证版）

- 编号时窗统一解析秒、s 和分秒写法，保留设定与动作同时确认的单次发言。
- 区分门房、门缝透光与实际开门，保留真实开门需要的空间证据。
- 外部适配器保留运行编号，宿主重试复用同一任务，只关闭适配器自行创建的存储。

- 时码稿按明确发言位置排顺序。无声行仍须逐行登记镜头，场景及实物编号由原文和读稿证据共同核实。出现时长冲突时列出逐镜下限和缺口。
- 生产统筹支持原文旁白预排，古籍原文另设忠实故事入口。回读保留旁白中的嵌套引语及跨镜引号。
- 无人值守的岗位遇到限流或本次请求配额耗尽时，停止新派发，已发出的并行请求可保存回执。独审分别核对生成时长与剪辑时长。

## 0.18.20（本机验证版）

- 工作台增加可选的无人值守模式。自动草稿完成后，由独立场记逐镜核对原稿、动作、台词、音轨和资产，附录副本通过严格回读才标记文字验收通过。
- 宿主重启后只接管有明确授权的安全断点，最多两次。计费不明、预算用尽、原稿或模型不符时停止。
- 保留验收前导出底稿和独立复核记录。修订分支需要重新复核，不继承无人值守授权。

## 0.18.19（本地验证版）

- 英译复审每次检查桌面与物品下方的阴影位置。修复未通过时重新核对原稿，提示区分固定声源标签、发言人译名和引号内原话。

- 16∶9 固定机位分镜比对登记水平视角与全画幅等效焦距。差异较大或人物可能误入、移出画面时提示复核，原机位和审核记录保持不变。

- 翻译漏掉声源标记时，重译指明原镜中姓名前的标记与声音类型。仍缺标记则退回，禁止自动猜测。

- 审查无人场景的英文说明，避免给原稿中性称谓的老人添加性别。还原画外音占位符时检查紧邻的重复声源标签。
- 对“现有依据未显示实测截词或必然冲突”的估时说明保留试读提醒。核听发现的丢字、截断及其他明确错误仍阻断。

- 按画内发言起点检查首帧口型。保留对白结束后的底声和已经确认的同场自然底噪。
- 同一批内核对相同发言人的英文姓名分词，按既定排次检查单件家具的英文单复数。
- 分开描述起幅视线和转向目标，核实同机位变焦与反打措辞。单侧耳部的身体方向和对侧排除要求只写一次。

- 导演反应栏与动作预排对时，微表情保持原序。机位格式修复限定同一平面坐标并重新审核。区分注意力转移和物件显露。
- 道具台账缺镜时先退回道具岗。分镜中明确延续的同场环境声可与动作拟音共存。
- 英译保留有明确限定语的音色提案、家具计数范围及逐镜参考绑定。镜尾含糊的表情按表演意图复核。终审区分重复引文和正文重复。

- 原声镜头按导演明确指示保留自然底噪，不覆盖已有声源或静音方案。终审复核斜机位投影。多镜试读警告合单时按原始问题、归属及镜号核实验收拆分后的工单。

- 返修时保留经核对的前镜摄影、表演和动作末态。终审引文疑似损坏时，限定未锁定且无问题或仅有 C 级试读提醒的批准草案重新出具意见，保留原提醒并全批重新复核。
- 核实首镜同场静止人物的出画依据、斜向机位和家具投影。将接触承接标为起幅，并把与发声重叠的预排手势交给英译和复核。
- 拒绝误改服装及场景数组时提供字段指引，保留实际时序、道具、布光及实测语音冲突的阻断。
- 终审逐镜核对挂图以外的持物、原始设定、发音字数与预排时长。若原稿留有空余且后置动作紧接较长对白，试排 0.35 秒气口，不改变切点或语速。
- 并排座位机位建议先做坐标投影。区分起身与视线跟随，坐姿倾身与实际换座，区分摄影布光提案与实景光源。

- 原声画外音与服装道具台账不参与摄影行计数。纯声源无须虚构视觉站位，原有的站位冲突与缺失仍会报警。
- 对照双人构图和人物投影，按家具件数核验点位，重交同场平面图。单格道具无效邻接允许定向清除并重审。
- 终审对照当镜起止姿态和表演时序。画幅前言中已发生交接的初始持物不重复写入后镜影调。逐镜核实引用槽和穿戴物，禁止用画外音表代替摄影表。
- 台词后必须发生的动作限制实际发声窗口。同步动作不缩短发声时段。

- 连续编号的无声时窗可独立建账，画幅行的人物依据与当前发言分句共同确定说话人，保留口播、画外音、动作和源行。
- 逐镜复核明确色温、反差、光质与阴影的原文要求。已登记且在场的道具设计可供后续岗位查阅，不增加参考槽位。
- 台词预排区分先做、边做、说完再做，避免把否定动作和已经完成的姿态重复计时。未经录音验证的余量提醒保留为试读项。
- 编译前审核按岗位分工核对，终审接收当前镜头的表演依据。按当镜在场人物生成影调说明，保留无字幕要求与画面方位。
- 逐镜登记画外发言和跨镜道具。独立回读时核对正文引文、原声归属、镜号及各镜道具状态，缺证据仍需复核。
- 同一模型路由限并发，队列中取消的任务不占用模型调用额度；灯光延续、数值色温和双语提示词分别校验。

## 0.18.18（本地验证版）

- 逐镜清单中，构图明确写出的前景道具可以按唯一原档登记。否定、歧义及颜色冲突不自动关联。切至另一物件的独立特写时单独核对前景挂图。
- 分片保留原镜中局部入画人物的微动作和构图证据。编剧、审校、导演、表演、道具、图像、视频和终审核对相同来源，不能把同组动作强加到每个分片。
- 编号原稿的画幅行如以分段数量和时长标题收尾，保留原行与排期说明，只把实际影调送入投喂正文。
- 同镜中连续伸手接托与收幅处的持续接触按同一人、同手和动作依据合并计时。二次交接、换手、松开或物件不符仍须另计。
- 本岗工单纠正引文后按原镜号申请重交。不得扩展或替换镜号，仍须通过整批复验，不因此签发通过结论。
- 只登记服装、没有道具的镜头也导出 11 岗全镜起势与落点。镜号不符时不借用别镜动作，服装状态仍只取自 09 岗。
- 英译校验指出首个不一致的锁定项，分清中文数词年龄与镜头数字。原声、参数与时码仍须逐项一致。
- 视频提示词复核遇到背景位置争议时按当前机位给出地标锚点投影。切机重算，不由锚点推定整个物件可见。零余量试读提示中的“不是实测截词”不再误判为实测失败。
- 统一读稿与剧本预检的编号时窗、混合对白、画外音和角色方向标记。锁词尾注不再读出。识别片头画幅和片末纯制作备注，保留原行证据与实际尾声。
- 区分人物的画外音与演员的画外位置。场景复核给出对应门窗登记原句，避免错把模板中的说明字样写成地标。
- 修正固定隔断与相邻窗户的误报，支持独立标注总数的场景清单。按地标校核机位前后和遮挡理由，固定格位排除项避免重复否定。
- 多句中文风格说明在单段提示词尾部按分句连接，保持小数和原文档，不再阻断后续英文译审。
- 纯中文发言按本片语速复算毫秒级余量，预排与实测试读分列。
- 编剧与审校分列原稿时码、预排剪辑时窗、目标时长与超时风险。仅传递当前原镜的背景和字幕依据。复核问题可用带连字符的数字编号定位。
- 将缺少实测截词证据的试读提醒与已测出的截断分开。单镜超范围挂图只能按原预排重新设计，不能用叶字段补丁删改角色。
- 补全关系设计的行动证据和换人检验。单人戏区分角色资料与表演提案。局部修复后不再重复下发其他镜头已解决的机位错误。
- 细分门扇交互、物理侧、换手、画外站位、遮挡及二维机位诊断。区分交接动作、接触位置和持续托住的状态，保留真正重复动作的超时拦截。
- 同场照明沿用须有证据，补全空镜光影时保留原有锁定及双语冲突检查。原稿明确选定备选道具时提前登记，复查跨镜对焦道具缺少挂图的风险。

## 0.18.17（本地验证版）

- 自动读稿识别带标签的发言、画外音和旧式编号表，区分锁词、时间标题、动作、音效及删戏说明。完整连续的编号脚本按原时间段预排，时窗不够时报告所在行。
- 引证和动作补丁按原行及候选分句定位，保留真实争议。修复审校资料缺失后的重试、同批局部重交时的平面图引用和机位更新后的投影复查。
- 跨批分片提供逐片发言编号和多人表演时窗。回修前镜时保留同场平面图，只向前承接人物站位和持物状态。独立检查画内发言人是否经投影后仍在画内。
- 双人反打过肩镜头校验前景人物的入画和参考。按镜比较不同手中的物件，短答与动作顺序分开排时。场景总数核对支持车辆及常见固定物件的量词，兼容倒装清单。区分入射光方向与演员位置，按演员和镜号核对同时开始的动作与发声轨。
- 英译和译审核对已绑定的原稿角色资料，锁定原声和画面方位。终审按当前正文与相邻镜号核实证据。
- 自动草稿导出逐镜摄影、状态继承、服装与道具依据及场景灯光表。严格回读识别本机资产别名和双语资料，并可校验另附的独立场记回溯。单镜辅助物件与直接挂图分列。
- 校正机位后给复核提供画外投影依据。机位字段与同镜人物登记误派到编剧时，按校验结果把机位缺项留给导演。识别“无；同场延续”的灯光说明及摘下物品后同手继续持有的描述。
- 旧稿缺失挂图校验凭据时提示从工程复核并重新导出。人工批准与可复制条件保持独立。

## 0.18.16

- 五幕检查保留杜比全景声家庭影院、全景餐厅、全景式观景台等场所名。引号外的“镜头推至”“镜头拉远”“镜头摇向”“镜头移到”“镜头缓缓推近”等运镜指令会触发检查。
- 识别建安、贞观等常见年号，支持阿拉伯数字、中文数字和元年。年号检查只判断写法。`shortYearHint` 与年代检查共用判定逻辑，已有明确纪年时不再提示补充公元前缀。
- 分镜预检导出 `runDeliveryCli()`，完整包提供 `pre-check.js` 和 `pre-check.bundle.js` 兼容入口。保留原有 `.mjs` 入口及单文件离线能力。普通导入无命令行副作用。

## 0.18.15

- 故事策划与剧本质检支持文件和标准输入，直接执行返回 JSON 与退出码。保留原模块导出。补查五幕数组、预算锁、同一行的多句对白和剧本范围内的禁词。
- `specChecks` 新增 `baseAssets`、`sceneVariants`，保留 `assets` 和 `referenced`。按场景时段检查灯光与双语空景，检查正式覆盖结论、道具登记与明确的身体单侧约束。
- `--all --strict` 串联全案 Markdown 的章节、五幕、Gate 0 证据、剧本与制片预检。`--full` 继续支持单独制片包，识别到全案时自动检查上游。
- 核对普通和锁定发言、数字读音、后配声源、音轨重叠、镜号、切点、摄影参数、左右构图及遮罩区域。修复床、沙发等物件误触多人构图提醒。

## 0.18.14

- 五幕预检识别全景式咖啡厅、全景声影院等场所名。同句中的独立景别和运镜指令仍会被拦截。
- 故事策划和 Gate 0 规范明确一位或两位数古年份的前缀要求。预检和项目校验都会提示按原文选用公元或公元前，也可用西元或西元前。

## 0.18.13

- 五幕正文检查区分全景落地窗、全景阳台等物件与摄影指令，跳过同一行成对引号内的台词。历史年份支持唐代 755 年、公元前 221 年等写法。
- 完整交付预检逐镜核对 12 项基础摄影参数和 3 项光影信息。支持 JSON、分栏与合并表格、单元摄影记录。缺项按镜号或单元号列入待复核。
- 预检输出将原有 specChecks.shots 拆分为 units、shotRows 和 unitSpecs。动作段数仍读取 readback.phases。使用旧字段的调用方请按统计目的迁移。

## 0.18.12

- 发声时窗支持英文秒、中文秒、分秒时码。明确音轨优先，按动作段估算时提示复核，未找到时窗也给出提示。
- 五幕计时支持中文双引号。补全摄影词，区分全景窗等日常物件与景别，明确年份可与时代修饰并存。按剧本章节、场景标题和围栏提取原词。
- 完整交付新增光影、四字段状态继承、场景灯光、双语生图与资产回溯检查。缺项先列为待复核。支持 --full 强制检查。
- 提供独立的 pre-check.bundle.mjs，单文件离线运行。移除校验链对实验性 JSON 模块的依赖。

## 0.18.11

- 交付回读支持带“单元”前缀或行内代码的标题、按秒和分秒混排的时码、同号分镜分组、场景变体和多种后期叠字表。检查时间缺口、镜头与总览、挂图顺序、叠字跟踪、遮挡及倒计时。
- 统一对白和画外音的正文计数，排除标记和质检说明。核对跨镜音轨、发声时窗与锁定原词。附录的五幕数组和五个命名字段都能参与估时，缺失的工程资料单独报告。
- 提示词包在标注成功前回读最终 Markdown。命令行增加 --strict 模式，区分结构错误、待复核和通过。有试读、贴屏或其他待核项时不自动放行。

## 0.18.10

- 故事策划与 Gate 0 统一使用五幕正文估算时长，修正已通过程序预检的剧本又被固定字数拦截的问题。核心道具按预算清单计数，与全量道具分开。逐项引用原文，修订建议须保留揭晓时机。
- 长文连续性审查优先在主单元、补拍或独立章节的标题前分批。区分源镜、主单元与补拍的时钟，按机位核对画面左右。

## 0.18.9

- 修正外部 Markdown 中带方括号的时长、动作描述中的说话人和中文别名边界。逐段提示试读时长，核对多段源镜归属和剪辑时间窗。
- 独立插入计入成片时长，透明叠层按所在单元换算并检验。补拍单独复核绑定、时长与对白，不计入主片台词覆盖率。
- 故事预检默认采用项目声明的时长。交付检查报告平面图结构问题，并分别列出主单元、补拍、叠层和独立插入的检查数量。

## 0.18.8

- 固定场景座次、家具总数、道具结构与格位、门窗用途。分镜按实际机位重算人物、物件与背景在屏幕中的位置。时间轴内切逐段复核，单侧灯与持物按人物自身左右记录。
- 可复制提示词首行列出实际挂图的固定别名，首次提及时内联。导出与读回校验漏标、错序与绑定漂移。API 继续使用厂商原生槽位。
- 独立首帧、接用前镜尾帧和本镜首尾帧分别校验。换机位或动作接点不符时独立起幅，避免重复上传静帧制图原料。
- 新增后期遮罩秒数表，核对镜内与成片入出点。复核长单元对白归属、锁定台词、重叠源镜和发声时窗。跨批审查携带相关人物与道具档案。
- 发布包包含创作技能和交付预检脚本。独立插件与技能共用对白解析和交付检查代码。

## 0.18.7

- 故事与人物小传同步审核。对主角和重要配角核对独特言行、压力下的选择及代价，用原文说明替换角色后哪些细节不再成立。
- 故事改编成剧本后增加整稿复核。逐场、逐句检查删减会损失什么，保留有潜台词的生活对白。连续发言和未署名引语交给模型辨认，锁定对白保护原词、发言人、声源与顺序。
- 导演逐镜说明观众焦点、信息揭示、切点及声画关系，表演指导把人物心理落实为可见动作和听者反应。
- 摄影与场景美术共同核对光源、色温、反差、光质、阴影和辅光。换光须说明原因，中英文空镜、剧情首尾帧及视频正文沿用对应镜头的设计。
- 终审分别记录画面、声音及声画结合的文本审查结果。缺项定向返回责任岗位复核。全自动任务可单独下载《创作审核记录》，草稿 ZIP 同步收录。

## 0.18.6

- 分镜阶段逐镜确定景别、机位与朝向、机高、拍摄角度、焦距、光圈、构图、入画范围、对焦主体、景深、光源和色温。移动镜头还须说明起幅、速度、触发时机、路径和落幅。
- 全自动生产和独立分镜会检查摄影缺项。自动复核时由模型定向补修，重新核对后才能交付。固定镜头保留既定构图，无需虚构运动路径。
- 可读分镜按镜号及导演稿版本合并已复核的摄影表。摄影设计缺失、未复核或版本不符时标出待补，防止错用旧稿。
- 最终投喂正文保留分镜摄影设计，MiniMax H3 将摄影指令写入 summary。改写后复查缺项，摄影设计变更后旧润色稿失效。

## 0.18.5

本次正式发布包含 0.18.4 本地测试版的全部更新。

- 从拉片或概要创作故事时，同步生成人物小传。故事圣经保留正文、人物背景、反差、选择和原句依据，改写及剧本复核使用同一版资料。
- 加强改编时对原作钩子、事件顺序、节奏和允许改动范围的核对。读稿时复核同一人连续发言、画外音和闪回。
- 综合动作先后、对白时长、运镜和结果停留安排分镜。检查跨镜持物与交接，区分首帧制作素材和视频参考图。
- 支持按阶段保存修改副本或向模型下达局部修改指令。自动返修保留原任务、已用请求和复核依据。
- 新增创作方法库，从 31 个公开仓库提炼 75 条方法，支持本地检索、按问题引用和离线对照评测。发行包不收录第三方作品原文。

## 0.18.4

- 改进剧本分批与断点续跑。根据事件长度和对白量分配批次，人物名单出错时优先只修复相关镜头，并复核整批。
- 修复跨镜道具衔接误判。分别核对物件、容器、持有人与取用动作，保留原稿对白，避免重复添加衔接提案标记。
- 按实际发声片段定位对白试读提醒，减少将试读任务派给无声镜头的情况。记录模型实际用量和超出请求上限的输出量。
- 加强跨岗位局部返工和素材引用检查，补充自动草稿断点导出与失败时的问题定位。

## 0.18.3

- 支持先读完整故事，修改后再补档案。已有原稿可保留正文，只补人物、场景、道具和时间线。
- 剧本、分镜和提示词共用已确认的档案与事件。按原文核对对白顺序、说话人、动作和引文，检查时长与预算，遇到硬性错误时阻止继续生成。
- 长稿分批处理，恢复时复用输入匹配的已完成批次。多模型评分可只补失败项，计费状态不明时停止自动重发。
- 区分草稿下载、复核通过与正式审批，修复远程网关保存和回读故事、世界设定及剧本档案时的字段丢失。

## 0.18.2

- 合并 0.18 系列自动草稿生产与联合读稿，统一默认参数、证据与用量记录。
- 支持逐镜主档、局部摄影优先、分场分批与并行调度；减少无关字段和重复的制作备注。
- 按输入变化重算，保护返工前版本，记录复审依据、质量差异与恢复进度。
- 明确临时拒绝可有限退避；不确定计费不盲重试，保留用户设定的硬性预算。

## 0.17.0

- 生产统筹支持镜内对白解析、原文逐句核对、导演母版和模型分片；默认时长为软偏好。
- 增加导演、场景、摄影、场记的空间会审与交接检查，记录实际调用、复审与返工。
- 区分主资产、必要变体与可选图片；场景和道具三视图，保留手动 @ 参考与网关原生格式。
- 改进声音、影调和动作落点守恒；本地检查不等于素材审批或成片验证。

## 0.16.1

- 更新检查与确认安装时重新获取 DSH 官方插件管理器，支持管理器晚加载和重新挂载。
- 分别提示管理器暂未连接、清单不可用、缺少更新方法、只读及未开放 Git 更新；不绕过管理器权限。
- 保留 v0.16.0 全剧资产圣经与时间线。修复 Windows 测试清理临时数据库时的文件占用。

## 0.16.0

- 新增全剧资产圣经，故事阶段建立世界观、人物身份与声音、造型、场景及道具的双语档案。独立生产支持编辑、确认与导出。
- 按剧情日期、生日和半球计算周岁与季节；倒叙按事件时间继承换装、破损、天气等状态，跨时点不沿用前镜尾帧。
- 剧本、分镜、参考图变体、视音频提示词与交付校验共享档案版本。旧项目不自动补写身份或时间线。

## 0.15.0

- 统一四章提示词包，保留折叠制作附录，检查资产双语、角色锚点、编译指纹与制作规格。
- 视频按模型语言适配，可选英文或中英双语，跨语言翻译独立复核，原声台词不翻译。
- 对白、独白、旁白默认原生音频，画外音不驱动口型。不支持原生对白时不再自动改后配。
- 统一自动镜头时长，修正多视图资产指令，加强变体来源和定向返工校验。

## 0.14.0

- 新增可编辑的项目世界观与视觉基准。年代、地域、服装、建筑、交通、技术和道具工艺按用途进入剧本、分镜、资产、静帧和视频正文；人物设定不从地域推断。
- 区分故事年代与摄影美学。移除固定午后怀旧影调；对明确禁用物品和常见技术年代冲突增加提示与拦截。
- 修复同版更新：只提示已是最新版本，不生成更新目标或确认框；提交旧计划前再次检查版本。
- 区分标签、完整提交、Windows 本地路径、只读及不可用来源。无法自动更新时显示可复制的完整安装来源，不再提供占位符。操作后核对版本、提交和启用状态。

## 0.13.0

- 分镜与提示词默认使用 16:9、Seedance 2.5、参考生视频。缺少参考图或模式不兼容时提示处理，不自动改为文生视频。
- 人物提示词以“人物三视图白底”开头；场景和道具使用四视图，按资产类型分别约束负面词。首尾帧保持单幅。
- 新增物品数量锁，区分总数和镜头可见数，检查跨镜增减、事件依据及润色后数量。
- 新增 HappyOyster 1.5 实时导演六段式网页创作稿，仅提供提示词，未验证 1.5 API 或实际成片。模型档案增至 17 份。

## 0.12.0

- 独立生产支持从概要、故事、剧本、外部分镜或资产进入；原始资料和各模型片段规划分离。
- 同步镜号、事件、时长、画幅和对白；统一最终正文及审核指纹，翻译和润色须通过守恒复审。
- 交付角色、场景、道具、关键帧、声音与剪辑资料。媒体扩展默认关闭，须另行启用与确认。
- 新增 Kling 4.5 Preview 和带出处的案例写作指导。16 份档案、48 个模型与模态组合，144 个离线文本案例；不代表真实成片质量。

## 0.11.13

- 修复“已是最新版本”被当成自动更新失败弹红条：`UPDATE_UP_TO_DATE` 现在提示绿色“✅ 已是最新版本 v…，无需更新”，不再显示 `自动更新失败` 的迁移提示。

## 0.11.12

- 修复 GitHub API 限流期间 `releases/latest` 重定向滞后：API 失败时用 `git ls-remote --tags` 选出的最新稳定 tag 与重定向结果比较，较新者胜出，避免刚发布后自动更新读到上一版。

## 0.11.11

- 修复 GitHub `releases/latest` 重定向可能命中旧缓存的问题：updater 的 release/commit/asset/API 请求统一加 `cache: "no-store"`。
- （接 0.11.10）自动更新 fetch 失败回退 git tags、资产校验失败不阻断计划。

## 0.11.10

- **修复自动更新 `fetch failed`**：
  - `resolveLatestUpdate()` 在 GitHub API 与 `releases/latest` 重定向都取不到时，回退到 `git ls-remote --tags` 选最新稳定 tag（适合 API 被限流或网络被墙的机器）。
  - Release 资产/校验和下载失败不再阻断更新计划：`artifact.verified=false` + `reason=artifact_check_failed` 仍进入官方 DSH 插件管理器的安装确认；安装与包完整性由官方管理器负责。
  - 自动更新计划现在会列出三条失败路径的 error code，便于区分 API 403、redirect 与 git。
- 测试：新增 git tag 回退、三路全失败错误信息、资产下载失败不阻断 plan 的回归用例。

## 0.11.9

- **补齐厂商档案 + 新增 PixVerse V7**：
  - 新增 `pixverse-v7@wavespeed` 档案：20000 字符提示词上限、3–60 秒、480p/720p/1080p/2k、30 图/5 视频/5 音频参考、原生音频、无首尾帧、方括号时间提示（`[2s-4s]`）与 `@name`/`@video1`/`@audio1` 参考语法；附带 adapter 样例和契约，L2 可正式交付。
  - 补齐 `seedance20@vercel-gateway`：4000 字符上限（BytePlus/Replicate）、`[Image 1]`/`[Video 1]` 参考语法（Vercel AI Gateway 文档）；新增 adapter 样例/契约，L2 可正式交付。
  - `kling30@fal` 参考标签按档案改为 `@Element{n}`；`runway45@magnific` 按 Magnific 渠道文档把提示词上限从 1000 改为 2000（与 Runway 直连 1000 不同）。
  - 新增 `prompt-dialect` 的 `timeline_style: bracket`：PixVerse V7 的 `0-4s` 会改写成 `[0s-4s]`。
  - 新增 `seedance25@vercel-gateway`（Seedance 2.5）：4–30 秒、480p/720p/1080p、30 图/10 视频、最高 200MB 视频参考、50 个总输入、24fps、原生音频；继续沿用 `[Image 1]` 参考语法并能转成 2.5 的时长范围；adapter 样例/契约齐全，L2 可正式交付。
- **按所选厂商时长约束生成分镜**：
  - `resolveAxes()` 新增 `budget.allowed_durations` / `allowed_text` / `duration_conflict`：对选中厂商的 `duration.enum`/`duration.min…max` 求交集；`duration_budget: auto` 会按所选厂商的最高时长放开（不再固定 20 秒；PixVerse V7 60s、Seedance 2.5 30s、Veo 3.1 4/6/8）。
  - `normalizeShots()` 把不在厂商允许集合里的 duration_sec 对齐到最接近的允许值并写出 notice；buildSystem / buildShotsPrompt 明确写出「只能取所选厂商允许的 4/6/8 秒之一」；多厂商无共同时长时 `generateStoryboard` 返回 `VENDOR_DURATION_CONFLICT`。
  - 修复：选中厂商组合无共同时长会被静默生成后编译失败的问题。
- **更多适配契约补齐**：Runway Gen 4.5（Magnific）与 MiniMax H3 已补 adapter 样例/契约，升至 L2；当时 L1 的厂商变成只有 `veo31` / `sora2` / `luma` / `pika22`。
  - 其余仍未解除的厂商：Veo 3.1 仅给 1024 token 预算但本地没有官方 tokenizer；MiniMax H3 / Sora 2 缺验证过的 adapter 契约；Luma / Pika 的档案来源仍未通过官方核实，未臆填。

- **最终《分镜提示词包》对齐「制作备注 + 投喂正文」双区格式**：
  - `renderPromptPackMarkdown()` 新增 `阅读说明（重要）`、最终稿一级目录，资产字段改为 **中文** / **英文** / **跨镜锚点**。
  - 每个镜头按 `### 镜头 N｜标题` → `- 时长：… ｜ 场景：…` → `- 对白：说话人：原文` → `**制作备注（给出图/剪辑时看，勿复制给模型）**`（挂图清单 / 起幅方式 / 尾帧输出 / 强物理动作）→ 单个 `text` 代码块「投喂正文」输出；不再在正文上方散放 `>` 引用块。
  - `prompt_pack.schema_version` 升至 `dsh-prompt-pack/1.2`；`video_prompt_groups` 改为一个镜头一组，segment 新增 `reference_list`、`production_note`、`format_check`、`dialogue_display`、`scene`。
- **投喂正文统一为参考槽位标记**：
  - 新增 `formatDeliveryPrompt()`：把 `图1` / `@Image1` / `<Picture 1>` 等厂商编号改写为 `@（人物参考图）`（角色定妆图）与 `@（资产参考图）`（场景/道具设定图）；承接上一镜首帧以 `@（上一镜尾帧）` 开头，首尾帧插值使用 `@（首帧静帧）` / `@（尾帧静帧）`；取消 `首尾帧起始：……` 文字代号。
  - 每个挂图资产在正文至少出现一次对应槽位标记；去掉时间码与「动作幅度/节奏」骨架词；`影调风格：……。` 固定在段末且只出现一次。
  - 新增 `lintPromptPackSegment()` 确定性格式校验，结果写入 `prompt_pack.format_check`；`通用负面提示词` 按 `、` 也做词项去重。
- 角色 11 的 `[视频提示词编译硬约束：自然语言与口型触发]` 按最终提示词包格式重写（槽位标记、制作备注、三种起幅方式、强物理动作备注）。
- **按视频厂商区分的提示词约束（prompt dialect）**：
  - 新增 `storyboard/prompt-dialect.mjs`：按 `vendors.json` 的 `lang / prompt_template / timeline / prompt_counting / prompt_limits / negative_field / reference_syntax` 生成每个厂商的约束（temporal 时间轴、h3 六段式、reference_list @ImageN、multi_prompt、英语 prose 等）。
  - `formatDeliveryPrompt()` 不再统一套一种写法：`timeline=required` 的厂商保留 `0-3s` 时间码；`h3_six_section` 保留六段标题与换行；`reference_list/h3/multi_prompt` 保留厂商编号参考语法；英文厂商用 `Tone & Style:` 与英文槽位；其它厂商才用 `@（人物参考图）`/`@（资产参考图）`。
  - `prompt_pack` 新增 `vendor_constraints` 与每镜 `prompt_dialect`、`prompt_measure`；`format_check` 校验语言/模板/时间轴/编号语法/提示词上限；Markdown 头部显示厂商提示词约束，`通用负面提示词` 按厂商是否有 negative 字段给出正确提交说明。
- **新增 LLM 改写流程（可选润色层）**：
  - 新增 `storyboard/prompt-rewrite.mjs` 与 AI 工具 `film_rewrite_storyboard_prompts`、Storyboard 路由 `POST /film-studio/storyboard/rewrite-prompts`：逐镜把编译器草稿改写为自然电影化“投喂正文”，严格遵守该厂商方言约束（语言、模板、时间轴、参考图语法、提示词上限）。
  - 改写结果写入 `shot.prompt_rewrite[modality][vendor]` 并同步 `shot.prompts`；原草稿保留；未通过确定性格式校验的改写标记 failed、不替换正文。`compileProjectPrompts()` 只采纳 status=success 的改写，缓存指纹含 `prompt_rewrite_hash`；回填项目时 `parameters.storyboard.prompt_rewrite` 随分镜资料一起写入。

- **提示词输出不再被 API 适配阻塞**：`prompt_text` 改为“公开资料指引”层，全部 15 个厂商业绩都能生成并交付提示词文本（L0 也可 `prompt_text`）；API 请求包仍只在 L2+ 开放。缺 prompt_limits 或 tokenizer 的厂商在 prompt_text 下记 warning，不再 error。每镜元信息增加 `- 厂商：…`。新增 `docs/vendor-prompt-examples.md` 与生成脚本 `scripts/vendor-prompt-examples.mjs`（同一镜头的 15 个厂商对照案例）。
## 0.11.8

- Publish the v0.11.7 prompt-unification and script `tone_style` propagation changes as a stable release.
- Include the versioned release manifest needed for Linux and Windows artifact generation and verification.

## 0.11.7

- **单段完整视频提示词（不再拆散格式字段）**：
  - `prompt-pack-markdown.mjs` 移除每个视频分镜代码块上方拆散的 `> 首尾帧衔接：`、`> 音色：`、`> 影调风格：` 引用块，将首尾帧起始衔接（仅在判定延续时）、画面动作、对白音色语速与 `影调风格` 统一融合进单一可直接复制投递的 `text` 正文段落。
- **资产提示词与负面约束合并为同一字段**：
  - `normalizeAssetEntry()` 与 `renderPromptPackMarkdown()` 将角色/场景/道具的负面约束直接合并进 `中文提示词`（`禁止出现：...`）与 `英文提示词`（`Avoid: ...`）末尾，不再拆分为独立的 `- **负面提示词**` 字段。
- **彻底修复脚本 `影调风格` 漏进分镜提示词的根因**：
  - 修复 `resolveToneStyle()` 因空字符串 `""` 触发 `??` 短路而丢失项目/脚本 `tone_style` 的 bug；
  - 在 `compileProjectPrompts()` 与 `compileCachedShot()` 缓存键中透传项目/脚本级 `tone_style`；
  - 在 `unifySegmentVideoPrompt()` 中兜底强制保证每条输出的分镜提示词正文都显式包含 `影调风格：...`。

## 0.11.6

- Normalize the exported Markdown prompt-pack path to `/` separators in `manifest.json` on every platform.
- Publish the v0.11.5 prompt-pack and start/end-frame continuity changes as a stable release.

## 0.11.5

- **新增显式 `影调风格`（`tone_style`）全链路字段**：
  - 在 `prompt-linter.mjs`、`engine.mjs`、`prompt-body.mjs` 与 `video-prompt-compiler.mjs` 中新增 `tone_style` 字段透传与默认兜底（默认：`影调风格：中国现实主义电影感、温暖而微凉的午后自然光、浅景深、怀旧胶片质感（略带颗粒感、无过度磨皮滤镜）。`），并在最终视频提示词正文中显式输出。
  - 在 `roles.json` 的 04 号分镜师与 11 号视频提示词师约束中补齐 `tone_style` / `影调风格` 与双格式对齐规范。
- **JSON 与 Markdown 双格式同步交付（1:1 字段对齐）**：
  - 新增 `dsh-plugin/src/exporters/prompt-pack-markdown.mjs`，提供 `buildStructuredPromptPack` 与 `renderPromptPackMarkdown`。
  - `buildProductionPack` / `writeProductionPack` 同步输出结构化 `pack.prompt_pack`（`schema_version: "dsh-prompt-pack/1.0"`）以及可直接投递的人类可读文档 `10_delivery/<项目名>_分镜提示词包.md`（包含标题与元信息引用、目录、一、素材资产提示词、二、视频生成提示词、三、通用负面提示词、四、使用说明），并在 `manifest.json` 中登记 `prompt_pack_markdown`。
- **首尾帧起始衔接与 `@上一镜尾帧` 直接引用（`resolveFrameContinuity`）**：
  - 在 `engine.mjs`、`prompt-linter.mjs`、`prompt-body.mjs`、`video-prompt-compiler.mjs`、`prompt-pack-markdown.mjs` 与 `roles.json`（04/11 岗位）中全链路新增 `prev_shot_id`、`start_frame_ref`、`end_frame_ref` 与 `frame_continuity`。
  - 同场连续镜头自动在视频提示词开头输出 `首尾帧起始：首帧承接 @<上一镜ID>_尾帧（上一分镜尾帧画面）自然延续展开`，并在 Markdown 提示词包与 JSON `prompt_pack` 中同步标明可直接 `@` 引用的上一镜尾帧锚点与本镜尾帧输出锚点。
- **修复 Linter 语速本地化与英文短语误报**：在 `SPEAKING_RATE_ZH` 中补齐 `steady` / `medium` 映射，修复英文基准短语中的自然词汇误报，100 例提示词交付基准测试 100/100 通过。

## 0.11.4

- Publish the v0.11.3 prompt and storyboard changes as a stable release.
- Include the versioned release manifest required by Linux and Windows artifact build and verification.

## 0.11.3

- **分镜决策层硬约束（`intent-rules.mjs` & `engine.mjs`）**：
  - 新增显式 `dialogue_mode`（`on_screen` / `voice_over` / `none`）与 `facial_orientation` 字段透传；实施**口型镜头隔离原则**（`on_screen` 限特写/近景/中近景与正面/3/4前侧，禁止切镜与手脚/裤腿/道具空镜夹带）。
  - 新增**景别–部位–机位三角互斥校验**：特写/近景严禁描写腰部以下（双脚、膝盖、裤腿、鞋子等）；仰头禁用仰视机位，低头看地面/墓碑禁用俯视机位。
  - 新增**台词字数与时长硬算式**（`computeDialogueMinDuration`）：`最低时长 = 1.5s + ceil(字数 / 语速)`（儿童/哭腔/停顿 3.0 字/秒，普通成人 3.8 字/秒），超载直接阻断并要求延长或拆镜。
- **提示词编译层治理（`prompt-linter.mjs`、`prompt-body.mjs`、`video-prompt-compiler.mjs`）**：
  - 消除防崩坏骨架字段机械裸拼（`amplitude`/`speed`/`posture` 自然语言本地化，近景/特写自动过滤腰部以下骨架字段）；含 `on_screen` 对白或哭泣情绪时自动剥离“电影剧照/保持静止/定格”并注入动态口型与呼吸触发词。
  - 新增**单镜覆写全局风格仲裁器**（`arbitrateGlobalStyle`）：单镜光影/运镜优先于全局画风，自动剥离冲突色温与切镜词，并将全局画质前缀压缩至 35 字以内。
  - 规范口型绑定与**正负向词彻底隔离**：中文语速枚举本地化（`normal`→`正常语速`、`slow`→`放慢语速`、`fast`→`急促语速`），严格配对中文引号 `“……”` 并附同步口型尾标；“不出现分身、镜像或重复主体”移至 `negative_prompt`，正向仅保留单人/双人构图词。
  - 新增**编译前确定性 Linter**（`lintCompiledPrompt`）：检测引号未闭合、槽位叠词（如 `老板老板`）、英文枚举残留、跨层空间/静态冲突及说话人与音色锚点漂移。
- **岗位 Skill 分层注入（`roles.json`）**：将 `[分镜层硬约束：口型与空间一致性]` 注入 04/12 岗位，将 `[视频提示词编译硬约束：自然语言与口型触发]` 注入 11 岗位，避免规则冲突。

## 0.11.1

- Publish the 0.11 production-quality update as a fixed, checksummed DSH Bundle release.
- Build the release archive and manifest in Linux and Windows CI before verifying them, so clean checkouts do not fail because generated artifacts are absent.

## 0.11.0

- **Baseline Quality Repair**: Repaired all 37 pre-existing Node test failures on the v0.10.37 baseline across `llm.mjs`, `shot-contract.mjs`, `ai.mjs`, `validate-shot.mjs`, `continuity-state.mjs`, `vendor-capabilities.mjs`, `video-prompt-compiler.mjs`, `storyboard-routes.mjs`, `prompt-body.mjs`, `intent-rules.mjs`, `delivery-gate.mjs`, and `vendor-selector.mjs` without removing tests or weakening gates.
- **Full-Pipeline Prompt & Contract Overhaul**: Enforced the 14-section System Prompt specification and autonomous/advisory/locked boundaries across all 12 crew roles (`buildSystemPrompt` + `auditSystemPromptCompliance`), unified artifact metadata (`stage_id`, `schema_version`, `source_field_refs`, `review_status`, `unresolved_issues`, `field_locks`), and added 6 field-level lock validators (`validateFieldLockCompliance`).
- **Shot IR & Traceability Upgrade**: Added 11 shot-type templates (`SHOT_TYPES`, `resolveShotType`, `isSimplifiedStateShot`) with simplified state checks for empty/still/close-up shots, audio asset licensing metadata validation (`validateAudioAssetMetadata`), and full-chain `Narrative Event ID` traceability (`buildNarrativeTraceChain`).
- **10-Dimension Audit, Compiler & Vendor Evidence**: Upgraded `auditPromptExecutability()` to 10 evidence-backed dimensions separating `prompt_quality_score` from `execution_feasibility_score` with `human_review_items` and `exemptions`; added deduplicating length optimization without silent truncation; expanded compile cache fingerprints (`keyframe_fingerprints`, `reference_fingerprints`, `shot_review_status`, `shot_stale`, `compiler_version`, `rules_version`); upgraded `vendorEvidence()` to 5 evidence types with staleness checks and `deployment_mode`.
- **100-Case Quality Benchmark**: Added `scripts/fixtures/prompt-delivery-benchmark-100.json` spanning all 10 Chapter 12 categories (100/100 pass) and extended `scripts/prompt-delivery-benchmark.mjs` with per-category pass rates and dual-score summaries.
- **Performance, Dependency Graph, Rework & Telemetry**: Upgraded SQLite schema to v7 with `rework_records` (`recordRework`, `listReworkRecords`), field-level precise invalidation (`changedFields`), explicit SQLite error classification (`classifyDbError`: `DB_LOCKED`, `DB_PERMISSION_DENIED`, `DB_CORRUPT`, `DB_INIT_FAILED`), extended `run_metrics` (`role_id`, `shot_id`, `cache_hit_rate`, `total_rework_count`), and dependency-aware parallel role batching (`planParallelRoleBatches`, `runParallelIndependentTasks`).

## 0.10.37

- Make automatic-update failure guidance include the exact GitHub repository source and clarify that the one-time migration requires the release's full commit SHA.
- Keep the updater on DSH's official Plugin Manager path; no local `dsh` CLI is needed after migration.

## 0.10.36

- Replace automatic update's local `dsh` executable lookup with DSH 0.3's authenticated Connection Fetch route and official `ctx.pluginManager.updateBundle()` API.
- Resolve stable GitHub Releases to full commit SHAs, bind a single-use confirmation plan to the current Profile's installed source/version, and let DSH own compatibility checks, package locking, HMR, and rollback.
- Require one manual migration for existing tag-pinned installs: install the new release by full commit SHA through DSH Plugin Manager so later updates qualify for DSH's official Git update path.
- Restrict the automatic operation to the currently active Profile; other Profiles remain unchanged.

## 0.10.35

- Accept the authenticated owner Peer supplied by DSH 0.3.0-rc.1 WebServer routes, while retaining `requestRejection()` for older DSH Hosts; keep every workbench route owner-only.
- Restore the top-right version badge from the embedded client build version when the Host state route is still unavailable.
- Fall back to the legacy authenticated update routes when an older DSH Host does not expose Connection Fetch.
- Declare the exact DSH 0.3.0-rc.1 release in the compatibility range. DSH Desktop runtime evidence remains unverified.

## 0.10.34

- Move update-plan and confirmed update requests to the authenticated DSH Connection Fetch route so Mac and Windows Hosts do not depend on the legacy browser Connection API.
- Preserve single-use expiring update plans, JSON-only bounded requests, fixed-tag resolution, official DSH CLI installation, and rollback checks.

## 0.10.33

- Transcode PNG, JPEG, and WebP reference selections to bounded PNG output; check source headers before browser decode and scan the decoded PNG pixels on the Host before saving.
- Move modality, virtual-role, and Gateway tool definitions into versioned data registries; validate duplicate IDs and Host tool names before exposing AI tools, and provide a readable registry formatter.
- Add entity-scoped stage context for shot, scene, beat, character, and asset IDs; preserve related entities, report omissions, cap registry metadata, and keep scoped crew runs draft-only.
- Add regression coverage for entity selection, registry collisions, PNG output scanning, and WebP source provenance.

## 0.10.32

- Add an eight-dimension prompt executability audit bound to the shot version, vendor profile, and prompt fingerprint; add a maintainer benchmark runner and dataset schema.
- Validate structured event actors, actions, targets, contact, receivers, and state results; require independent per-shot event reviews and repair event coverage during screenplay decomposition.
- Check state changes inside each shot and require scoped, reasoned exceptions; support a reviewable migration path for legacy states, visual events, and unregistered assets.
- Reconcile partial Crew JSON imports by project/role/version, preserve higher versions, and allocate generation attempts in SQLite.
- Make vendor recommendations account for task capability evidence; require human choice when evidence cannot support a ranking, and record candidates with the export decision.
- Harden prompt-text/API package identity, approved keyframe checks, delivery skips, model budgets, compile/audit/delivery metrics, release hash/CRC verification, and lockfile authority.
- Keep model documentation and real-generation evidence separate; vendor values and DSH Desktop runtime were not externally verified in this release preparation.

## 0.10.31

- Make prompt-text delivery independent of API upload/preflight evidence while retaining the prompt compilation, semantic, review, and project gates; reject unknown modalities and delivery kinds explicitly.
- Include L1 prompt-ready models in recommendations when callers request `prompt_text`, and return the selected delivery kind with each recommendation.
- Compare structured continuity values independent of object key order.
- Make SQLite the source of truth for crew outputs; migrate `crew.json` once and transact crew artifact registration without maintaining a second JSON write path.
- Add regressions for prompt-only L1 recommendation, API frame evidence separation, unknown modality, continuity key order, and one-time crew JSON migration.

## 0.10.30

- Separate formal prompt text from API request package eligibility using model capability levels; L1 can export text-only prompts and carries no API request payload.
- Require visual evidence and scene binding for each core story event, validate structured character and prop continuity states, and approve i2v first frames.
- Add condition-based timelines and registered aerial, drone, slider, dolly, and fast/slow push camera movements; check posture conflicts per actor in multi-person shots.
- Move verified adapter contracts into model profiles and write crew role outputs into the shared SQLite Artifact Registry with version dependencies.
- Ignore superseded historical artifact versions when the delivery gate checks current stale state.
- Add regression coverage for L1 delivery, event evidence, continuity, motion/timeline rules, and crew artifact registration.

## 0.10.25

- Add structured Shot IR intent rules and a dedicated prompt body compiler so generated prompts follow normalized actions, posture, state locks, dialogue, and vendor limits.
- Add reference image byte verification, layout checks, crop registration, and explicit human approval before an image can be used as a production reference.
- Add vendor capability preflight, role inheritance and workflow approvals, per-shot independent review, delivery quality scoring, and generation outcome feedback.
- Improve delivery center and production package exports, including removal of machine-local absolute paths.
- Expand regression coverage for prompt constraints, vendor limits, references, approvals, and formal production exports.

## 0.10.24

- Enforce unified 6-state production audit gate (`auditGate`) across stage engines, pipeline, crew runner, and delivery gate; pause on `needs_review` and block on `not_run`/`partial`/`blocked`.
- Update delivery gate to support modality-aware formal delivery (`t2v`/`i2v`/`start_end`), verify `shots_fingerprint` / `screenplay_version` freshness, and reject stale artifacts.
- Unify Shot IR validation (`validateShotForDelivery`), duration-tiered `action_phases`, expanded camera motion checks, unpunctuated action counting, structured intent preservation, prompt measurement (`measurePrompt`/`resolveDuration`), and special vendor durations (`happywan@replicate` `-1`, `seedance20@vercel-gateway` `auto`).
- Expand SQLite artifact lineage (19 artifact types), recursive invalidation with `dialogueOnly` exemption, interrupted job recovery, generation feedback loop, extended run metrics, atomic journaled persistence, and `AbortSignal.timeout(30_000)` in the updater.
- Add `scripts/lint-all.mjs` and `dsh-plugin/test/v0-10-23-patch-regression.test.js`.

## 0.10.23

- Fall back to the canonical GitHub latest-release redirect and `git ls-remote` when the GitHub Releases API cannot be reached; surface both network causes if fallback also fails.
- Resolve DSH CLI locations with Windows-native paths and `dsh.exe`; add Windows Node CI coverage.

## 0.10.22

- Enforced server-side review, screenplay-version, story completion, skip-reason, and delivery gates.
- Unified local and Gateway project ID checks, streamed 200 MiB uploads, and allowed file extensions.
- Added structured Shot IR checks, vendor request preflight, bilingual asset validation, and per-shot production package output.
- Persisted storyboard metadata and crew plans on the film project; added JSON/SQLite readback checks and legacy revision-file compatibility.
- Added explicit confirmation and pinned-commit verification to plugin updates.
- Bound each update confirmation to a five-minute plan containing the target version, full commit, installed Profile list, and package-manifest/lockfile hashes; added single-use execution, a durable transaction journal, rollback, and recovery-required blocking.
- Restricted updates to Profiles that already declare this plugin; no longer adds the plugin to unrelated Profiles.
- Replaced outdated render/GPU setup documentation with the current prompt-production scope.
- Added project engine constraints, CI lint/Python checks, and dependency lockfiles.
- See the [0.10.22 release](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v0.10.22).

## 0.10.21

- See the [0.10.21 release](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v0.10.21).
