/**
 * Browser half of DSH AI Film Studio.
 *
 * Registers one sidebar entry and the workbench page it opens. Every operation
 * is a button, form, table or preview on this page: the page never talks to the
 * GPU server directly and never holds the gateway token. Calls go to the Host's
 * same-origin bridge (`/film-studio/...`), which attaches the bearer token.
 */
window.__ModuleLoader__.load({
  id: "dsh-ai-film-studio",
  factory(require) {
    const React = require("react")
    const h = React.createElement
    const { useState, useEffect, useRef, useCallback, useMemo } = React

    const NS = "filmStudio"
    const PANEL_ID = "film-studio"
    const STORAGE_KEY = "dsh-film-studio:project"
    const CLIENT_BUILD_VERSION = "1.18.27"
    const DESKTOP = typeof window !== "undefined" && window.location?.protocol === "dsh-app:"
    const DEFAULT_ETHNICITY_PRESETS = [
      "东亚裔",
      "欧洲裔",
      "阿拉伯裔",
      "非洲裔",
      "南亚裔",
      "拉美混血",
      "东南亚裔",
      "人类（架空）",
      "精灵",
      "矮人",
      "兽人",
      "仿生人 / 机械改造人",
    ]
    const DEFAULT_CULTURAL_STYLE_PRESETS = [
      "现代都市商务",
      "现代街头休闲",
      "中式古装（汉服/唐宋/仙侠）",
      "民国复古 / 老上海",
      "维多利亚 / 欧式古典礼服",
      "中东传统服饰",
      "赛博朋克 / 未来机能风",
      "废土 / 末世生存风",
      "西幻贵族 / 骑士铠甲",
    ]

    // ---------------------------------------------------------------- copy ---
    const planningLabels = {
      title: ['生产统筹','Production planning'],
      revise:['逐句修订与原文对照','Compare and edit lines'],approveChange:['确认以此句替换原句并重新计时','Approve this replacement and recalculate timing'],
      timbre:['音色','Timbre'],accent:['口音','Accent'],voiceHint:['可在此设定每位角色的基础声音，留空沿用原文。未指定的音色需配音前确认。','Set a voice per character or leave blank to inherit from source. Confirm unspecified voices before recording.'],
      fixSource: ['核对备选文字 · 修改下方原文后重新解析，不修改源文件。','Resolve alternatives below, then analyze again. The source file is unchanged.'],
      reparse: ['应用修订并重新解析','Apply corrections & recheck'], unverified:['未核实','Unverified'],
      modality:['生成模态','Generation mode'],auto:['按模型自动选择','Model default'],
      aspect:['视频画幅','Video aspect'],referenceStyle:['挂图标记','Reference syntax'],
      manualRefs:['手动挂图 · @ 标记','Manual references · @ markers'],nativeRefs:['厂商原生语法','Vendor-native syntax'],
      durationBudget:['单镜时长偏好','Preferred clip length'],automaticPace:['自动编排','Auto pacing'],
      budgetHint:['时长偏好只影响节奏，不删台词。单片上限和严格控时另行设置。','Pacing is a preference, not permission to cut lines. Set a hard clip limit or a timed edit separately.'],
      preflight:['拍摄前核对：逐镜检查机位、视线、动作落点与素材清单。镜头承接只说明动作和空间连续，不会自动上传上一镜尾帧。','Before production, verify camera, eyelines, action endpoints and attachments. Continuity notes do not automatically upload the previous end frame.'],
      spatial:['拍摄前核对','Shot preflight'],cameraPosition:['机位与景别','Camera and framing'],transition:['剪辑接点','Edit point'],layout:['空间位置','Layout'],
      slate:['摄影说明','Cinematography notes'],optics:['摄影字段（optics）','Optics fields'],
      slateHelp:['camera_anchor 是摄影机相对谁或哪个地标的位置，camera_facing 是朝向。optics 内依次核对 focal_length 焦段（如 50mm）、aperture 光圈（如 f/2.8）、camera_height 机位高度、camera_angle 拍摄角度、shot_size 景别、framing_must_include 必须入画的主体及接触点、camera_motion.primary 主运镜。','camera_anchor locates the camera relative to a person or landmark; camera_facing specifies its direction. In optics check focal_length (e.g. 50mm), aperture (f/2.8), camera_height, camera_angle, shot_size, framing_must_include (subjects and contacts), and camera_motion.primary (main move).'],
      action:['可见动作','Visible action'],continuity:['承接约束','Continuity'],review:['复核项','Review notes'],
      spatialConflict:['本镜另有正文修订。重新审核后，请核对正文是否跟随机位和接点更新。','This clip also has a manual prompt. Verify that it reflects the revised camera and edit point after rechecking.'],
      execution:['本次岗位执行记录','Role activity for this run'],executionHint:['只显示本次返回的执行证据。本地规则处理不等于独立岗位调用或人工审批。','Only the returned activity is shown. Local checks are not independent role runs or human approvals.'],
      noExecution:['没有返回岗位执行记录，不能确认任何岗位已运行。','No role activity was returned. No execution can be confirmed.'],
      checkProject:['按正式项目岗位核对','Check saved project roles'],projectLinked:['已关联当前项目。编辑原文会解除关联；只读核对不会启动岗位或批准交付。','Linked to the active project. Editing the source unlinks it. This read-only comparison never runs roles or approves deliveries.'],
      notCurrent:['非当前有效交付','Not a valid current delivery'],approvedLock:['本镜已使用正式审批的空间交付。需要更改时，请退回原岗位处理。','The approved spatial handoff is read-only. Send it back to its role for changes.'],
      copyProposal:['载入提案供手动修订','Load proposal for manual editing'],repairProposal:['提案仍有复核问题，不可直接采用。请修订后再审核。','Outstanding issues prevent direct adoption. Edit and recheck the proposal first.'],
      staleProject:['项目或剧本已变化，请重新取当前项目剧本，或编辑文本解除关联。','The project or script has changed. Reload the project script or edit the text to unlink it.'],
      handoffs:['正式项目岗位交接','Saved role handoffs'],handoffHint:['如缺正式交付、上游变更或未审批，请前往剧组页完成岗位运行与人工审核，再返回这里重新核对。','For missing, stale or unapproved outputs, open crew approvals to run and review the affected roles, then recheck here.'],goCrew:['前往剧组页 · 生产审批与提示词交付','Open crew approvals & prompt delivery'],
      spatialReview:['AI 分镜会审（发送所选镜头及相邻接点）','AI shot review (send selected clips and adjacent edit points)'],blockedSelection:['所选镜头存在未解决的空间约束或缺少交付，暂不能 AI 成文。请先核对后重新编排。','Selected clips have unresolved spatial constraints or missing deliveries. Resolve them and replan before AI writing.'],
      proposal:['查看会审提案（未采用）','Review proposed lock (not applied)'],applyProposal:['核对后采用提案','Apply reviewed proposal'],manualLock:['手动编辑空间锁 JSON（可选）','Edit spatial lock JSON (optional)'],applyLock:['应用空间锁','Apply spatial lock'],cancelLock:['放弃此次 JSON 编辑','Discard JSON changes'],
      lockHint:['仅提交结构化对象，采用后须重新编排与审计。此操作不代表岗位批准。','Submit an object, then replan and audit it. This is not a role approval.'],lockPending:['请先应用或放弃空间锁编辑。','Apply or discard pending lock edits first.'],invalidLock:['请填写有效的 JSON 对象。','Enter a valid JSON object.'],
      'status.local':['本地处理','Local processing'],'status.not_run':['未运行','Not run'],'status.blocked':['已阻断','Blocked'],'status.partial':['部分执行','Partial'],'status.reviewed':['已复审','Reviewed'],
      assetHint:['必选与备选是制作计划，不代表素材已生成、上传或获批。','Required and optional labels indicate planned use only, not generation, upload or approval.'],
      requiredAsset:['必选','Required'],optionalAsset:['备选','Optional'],boundAsset:['分片已引用','Referenced by clips'],
      assetSummary:['原稿中的角色、场景和道具','Characters, settings and props from source'],
      allowTrim:['允许精简对白','Allow trimming'],allowNewEvents:['允许新增事件','Allow new events'],allowDubbing:['允许后期配音','Allow post dubbing'],
      intro: ['默认一键运行文字草稿。也可仅离线预检，或在项目页逐岗审批。打开页面不会发起模型调用。','Generate a text draft in one run, check offline, or review formal roles in Projects. Opening this panel does not invoke a model.'],
      creativeBrief:['改编要求与资产上限（可选）','Adaptation and asset limits (optional)'],
      creativeGoal:['改编目标','Adaptation goal'],onScreen:['出镜人物','Visible characters'],offScreen:['仅发声人物','Offscreen voices'],
      audience:['观众需知的关键词，用逗号分隔','Audience cues, comma separated'],
      audienceEvidence:['关键词逐字检索，仍须核对画面与声音','Exact cue matches. Verify the picture and sound.'],
      spokenMatch:['台词','Dialogue'],promptMatch:['投喂正文','Copy prompt'],
      lockedLines:['保留原句，每行填写“姓名：台词”或“姓名（画外音）：台词”','Locked source lines, one per line as Name: line or Name (OS): line'],
      max_a_tier_characters:['主要人物上限','Lead limit'],max_core_scenes:['场景上限','Scene limit'],max_core_props:['道具上限','Prop limit'],
      finalText:['下载文件全案验收','Combined file check'],sectionsMissing:['缺少章节','Missing sections'],
      unreadable:['格式或证据待核','Format or evidence to check'],channelPending:['渠道待核','Channel review'],
      'delivery.blocked':['阻断','Blocked'],'delivery.review_required':['待复核','Review required'],'delivery.passed':['通过','Passed'],
      jsonFailure:['最近一次 JSON 解析失败 · 请求','Last JSON failure · request'],
      jsonComplete:['已确认返回，格式无效','Completed response with invalid JSON'],
      jsonUnknown:['响应完整性未确认','Response completeness unconfirmed'],
      jsonOffset:['字符偏移','Character offset'],costMissing:['未返回费用','Cost unavailable'],
      settlementHint:['已暂停重复提交。请按运行编号查看调用记录，并到模型服务核对任务和账单。另开草稿并启动会产生新的请求。','Resubmission paused. Check the run trace and provider task and billing records. Starting another run sends new requests.'],
      adaptationBrief:['拉片限定改编要求（可选，仅改所列内容）','Optional adaptation brief for an analysis (change only what you specify)'],
      storyMode:['创作入口','Creative workflow'],
      'storyMode.auto':['自动识别素材','Detect source type'],
      'storyMode.original':['拉片 → 保留核心改写','Adapt while preserving the original story'],
      'storyMode.faithful':['原稿 → 忠实故事','Faithful story from source'],
      'storyMode.direct':['定稿剧本或分镜 → 直接制作','Use finished screenplay or storyboard'],
      autoStoryHint:['纯拉片分析按原作核心改写，保留钩子、递进与结尾。故事和带剧本的拉片保留可识别的原话。定稿剧本、分镜及已编辑镜头直接制作。','Adapt analyses around the original hook, progression and payoff. Stories and analyses with scripts preserve identified lines. Finished scripts, storyboards and edited shots go straight to production.'],
      eventTiming:['编号时窗','Numbered event timing'],
      fixedEvents:['保留原时码','Keep source timecodes'],
      flexibleEvents:['允许同场调节切点，保持总时长','Allow cuts to move within a scene at fixed total length'],
      directHint:['沿用剧本或分镜直接预排，跳过故事重建与故事圣经提取。','Plan directly from the script or shots, skipping story development and bible extraction.'],
      originalHint:['保留原作人物关系、困境、开场钩子、叙事节奏和结尾回收。可按片长精简对白和次要桥段，逐项对照原稿复核。','Keep the original relationships, conflict, hook, pacing and payoff. Dialogue and minor scenes may be shortened. The draft is checked against the source.'],
      faithfulHint:['按原稿重建故事，锁定原话。片长无法容纳时会给出差额。','Reconstruct the story and preserve the original speech. Timing conflicts show the shortfall.'],
      autoStory:['下载故事正文','Download story'],autoBible:['下载圣经与审核','Download bible and reviews'],
      storyBeats:['节拍数','Beats'],storyRevisions:['故事与剧本返修','Story and script revisions'],
      storyPass:['通过','Passed'],storyPending:['未通过或未完成','Pending or blocked'],
      autoTitle:['一键生产 · 文字草稿','One-click text production'],approvalMode:['生产方式','Workflow'],
      autoMaxRequests:['模型请求上限（1–1000，留空不限）','Request cap (1–1000, blank for no cap)'],autoPasses:['自动返工轮数上限','Maximum repair passes'],autoUnlimited:['不限','Unlimited'],
      autoBadLimits:['请求上限请留空或填 1–1000 的整数；返工轮数为 0–4。','Leave the request cap blank or enter an integer from 1 to 1000. Repair passes must be 0 to 4.'],
      autoLimitHint:['请求次数不等于费用上限。返工轮数为 0 时仍会生成和审核初稿。','A request cap is not a spending limit. Zero repair passes still allows the initial draft and review.'],
      autoRaise:['提高总请求上限后手动继续（最多 1000）','Raise total cap to resume manually (up to 1000)'],autoRaiseInvalid:['请输入高于已用次数且不超过 1000 的整数。','Enter an integer higher than the used count, up to 1000.'],
      eventSheet:['核心剧情事件清单（可选）','Required story events (optional)'],
      eventEntered:['已填写','Entered'],
      eventHint:['每行一个事件，按示例用全角符号分隔。留空时按原稿和制作记录核查可识别线索。清单只用于本次启动，续跑沿用原清单。','One event per line. Use full-width separators as shown. Without a list, only detectable clues are checked. Resumes retain the original list.'],
      eventExample:['E1｜声音｜门铃声、门铃响起\nE2｜动作｜递给、交给｜主体＝小夏｜对象＝信封｜前置＝E1','E1｜声音｜doorbell rings\nE2｜动作｜hands over｜主体＝Anna｜对象＝letter｜前置＝E1'],
      eventLocated:['正文或后配已定位','Located in prompts or post'],
      'eventScope.task':['含任务清单','Task list included'],'eventScope.internal':['文本线索','Text clues'],'eventScope.unverified':['无独立事件依据','No event evidence'],
      eventBlocked:['剧情阻断','Blocking event findings'],eventReview:['剧情待核','Events to review'],
      autoAssigned:['已分配事件','Events assigned'],autoMatched:['对白匹配','Dialogue matched'],
      autoFallback:['预排占位','Plan placeholders'],autoSkipped:['未执行岗位','Skipped roles'],autoFirstBlock:['首个阻断岗位','First blocked role'],
      autoTokenSplit:['输入 / 输出 Token','Input / output tokens'],autoOverLimit:['输出超出请求上限','Output above requested cap'],
      autoTiming:['预排 / 目标秒数','Planned / target seconds'],autoTimingDelta:['时长差','Time difference'],autoSpeechRisk:['发声窗口风险','Speech window risks'],
      'run.skipped':['未执行','Skipped'],
      autoReviewed:['终审通过片段','Clips passing model review'],autoCopyable:['可复制草稿','Copyable drafts'],
      autoUnapproved:['未经人工批准','Not manually approved'],autoNotVerified:['动作语义未核实','Action meaning unverified'],
      autoCeiling:['已达到 1000 次上限，不能再增加。','The maximum of 1000 requests has been reached.'],autoRequests:['请求','Requests'],autoMissingUsage:['未回报用量的请求','Requests without reported usage'],autoFailures:['失败','Failed'],
      autoSaved:['已保存断点 · 已完成 / 总数','Saved checkpoints · completed / total'],autoStop:['停止原因','Stop reason'],autoRaw:['原始用量记录','Raw usage data'],
      autoMethods:['案例方法与问题反查','Case methods and diagnostics'],autoMethodPlan:['生成参考','Planning'],autoMethodFix:['问题反查','Diagnosis'],
      autoMethodOpen:['待核问题匹配','Local matches for open issues'],
      methodEngineering:['工程与评测（仅本地检查）','Engineering and evaluation (local only)'],
      methodLibrary:['创作方法库','Production methods'],methodSearch:['搜索问题、方法或来源','Search problems, methods or sources'],
      methodStage:['适用环节','Stage'],methodAll:['全部','All'],methodRead:['读稿','Reading'],methodTime:['时序','Chronology'],
      methodStory:['故事','Story'],methodScript:['剧本','Screenplay'],methodShot:['分镜','Storyboard'],methodPrompt:['提示词','Prompts'],
      methodGuide:['可按问题查找方法和反例，例如“发声窗口”“交接”“轴线”。搜索只在本地进行，不会启动任务。','Search locally by problem, method, or source. Search does not start a job.'],
      methodNoResults:['没有匹配的方法，试试其他关键词。','No matches. Try another keyword.'],methodCheck:['怎样验证','How to check'],
      autoMethodHint:['次数按模型请求统计。待核问题可在本地匹配，不计入请求。引用次数不代表采纳或验证通过。','Counts reflect model requests. Local matches for open issues are excluded. Counts do not imply adoption or verification.'],
      autoCraft:['下载创作审核记录','Download creative review'],autoBoard:['下载分镜草稿','Download storyboard draft'],autoImages:['下载逐镜图像提示词','Download image prompts'],autoPreview:['下载预览与缺项记录','Download preview and gaps'],
      reviseShot:['本镜全部字段','Entire shot'],
      'autoPhase.generation':['生成','Generation'],'autoPhase.review':['审核','Review'],autoScript:['下载剧本草稿（Markdown）','Download screenplay draft (Markdown)'],autoZip:['下载技术归档（含运行记录 ZIP）','Download all drafts and records (ZIP)'],
      automatic:['全自动草稿（默认）','Automatic draft (default)'],checkpoints:['关键节点暂停','Pause at checkpoints'],formal:['正式逐岗审批','Formal role review'],
      unattended:['无人值守 · 自动文字验收','Unattended · automatic text checks'],
      unattendedHint:['自动生成草稿，另请模型逐镜核对原稿、台词、动作和素材引用，再由程序严格回读。','After drafting, a separate model pass checks the source, lines, actions and asset references shot by shot. The plugin then validates the export.'],
      unattendedScope:['只验收文字和引用记录。图片、录音与成片未经验证，正式交付仍需人工批准。','Checks cover text and references only. Images, recordings and video remain unverified. Formal delivery requires human approval.'],
      unattendedMaxRequests:['模型请求总上限（1–1000，留空用 105）','Total request cap (1–1000, default 105)'],
      unattendedBudget:['生成、返工、独立复核和续跑共用同一请求上限。按请求计数，实际费用以供应商账单为准。','Drafts, repairs, independent review and resumed work share one request cap. The provider determines actual charges.'],
      unattendedResume:['宿主重启后，任务可从安全断点自动续跑，最多 2 次。若有未结算请求且计费状态不明，系统将停止任务并禁止自动或手动续跑。请先核对供应商的请求记录和账单，避免重复计费。','The host can resume this run from a safe checkpoint after a restart, up to twice. If a pending request may have been billed, the system stops this run and blocks both automatic and manual resumption. Check the provider’s request history and bill to avoid duplicate charges.'],
      unattendedKeepId:['浏览器只自动保存最近的运行编号。刷新本页仅查询进度，宿主按本次授权处理重启续跑。','The browser remembers recent run IDs only. Reloading checks status. Host restarts follow this run’s authorization.'],
      unattendedRevision:['改稿副本不继承无人值守授权。','Revision copies do not inherit unattended authorization.'],
      'unattended.production':['正在制作文字草稿','Drafting text'],'unattended.audit':['正在独立复核与回读','Independent review and validation in progress'],
      'unattended.passed':['自动文字验收通过','Automated text checks passed'],'unattended.stopped':['自动文字验收已停止，尚未通过','Automated text checks stopped without a pass'],
      'unattended.pending':['自动文字验收结果待确认','Automated text checks unconfirmed'],
      unattendedRestarts:['重启后自动续跑次数','Automatic resumptions after restart'],
      unattendedReview:['下载独立复核记录','Download independent review'],unattendedOriginal:['下载验收前底稿','Download pre-audit draft'],
      automaticHint:['启动后自动分镜、执行与复核，不逐镜确认。草稿不等于批准或发布。','Run planning and review without confirming every shot. A draft is not approval or publication.'],
      checkpointHint:['到关键节点会暂停。继续仅恢复草稿任务，不批准岗位或正式交付。','Pauses at key checkpoints. Continuing resumes drafting only, not role approval or formal delivery.'],
      formalHint:['正式审批使用已保存的项目和原剧组入口；不会自动提交本页输入。','Use a saved project and the existing crew screen for formal approval. Nothing here is sent automatically.'],
      autoBoundary:['启动或继续会通过 DSH 向所选文本模型发送原稿、制作设置及必要的中间资料，可能多次调用并按供应商计费。仅生成文字，不生成图片、音频或视频，不覆盖已审批内容。旧包仅用于下方离线预检。','Starting or resuming sends source, settings and required work products via DSH to the selected text model. Multiple calls may incur provider charges. Text only: no images, audio, video or replacement of approved work. Prior packs are only used by offline checks below.'],
      autoModel:['文本模型','Text model'],autoCustom:['指定其他模型','Specify another model'],autoNoModel:['请选择可用模型或填写提供方和模型 ID。','Select a model or enter provider and model IDs.'],
      autoProvider:['提供方 ID','Provider ID'],autoModelId:['模型 ID','Model ID'],autoSource:['使用上方原稿启动','Start from source above'],autoProject:['直接使用当前项目启动','Start from current project'],
      autoRun:['运行编号','Run ID'],autoActive:['当前任务基于启动时的原稿与设置，编辑页面不会改动这个任务。','This run uses the original input and settings captured at start. Edits on this page do not change it.'],
      reviseStage:['按阶段修改草稿','Revise a draft stage'],reviseRole:['选择阶段','Stage'],reviseMode:['修改方式','Method'],
      reviseReferences:['当前引用镜头','Current shot references'],traceProblems:['退回字段与依据','Fields and review evidence'],
      reviseField:['定位内容','Field'],reviseAll:['整个岗位','Whole stage'],revisePrior:['原文','Current value'],
      reviseLocal:['直接改文字','Edit text locally'],reviseModel:['向模型下达指令','Give the model instructions'],
      reviseText:['修改后的完整文字','Full replacement text'],reviseInstruction:['修改指令','Revision instructions'],
      reviseSave:['保存副本，不调用模型','Save a copy without a model call'],reviseRun:['调用模型返修并继续','Revise with model and continue'],
      reviseHint:['新建副本，原稿保留。受影响的下游结果须重新核验，沿用原模型和累计预算。','Keeps the original. Dependent stages require rechecking. The copy inherits the model and budget usage.'],
      reviseTicket:['按终审工单调用模型修订','Revise with model using final review'],
      reviseParent:['查看原任务','View parent run'],reviseReview:['调用模型复核并继续','Review with model and continue'],
      reviseWait:['本地修订已保存，尚未复核。继续时将调用模型复核并处理后续环节。','Local change saved. Continuing will invoke model review and downstream work.'],
      reviseDiff:['查看修订前后','Compare revision'],reviseAfter:['修订文字','Revised text'],reviseAffected:['需重新核验的岗位','Stages to recheck'],
      reviseCost:['含原任务请求数','Includes parent requests'],reviseFull:['请求额度用尽，仍可直接保存文字。','Request limit reached. Local edits are still available.'],
      autoHistory:['按运行编号恢复查看','Reopen by run ID'],autoCheck:['查询进度','Check progress'],autoResume:['从断点继续','Resume checkpoint'],autoCancel:['停止后续任务','Stop further work'],
      autoNew:['新建另一份草稿','Start another draft'],autoKeepId:['本机只自动记录最近的运行编号，不保存原稿。刷新或重新打开只查询进度，不会自动续费运行。','Only recent run IDs are stored automatically in this browser, not source text. Reopening only checks status and never automatically resumes paid work.'],
      autoStorage:['无法保存运行编号。请复制它以便恢复。','Unable to store this run ID. Copy it to recover later.'],autoInvalidId:['运行编号应为 16–80 位英文、数字、横线或下划线。','Use a run ID with 16–80 letters, digits, hyphens or underscores.'],
      autoUncertain:['未能确认服务状态。请先查询原编号，不要重复发起任务。','Could not verify server status. Check the original run ID before submitting again.'],
      autoProgress:['岗位进度','Role progress'],autoIssues:['需核对事项','Review items'],autoUsage:['用量（以供应商账单为准）','Usage (provider billing prevails)'],autoArtifacts:['岗位产物','Role outputs'],
      autoScenes:['场景进度 · 已交镜数 / 计划镜数','Scene progress · delivered / planned'],autoCompare:['返工前后 · 修复 / 退步 / 净增','Revision · fixed / regressed / net'],autoProtected:['已保留返工前整版草稿，候选单独下载','Previous full draft retained; candidate available separately'],autoCooldown:['服务暂时不可用，正在退避，保留进度','Service cooldown; progress saved'],
      autoGrade:['主下载：可核对 / 阻断（非审批）','Main download: ready for review / blocked (not approval)'],autoPartial:['仅列前','Showing first'],
      readingAudit:['阅读版文件验收','Reading file checks'],readingText:['文字 ','Text '],readingChannel:['渠道 ','Channel '],
      readingCompile:['编译来源 ','Compiler '],readingMaterials:['实图 ','Images '],readingProvider:['实投 ','Submission '],
      readPass:['通过','passed'],readBlock:['有阻断','blocked'],readReview:['待核','review required'],readSkip:['不适用','not applicable'],
      readUnknown:['未核验','unverified'],readMatch:['已匹配','matched'],readNotRun:['未执行','not run'],
      autoReading:['下载全量包阅读版（Markdown 草稿）','Download full reading draft (Markdown)'],autoMarkdown:['下载提示词草稿包','Download prompt draft'],autoAll:['下载本次全部记录 JSON','Download all run data (JSON)'],autoDownload:['下载岗位数据','Download role data'],autoMissing:['未返回提示词包。可下载已有记录，查看缺项。','No prompt pack returned. Download existing records to inspect gaps.'],
      'run.running':['运行中','Running'],'run.blocked':['已阻断，需核对','Blocked — needs review'],'run.draft':['文字草稿已生成','Text draft available'],'run.paused':['已暂停','Paused'],'run.cancelled':['已停止','Cancelled'],'run.failed':['运行失败','Failed'],
      open: ['打开生产统筹','Open production planning'],
      source: ['原始资料','Source'], confirm: ['资料确认','Verify source'], permissions: ['改编与锁定','Adaptation'], ledger: ['对白与事件','Ledgers'], master: ['导演母版','Director master'], clips: ['模型分片','Clips'], assets: ['资产与声音','Assets & audio'], audit: ['审计与导出','Audit & export'], history: ['草稿历史','Drafts'],
      original: ['故事、剧本或综合资料 · 最多 15 万字符','Story, screenplay or mixed material · up to 150k characters'],
      pack: ['可选：待核对的旧提示词包 · 最多 40 万字符','Optional: previous prompt pack · up to 400k characters'],
      import: ['导入 UTF-8 文本（TXT、Markdown、JSON、SRT、VTT、CSV、TSV、Fountain）','Import UTF-8 text (TXT, Markdown, JSON, SRT, VTT, CSV, TSV, Fountain)'], invalid: ['请检查文件类型和字符上限，使用非空的 UTF-8 纯文本。','Check the file type and character limit. Use non-empty UTF-8 plain text.'],
      script: ['取当前项目剧本','Use project script'], desk: ['取独立生产正文','Use standalone text'], next: ['下一步','Next'], back: ['上一步','Back'],
      plan: ['离线解析与预检','Analyze offline'], retry: ['重新编排与审计','Replan and audit'], dirty: ['内容已修改，重新编排后才能导出或发送 AI。','Changes pending. Replan before exporting or sending clips to AI.'],
      busy: ['处理中…','Working…'], evidence: ['原文与行号','Source & line numbers'], sections: ['资料分区','Sections'], accepted: ['已核对资料及原文对应；这不代表项目审批。','I checked the source and its mapping. This is not project approval.'],
      type: ['资料类型','Source type'], dialogues: ['对白','Dialogue'], events: ['剧情事件','Events'], shots: ['参考镜头','Reference shots'], characters: ['人物','Characters'], scenes: ['场景','Locations'], props: ['道具','Props'], targetSec: ['目标片长（秒，留空沿用原稿）','Target seconds (blank uses source)'], maxSec: ['单片上限（秒，留空按模型）','Max clip seconds (blank uses model)'],
      mode: ['改编权限','Adaptation mode'], faithful: ['忠实原稿','Faithful'], director: ['导演优化','Director edit'], timed: ['严格控时','Timed'], free: ['自由改编','Free adaptation'], locks: ['保护项目（勾选即锁定）','Protected facts (checked = locked)'],
      dialogue: ['对白原文','Original lines'], identity: ['人物身份','Identity'], appearance: ['外貌','Appearance'], relationships: ['人物关系','Relationships'], costume: ['服饰','Wardrobe'], toneStyle: ['影调风格','Visual style'], voice: ['基础音色','Voice'], quantity: ['道具数量','Quantity'], revealOrder: ['揭示顺序','Reveal order'], shotCount: ['原镜数','Shot count'], shotDuration: ['原时长','Shot duration'], camera: ['原运镜','Camera'],
      audioMode: ['声音方式','Audio mode'], native_sync: ['原生同步','Native sync'], silent_for_dubbing: ['静音待配音','Silent for dubbing'], post: ['后期制作','Post-production'], mute: ['完全静音','Mute'], musicMode: ['配乐方式','Music mode'], native: ['原生生成','Native'], none: ['不配乐','None'],
      vendor: ['目标视频模型','Video model'], reset: ['撤销该片修改','Revert clip edits'], time: ['总时长（秒）','Total seconds'], min: ['最低秒数','Minimum seconds'], duration: ['时长（秒）','Seconds'], prompt: ['厂商原文（编辑后重新编译）','Native prompt (recompile after editing)'], copyBound: ['投喂正文 · 固定绑定（点击全选）','Bound prompt (click to select)'],
      assetsList: ['资产、局部与变体','Assets, details & variants'], timeline: ['道具状态','State changes'], voices: ['角色声音','Voices'], musicTimeline: ['配乐时间线','Music timeline'], tracks: ['逐片声音','Audio tracks'], bindings: ['素材绑定','References'],
      polish: ['AI 成文与复审（发送所选镜头）','AI write & review (send selected clips)'], select: ['选择会审或成文（最多 4 片）','Select for review or writing (up to 4)'], polished: ['AI 已成文，待人工核对','AI draft · review needed'], writer: ['会审与成文模型','Review and writing model'],
      old: ['旧包核查 · 原文未修改','Previous pack · unchanged'], current: ['当前方案','Current plan'], locate: ['定位','Locate'], missing: ['未覆盖','Missing'], duplicates: ['重复','Duplicates'], empty: ['暂无记录','No entries'], affected: ['调整资料、锁或模型会使分片修改失效，建议先保存草稿。','Source, lock or model changes invalidate clip edits. Save a draft first.'],
      save: ['保存本地草稿','Save local draft'], local: ['仅主动保存原文、旧包、选项与修改；限当前浏览器，恢复后需离线复核，不自动发送。','Only manual saves store the source, old pack, options and edits in this browser. Recheck offline after restoring. Nothing is sent automatically.'],
      saved: ['已保存到当前浏览器','Saved in this browser'], restore: ['恢复并替换当前工作稿','Restore and replace working draft'], storage: ['无法读写本地草稿，请检查浏览器权限或空间。','Local draft unavailable. Check browser permissions and space.'], clear: ['清空工作稿','Clear working draft'],
      create: ['转为新项目','Create new project'], projectName: ['新项目名','New project name'], asBrief: ['仅将原文作为新项目简介，不写入剧本。','Use source as project brief only; no screenplay will be added.'], asScript: ['仅将下方提取剧本保存为新项目的未审批剧本。','Only the extracted script below will be saved as an unapproved screenplay in a new project.'],
      partial: ['已创建新项目，但剧本未保存；请在该项目中重试，勿重复创建。','Project created, but script was not saved. Retry inside the project; do not create it twice.'], draft: ['仅为生产草稿，不代表正式交付或审批。','Production draft only, not approved or final.'], export: ['导出草稿','Export draft'], details: ['查看详情','Details'],
    }
    const planCopy = index => Object.fromEntries(Object.entries(planningLabels).map(([key,pair])=>[`planning.${key}`,pair[index]]))
    const zh = {
      ...planCopy(0),
      panel: "影视工作室",
      title: "AI 影视工作室",
      subtitle: "项目 · 故事 · 剧本 · 拆解 · 剧组 · 分镜提示词 · 审核，一站式制作流程",
      refresh: "刷新",
      refreshing: "刷新中…",
      loading: "正在连接影视网关…",
      close: "关闭",
      save: "保存",
      saving: "保存中…",
      cancel: "取消",
      add: "添加",
      delete: "删除",
      viewRaw: "查看原始数据",
      hideRaw: "收起原始数据",
      empty: "暂无数据",
      none: "—",
      updated: "最后刷新",
      gatewayMissing: "未配置网关令牌",
      gatewayMissingHint: "在 ~/.dsh/film-studio.token 写入网关令牌，或设置 FILM_STUDIO_API_TOKEN，然后重启 DSH。",
      selectProjectFirst: "请先选择一个项目",
      project: "项目",
      projects: "项目",
      stage: "阶段",
      status: "状态",
      actions: "操作",
      details: "详情",
      count: "数量",
      created: "创建时间",
      updatedAt: "更新时间",
      kind: "类型",
      path: "路径",
      size: "大小",
      id: "ID",
      name: "名称",
      description: "描述",
      notes: "备注",
      reviewer: "审核人",
      decision: "结论",
      history: "历史",
      time: "时间",
      all: "全部",

      "tab.projects": "项目",
      "tab.prepare": "独立生产",
      "prepare.title": "从已有内容开始",
      "prepare.hint": "无需建项目，可从故事、剧本或分镜开始，逐步生成文字资料和提示词。粘贴内容或导入 TXT、Markdown、JSON。「交给下一步」只在本页填入上一步的结果，不会自动生成或保存到项目。生成时向所选编写模型提交文本和结构数据，不生成图片、音频或视频。",
      "prepare.stage": "本次要做什么",
      "prepare.story": "拉片或概要 → 故事与人物小传",
      "prepare.screenplay": "完整故事 → 文学剧本",
      "prepare.breakdown": "剧本 → 分镜脚本",
      "prepare.plan": "已有分镜 → 按模型重新规划",
      "prepare.assets": "分镜 → 资产与声音设计",
      "prepare.prompts": "分镜 → 完整提示词包",
      "prepare.input": "上一步的内容",
      "prepare.import": "导入文本文件",
      "prepare.useShots": "载入当前项目分镜",
      "prepare.useScript": "载入当前项目剧本",
      "prepare.readStory": "先读完整故事",
      "prepare.profileOnly": "已有正文，只补档案",
      "prepare.keepStory": "保留本稿并补档案",
      "prepare.preserveStory": "按完整正文编剧，保留原文，只补档案",
      "prepare.run": "生成本步产物",
      "prepare.next": "交给下一步",
      "prepare.loaded": "上一步的结果已填入下方，当前步骤：",
      "prepare.continue": "本步尚未生成。确认模型和设置后，点击下方「生成本步产物」，结果会显示在本页按钮下方。",
      "prepare.writer": "编写模型（LLM）",
      "prepare.video": "目标视频模型",
      "prepare.compare": "额外对比模型（各自独立规划，可能增加模型调用）",
      "prepare.image": "目标图片模型",
      "prepare.audio": "目标配音模型",
      "prepare.music": "目标配乐模型",
      "prepare.polish": "使用编写模型润色提示词（额外调用）",
      "prepare.result": "本步产物",
      "prepare.baseline": "按模型上限自动规划",
      "prepare.waiting": "正在处理文本…",
      "prepare.badFile": "请使用 2 MiB 以内的 TXT、MD 或 JSON 文本文件。",
      "prepare.badResult": "未得到可用的产物，请检查输入或更换编写模型。",
      "prepare.downloadError": "无法下载，请复制下方正文或结构化结果。",
      "prepare.review": "结果待修复，请查看问题后再交接。",
      "bible.title": "全剧资产设定圣经 · 编剧前审核",
      "bible.guide": "可直接修改下方 JSON。world 世界观、characters 人物、scenes 场景、props 道具、timeline 时间线。请分别核对 nationality 国籍、nation 民族、ethnicity 族裔、race 种族、culture 文化和 species 物种，不要根据姓名或外貌推断身份。",
      "bible.timeline": "时间线快照（生成时）",
      "bible.date": "日期",
      "bible.scene": "场景",
      "bible.season": "季节",
      "bible.age": "人物周岁",
      "bible.unknown": "待核实",
      "bible.editor": "资产圣经 JSON",
      "bible.hint": "时间线按事件填写 date 日期、scene 场景、season 季节、characters 出场人物、props 道具、changes 状态变化。修改后请重新确认。转交的新版由服务端在生成剧本前重新校验并计算周岁。",
      "bible.changed": "下方为编辑稿；生成时的快照、问题及原始导出未随编辑更新。",
      "bible.invalid": "JSON 格式有误：请检查引号、逗号和括号。",
      "bible.shape": "需要一个 JSON 对象，其中 world 为对象，characters、scenes、props 和 timeline 为数组。",
      "bible.confirm": "我已核对当前资产圣经和时间线，确认交给编剧。",
      "bible.original": "原始故事输出",
      "bible.export": "导出编辑稿 JSON",
      "prepare.replan": "用此版重新规划",
      "prepare.exportVariant": "导出此模型的提示词包",
      "tab.screenplay": "剧本",
      "tab.dialogue": "台词",
      "tab.ai": "剧本审核",
      "tab.extract": "拆解与设置",
      "tab.workbench": "分镜工坊",
      "tab.wbSetup": "分镜设置",
      "tab.wbCrew": "岗位（可选）",
      "tab.wbAssets": "1 分镜资产",
      "tab.wbShots": "2 分镜提示词",
      "tab.wbContinuity": "3 连续性",
      "tab.cast": "人物物品",
      "tab.storyboard": "分镜表",
      "tab.review": "审核",
      "tab.system": "系统",
      "tab.optional": "可选",
      "tab.groupFlow": "主流程",
      "tab.groupData": "辅助资料",
      "tab.groupSystem": "学习",
      "tab.learning": "投喂学习",
      "tab.scrollLeft": "向左滚动页签",
      "tab.scrollRight": "向右滚动页签",
      "tab.crew": "虚拟剧组",
      "crew.title": "虚拟剧组 · 12 个专业岗位",
      "crew.hint": "按 V2.0 工业化流程逐岗位运行：每个岗位都有固定 System Prompt、上游依据、输出契约和模型路由；结果按项目版本化保存。",
      "crew.refresh": "刷新岗位状态",
      "crew.loading": "正在读取剧组状态…",
      "crew.needProject": "先选择一个项目，再运行剧组岗位。",
      "crew.run": "运行本岗位",
      "crew.running": "运行中…",
      "crew.model": "岗位模型",
      "crew.input": "补充输入 / 修改要求",
      "crew.inputPlaceholder": "例如：只保留第 1 集；按 9:16 竖屏；本镜改成雨夜…",
      "crew.output": "岗位交付",
      "crew.noOutput": "还没有交付。",
      "crew.parseError": "模型返回的 JSON 无法解析，已保留原始文本，可在交付区查看。",
      "crew.runDone": "岗位交付已保存",
      "crew.runFailed": "岗位运行失败",
      "crew.updated": "更新于",
      "crew.upstream": "上游依据",
      "crew.flow": "流程",
      "crew.globalRules": "全局规则：LOCKED/EDITABLE/TEMPORARY 三层数据；画面纯净；3–5 秒单镜；I2V/R2V 双轨；越权禁止。",
      "crew.roleStatus": "岗位状态",
      "crew.statusRevision": "这不是系统报错，是审核结论：当前交付需要修改后才能进入回填流程。下面是具体问题和建议；如果只看到状态、没有具体问题，点「让 AI 补全问题清单」。",
      "crew.statusApproved": "审核通过，可以继续进入下一步。",
      "crew.statusLocked": "该项已锁定，不要再改；改之前先解锁。",
      "crew.statusReview": "已提交，等待复核或下一步确认。",
      "crew.statusDraft": "这是草稿，还没有定稿，可以继续修改。",
      "crew.statusParse": "模型返回的内容不是可解析的 JSON，已保留原始文本；可以重新运行。",
      "crew.statusOther": "岗位已返回交付，请结合下方问题查看。",
      "crew.scope": "审核范围",
      "crew.basedOn": "依据 {count} 个来源（剧本/拆解/人物/场景/道具）",
      "crew.issueCount": "具体问题 · {count} 条",
      "crew.severityA": "A 致命，必须改",
      "crew.severityB": "B 严重，建议改",
      "crew.severityC": "C 轻微，可记录",
      "crew.severityD": "D 优化建议",
      "crew.severityUnknown": "未标级别",
      "crew.suggestion": "修改建议",
      "crew.responsible": "责任岗位",
      "crew.brokenRelations": "有 {count} 条关系引用了未定义角色；先在人物表补齐或删除该关系。",
      "crew.fixThis": "去修改这条",
      "crew.noIssues": "模型这次只返回了审核状态，没有给出具体问题；点「让 AI 补全问题清单」重新审核。",
      "crew.aiComplete": "让 AI 补全问题清单",
      "crew.gotoShots": "回到分镜修改",
      "crew.gotoAssets": "回到资产修改",
      "crew.gotoScript": "回到剧本修改",
      "crew.raw": "查看原始交付 JSON",
      "crew.recheckInstruction": "当前交付被标记为 REVISION_REQUIRED，但问题清单/返工单不完整。请按你的 JSON 契约补全：每条问题写清 severity（A/B/C/D）、location、problem、suggestion、responsible_agent；不要只返回状态字段。",
      "crew.saveScreenplay": "保存为剧本版本",
      "crew.saveScreenplayDone": "剧本版本已保存，可去剧本审核",

      "pipeline.title": "制作流程",
      "pipeline.main": "主流程：",
      "pipeline.optional": "可选：",
      "pipeline.hint": "推荐顺序：剧本 → 剧本审核并通过 → 拆解与设置 → 分镜工坊；视频要把提示词交给外部模型生成。",
      "pipeline.roles": "故事策划师 → 故事责编 → 01 编剧 → 02 剧本医生 → 03 人物关系 → 04 总导演 → 05 摄影 / 06 表演 → 07/08/09 美术 → 10 图像 / 11 视频 → 12 连续性监制",
      "pipeline.screenplay": "剧本",
      "pipeline.review": "剧本审核",
      "pipeline.extract": "拆解",
      "pipeline.workbench": "分镜工坊",
      "pipeline.done": "已完成",
      "pipeline.current": "当前",
      "pipeline.todo": "待办",
      "pipeline.open": "进入",
      "pipeline.blockedReview": "先审核剧本",
      "pipeline.needScript": "先写剧本",
      "pipeline.needExtract": "先拆解剧本",
      "pipeline.needPrompts": "生成镜头提示词",
      "workflow.title": "从这里开始",
      "workflow.subtitle": "正式项目推荐路线。沿着主线走即可，不用同时进入所有页面。",
      "workflow.primary": "项目 → 剧本 → 剧本审核并通过 → 拆解与设置 → 1 分镜资产 → 2 分镜提示词 → 3 连续性",
      "workflow.start": "没有完整剧本：在本页顶部创作卡片写故事概要并生成剧本。有完整剧本：点「剧本」，粘贴正文并保存。",
      "workflow.end": "插件产出可投喂的提示词文本；复制到 Seedance、HappyWan 等外部视频工具生成成片。",
      "workflow.otherTitle": "独立生产和生产统筹有什么区别？",
      "workflow.standalone": "独立生产：不建项目，逐步试做文字资料。每一步都要点「生成本步产物」；「交给下一步」只在本页带入结果，不会写入项目；完成后记得下载。",
      "workflow.planning": "生产统筹：在「项目」或「独立生产」页打开，对项目剧本或独立原稿生成文字草稿。",
      "workflow.unattended": "选择「无人值守 · 自动文字验收」后，顺利运行时会自动生成草稿、独立复核并程序回读，中途不用逐步点继续。你仍要选原稿和文本模型、设置请求上限并启动；结束后要审阅结果，正式审批和视频生成仍要另做。请求上限按调用次数计算，不是费用金额；额度耗尽、服务状态不明或验收未通过时，需要人回来处理。",
      "workflow.externalVideo": "外部视频生成",
      "workflow.optionalScore": "AI 评分",
      "workflow.optionalAnalysis": "分析",

      "quick.title": "直接写剧本开始",
      "quick.hint": "创建项目并写入第一版剧本，随后进入 AI 剧本审核。",
      "quick.projectName": "项目名",
      "quick.projectPlaceholder": "例如：雨夜追凶",
      "quick.screenplayTitle": "剧本标题",
      "quick.screenplayBody": "剧本正文",
      "quick.screenplayPlaceholder": "直接粘贴或输入剧本…",
      "quick.create": "创建项目并写入剧本",
      "quick.createProjectOnly": "只创建项目",
      "quick.creating": "创建中…",
      "quick.created": "项目已创建，剧本已保存",
      "quick.saved": "剧本已保存",
      "quick.needName": "先填项目名。",
      "quick.needBody": "先写剧本正文。",
      "quick.goReview": "去剧本审核",
      "quick.startInProject": "在当前项目里写剧本",

      "projects.new": "新建项目",
      "projects.namePlaceholder": "项目名称",
      "projects.briefPlaceholder": "一句话简介（可选）",
      "projects.create": "创建项目",
      "projects.createOnly": "只创建项目",
      "projects.newTitle": "新建项目 · 写故事生成剧本",
      "projects.continueTitle": "当前项目 · 继续生成剧本",
      "projects.storyHint": "当前项目的故事概要；保存后，剧本医生修改和 AI 重写都会基于它，避免丢场次、丢台词。",
      "projects.storyPlaceholder": "当前项目还没有故事概要。先写一段故事，保存后再生成剧本。",
      "projects.saveStory": "保存故事",
      "projects.storySaved": "故事概要已保存",
      "projects.history": "历史项目",
      "projects.historyHint": "选择要继续管理的项目；新建项目在上方填写故事并生成剧本。",
      "projects.current": "当前",
      "projects.open": "打开",
      "projects.creating": "创建中…",
      "projects.created": "项目已创建",
      "projects.empty": "还没有项目，先创建一个，或在下方上传素材。",
      "projects.selected": "当前项目",
      "projects.stageLine": "制作阶段",
      "projects.export": "导出项目",
      "projects.exported": "导出完成",
      "projects.exports": "导出记录",
      "projects.skipped": "已跳过阶段",
      "projects.skip": "跳过阶段",
      "projects.skipStage": "阶段名",
      "projects.skipReason": "跳过原因（必填）",
      "projects.skipDo": "确认跳过",
      "projects.skippedDone": "阶段已跳过",
      "projects.upload": "上传素材",
      "projects.uploadKind": "素材类型",
      "projects.uploadChoose": "选择文件",
      "projects.uploadDo": "上传到服务器",
      "projects.uploading": "上传中…",
      "projects.uploaded": "素材已上传",
      "projects.uploadHint": "文件会流式写入已配置网关的接收目录，供后续流程使用。",
      "projects.assets": "素材",
      "projects.assetsEmpty": "还没有素材。",
      "projects.metrics": "项目概况",
      "projects.reports": "分析报告",
      "projects.screenplays": "剧本版本",
      "projects.storyboards": "分镜表",
      "projects.shots": "镜头",
      "projects.characters": "人物",
      "projects.locations": "场景",
      "projects.events": "最近事件",

      "analysis.title": "镜头分析报告与分镜回填",
      "analysis.reports": "分析报告",
      "analysis.empty": "还没有分析报告。可导入外部分析 JSON。",
      "analysis.import": "导入分析报告",
      "analysis.importHint": "粘贴分析文档 JSON，或选择一个 .json 文件。导入后会自动回填人物、场景和分镜镜头。",
      "analysis.importPlaceholder": "在此粘贴分析文档 JSON…",
      "analysis.chooseFile": "选择 JSON 文件",
      "analysis.importDo": "导入报告",
      "analysis.imported": "分析报告已导入",
      "analysis.invalidJson": "JSON 解析失败",
      "analysis.task": "任务",
      "analysis.summary": "摘要",
      "analysis.shots": "识别出的镜头",
      "analysis.shotName": "镜头",
      "analysis.shotTime": "时间",
      "analysis.shotSize": "景别",
      "analysis.dialogue": "对白",
      "analysis.reviewStatus": "审核状态",
      "analysis.importedAt": "导入时间",
      "analysis.decomposition": "四类拆解",
      "analysis.decompose": "从剧本拆解",
      "analysis.decomposeHint": "把剧本拆成台词、人物物品、场景和分镜；每个镜头的动作要承接上一镜。",
      "analysis.decompTitle": "剧本标题",
      "analysis.decompScript": "剧本正文",
      "analysis.decompPlaceholder": "粘贴剧本，或点「载入当前剧本」",
      "analysis.loadScreenplay": "载入当前剧本",
      "analysis.decomposeRun": "开始拆解",
      "analysis.decomposing": "拆解中…",
      "analysis.writeProject": "写入项目",
      "analysis.decomposed": "拆解结果已写入项目",
      "analysis.gotoWorkbench": "去分镜工坊生成镜头提示词",
      "analysis.gotoStoryboard": "查看分镜表",
      "analysis.connectPrev": "承接上一镜",
      "analysis.noModel": "请先在剧本审核里选一个拆解模型。",
      "extract.title": "04 总导演 · 剧本拆解",
      "extract.hint": "只做内容拆解：把已审核剧本拆成台词、人物、物品、场景和分镜，写入项目。这里不选画面风格、不生成提示词；提示词在「分镜设置」之后生成。",
      "extract.gate": "剧本还没通过审核。先完成剧本审核，再拆解。",
      "extract.gateAction": "去剧本审核",
      "extract.approved": "剧本已通过审核，可以拆解",
      "extract.exists": "当前项目已有拆解结果：{shots} 个镜头。重新拆解会替换上一批拆解镜头，手动创建的镜头会保留。",
      "extract.shotDuration": "分镜时长区间",
      "extract.shotDurationHint": "控制单镜时长（必须为秒的整数，不出现小数点）；对白多会延长到上限，放不下再拆镜，不删台词。",
      "extract.selectionSummary": "本次拆解：单镜 {duration} · 题材 {genre} · 风格 {style}",
      "extract.genre": "叙事题材（视觉基线）",
      "extract.style": "画面风格（视觉基线）",
      "extract.run": "开始拆解",
      "extract.running": "拆解中…",
      "extract.readonly": "拆解使用已通过的剧本正文；要改剧本请先退回修改或新建版本。",
      "extract.needProject": "还没有项目。先创建项目并写入剧本。",
      "extract.needScreenplay": "当前项目还没有剧本。",
      "extract.startScript": "写剧本开始",
      "extract.writeProject": "写入项目",
      "extract.written": "拆解结果已写入项目",
      "extract.autosaved": "拆解已自动保存为草稿版本",
      "extract.gotoWorkbench": "去分镜工坊生成提示词",
      "extract.summary": "拆解结果",
      "extract.summaryEmpty": "还没有拆解结果。",
      "extract.dialogues": "台词",
      "extract.items": "物品",
      "extract.scenes": "场景",
      "extract.shots": "分镜",
      "extract.crewTitle": "岗位（可选）· 05 摄影 / 06 表演 / 09 服化道",
      "extract.crewHint": "这里不是必须步骤；跑完后交付会自动成为分镜资产/提示词的上游约束。",
      "extract.crewOpen": "展开运行岗位（可跳过）",
      "extract.jobInterrupted": "拆解任务已中断（插件重载/页面刷新）。点「重新拆解」会从上次完成的分段继续，已拆完的段不会重跑。",
      "extract.coverage": "覆盖率",
      "extract.coverageOk": "覆盖检查通过：台词、script_anchor、场次 opening_anchor 都已认领。",
      "extract.coverageFail": "覆盖检查未通过：有台词/镜头/场次锚点缺失，不能写入项目。",
      "extract.coverageDetail": "锚点 {anchored}/{shots} 镜 · 视觉补镜 {visual} 镜",
      "extract.missingDialogue": "未认领台词",
      "extract.unanchoredShots": "缺少 script_anchor 的镜头",
      "extract.openingAnchorMissing": "缺少 opening_anchor 的场次",
      "extract.coverageBlocked": "拆解覆盖不合格，先重拆",
      "extract.coverageRepaired": "已自动把 {count} 条未认领台词补到最相近的镜头，请检查后再写入。",
      "extract.coverageRecheck": "重新检查覆盖",
      "extract.coverageRechecking": "检查中…",
      "extract.coverageRechecked": "覆盖已重新检查，缺失内容已尽量补到镜头",
      "extract.result": "拆解文本",
      "extract.script": "剧本正文",
      "extract.characterList": "人物设定",
      "extract.itemList": "物品",
      "extract.sceneList": "场景",
      "extract.dialogueList": "台词",
      "extract.shotList": "分镜镜头",
      "extract.rerun": "重新拆解",
      "extract.noText": "这次拆解没有返回可显示的文本；展开原始数据可以看到完整返回。",
      "extract.nextWorkbench": "下一步：分镜资产",
      "extract.chunkHint": "长剧本会按段落分段拆解再合并，可能需要 1-2 分钟。",
      "dialogue.title": "台词",
      "dialogue.empty": "这份分析还没有台词数据。",
      "dialogue.time": "时间",
      "dialogue.speaker": "说话人",
      "dialogue.text": "台词",
      "dialogue.hint": "来自 Script AI 的「完整台词」；没有该章节时从分镜对白回退。",
      "cast.items": "物品",
      "cast.itemsEmpty": "这份分析没有道具数据。",
      "cast.itemsHint": "从分镜的「道具」字段提取；人物和场景可以直接改，物品暂为只读。",
      "cast.peopleItemsSection": "Script AI 的「人物物品」章节",
      "ai.models": "模型设置",
      "ai.modelsHint": "每个步骤可以单独选不同的大模型；剧本评分可以多选，组成评审团。",
      "ai.noModels": "DSH 还没有可用的模型路由，请先在设置里配置模型。",
      "ai.step.score": "剧本评分（可多选）",
      "ai.step.optimize": "剧本医生优化（单选）",
      "ai.step.writer": "AI 编剧（单选）",
      "ai.step.assets": "分镜资产（单选）",
      "ai.step.shots": "分镜镜头（单选）",
      "ai.step.redraw": "单镜重绘（单选）",
      "ai.step.learn": "基因提炼（单选）",
      "ai.step.decompose": "剧本拆解（单选）",
      "ai.storyboardPending": "分镜资产/镜头两步已经接入「分镜工坊」，这里的选择会直接用于生成。",
      "ai.score": "剧本评分",
      "ai.scoreHint": "同一份剧本交给多个模型独立评分，再取平均；分数和意见只用于优化参考。",
      "ai.criteria": "评分关注点",
      "ai.runScore": "开始评分",
      "ai.scoring": "评分中…",
      "ai.average": "平均分",
      "ai.noScreenplay": "当前项目还没有剧本，先在「剧本」页保存一版。",
      "ai.selectModels": "至少选择一个评分模型。",
      "ai.dimensions": "维度",
      "ai.strengths": "优点",
      "ai.problems": "问题",
      "ai.suggestions": "优化建议",
      "ai.summary": "总评",
      "ai.storyBase": "故事概要基线",
      "ai.storyMissing": "当前项目还没有故事概要；请先到「项目」页填写并保存，医生和重写会基于它。",
      "ai.preservation": "原剧本保留检查",
      "ai.preservationOk": "场次和关键台词已保留",
      "ai.preservationWarning": "重写后丢失 {scenes} 个场次、{lines} 句台词；已尝试自动补齐，保存前请检查。",
      "ai.structure": "结构检查",
      "ai.modulePresent": "有",
      "ai.moduleMissing": "缺",
      "ai.missingModules": "必须模块缺失：{modules}",
      "ai.failed": "调用失败",
      "ai.optimize": "剧本医生优化",
      "ai.optimizeHint": "选择一个模型，根据评审意见和你的要求生成新版本；保存后进入剧本版本历史。",
      "ai.writer": "AI 编剧优化",
      "ai.writerHint": "基于评审分数、问题、建议和剧本医生稿，由 AI 编剧重写一版；它保留核心故事与人物关系，但可以重构场次和台词。",
      "ai.writerRequirement": "编剧要求（可选）",
      "ai.writerPlaceholder": "例如：把第一集改成更狠的开场，结尾留一个更大的钩子",
      "ai.runWriter": "让 AI 编剧重写",
      "ai.writing": "AI 编剧重写中…",
      "ai.writerResult": "AI 编剧稿",
      "ai.writerNoModel": "请先选择 AI 编剧模型。",
      "ai.characterStage": "03 人物关系设计师",
      "ai.characterStageHint": "剧本通过后运行：建立 CHAR_ID、心理档案、REL_ID、VOICE_ID 和信息差矩阵，交付给 04/07/09 与分镜提示词。",
      "ai.writerSaved": "已保存为新的剧本版本（AI 编剧）",
      "ai.writerNoContext": "还没有评审或医生稿，AI 编剧会主要按你的要求重写；建议先评分和医生优化。",
      "narrative.agent": "叙事设计 Agent",
      "narrative.ready": "已设计",
      "narrative.pending": "未设计",
      "narrative.design": "生成叙事设计",
      "narrative.redesign": "重新设计",
      "narrative.working": "设计中…",
      "narrative.hint": "先确定故事怎么讲：结构、信息释放、情绪推进、冲突、节奏、反转、悬念和每集钩子。生成剧本时会按这套设计执行。",
      "narrative.empty": "还没有叙事设计。建议先生成，再让 01 首席编剧写剧本。",
      "narrative.structure": "结构",
      "narrative.constraints": "本题材硬约束",
      "narrative.view": "查看完整叙事方案",
      "narrative.model": "叙事设计模型",
      "narrative.saved": "叙事设计已保存到项目",
      "ai.writerCreate": "01 首席编剧 · 从故事概要生成剧本",
      "ai.writerCreateHint": "粘贴拉片或概要，先创作故事与人物小传，也可以改写已有故事。编剧会同时读取两者，生成可审核的剧本。",
      "ai.synopsis": "故事概要",
      "ai.synopsisPlaceholder": "例如：一个被白月光害死的男人重生归来，用三块钱买下旧琴箱，反杀所有看不起他的人。",
      "ai.synopsisAllHint": "概要里的全部人物、事件、关键对白和结尾都会写进剧本，不只取一部分。",
      "ai.writerProjectName": "项目名",
      "ai.writerTitle": "剧本标题（可选）",
      "ai.writerGenre": "题材（可选）",
      "ai.genreUnset": "未指定 / 按故事判断",
      "ai.episodeCount": "集数",
      "ai.singleEpisodeHint": "1 集 = 单集短剧：只写第 1 集，一集内完整讲完。",
      "ai.moreSettings": "更多设置（标题 / 题材 / 集数 / 时长 / 修改要求）",
      "ai.duration": "单集时长区间",
      "ai.generate": "AI 生成剧本",
      "ai.generating": "AI 编剧写作中…",
      "ai.writerPreview": "AI 编剧初稿",
      "ai.saveDraft": "保存为剧本并查看",
      "ai.autoSaved": "已自动保存到剧本",
      "ai.openScreenplay": "去剧本查看",
      "ai.synopsisRequired": "先写一段故事概要。",
      "ai.storyUse": "直接用这段故事",
      "ai.storyChange": "AI 改编故事",
      "ai.storyRewrite": "AI 重写故事",
      "ai.storyChangeHint": "保留人物动机、开场钩子、关键事件和结尾回收，可调整次要桥段。",
      "ai.storyRewriteHint": "重写叙述、对白与场面，逐项核对原作核心、开场钩子、叙事节奏与结尾回收。",
      "ai.storyGenerate": "创作故事与人物小传",
      "ai.storyWorking": "正在生成新故事…",
      "ai.storySeedRequired": "先写一段灵感、题材或旧故事。",
      "ai.storyReady": "故事与人物小传已同步生成。",
      "storyDev.bios": "人物小传",
      "storyDev.paired": "改编剧本会同时读取本版故事和人物小传。可直接编剧，也可先核对分集节拍。",
      "bio.background":"成长、家庭与职业环境","bio.portrait":"外形与习惯","bio.inner":"性格与情感","bio.relationships":"关系与潜台词","bio.choice":"选择与代价","bio.behavior":"可见表现","bio.evidence":"正文依据",
      "storyDev.developer": "故事策划师",
      "storyDev.reviewer": "故事责编",
      "storyDev.run": "开发故事圣经",
      "storyDev.working": "故事开发中",
      "storyDev.pending": "尚未锁定",
      "storyDev.locked": "故事圣经已锁定",
      "storyDev.aborted": "故事开发未通过，请修改灵感后重试",
      "storyDev.failed": "故事开发失败",
      "storyDev.bible": "查看故事圣经与节拍",
      "storyDev.hint": "改编或重写后先由策划师产出故事圣经，责编独立审查；锁定后编剧只读使用。",
      "projects.switch": "切换项目",
      "projects.switchEmpty": "还没有其他项目",
      "ai.requirement": "修改要求",
      "ai.requirementPlaceholder": "例如：加强前三秒钩子，减少旁白，结尾留反转",
      "ai.runOptimize": "生成优化稿",
      "ai.optimizing": "优化中…",
      "ai.optimized": "优化稿",
      "ai.changes": "改动",
      "ai.saveVersion": "保存为剧本新版本",
      "ai.saved": "已保存为新的剧本版本",
      "ai.open": "AI 评分与优化",
      "ai.noScores": "还没有评分结果。",
      "ai.dimension.commercial": "商业定位",
      "ai.dimension.structure": "结构",
      "ai.dimension.opening": "开篇钩子",
      "ai.dimension.pacing": "节奏",
      "ai.dimension.conflict": "戏剧冲突",
      "ai.dimension.character": "人物",
      "ai.dimension.emotion": "情绪设计",
      "ai.dimension.twist": "反转悬念",
      "ai.dimension.dialogue": "对白",
      "ai.dimension.producibility": "场景可拍性",
      "ai.dimension.logic": "逻辑连续性",
      "ai.dimension.compliance": "合规原创",
      "ai.dimension.ai_generability": "AI可生成性",
      "ai.formatOk": "格式规范通过",
      "ai.formatFail": "格式模块缺失",
      "ai.complianceVeto": "合规一票否决",
      "ai.complianceOk": "合规通过",
      "ai.aiCheckOk": "AI 可生成性通过",
      "ai.aiCheckIncomplete": "AI 可生成性未全通过",
      "ai.passedCount": "{count} 个模型达到 80",
      "ai.contentPassed": "可进入分镜",
      "ai.contentBlocked": "需修改",
      "workbench.hint": "用分镜工作室的五轴规则，把剧本拆成资产提示词和多厂商镜头提示词；资产和镜头可以分别选模型。",
      "workbench.script": "剧本",
      "workbench.scriptPlaceholder": "粘贴或导入剧本，支持 第N场 / 【场景】 / INT. 等分场标题",
      "workbench.titleField": "项目名",
      "workbench.genres": "叙事类型（可多选）",
      "workbench.style": "视觉风格",
      "workbench.duration": "单镜时长",
      "workbench.durationMax": "单镜上限（秒）",
      "workbench.aspect": "画幅",
      "workbench.audio": "声音",
      "workbench.vendors": "目标厂商（可多选）",
      "workbench.modalities": "生成模态",
      "workbench.useLocked": "引用已锁定资产",
      "workbench.generate": "开始生成",
      "workbench.generating": "生成中…",
      "workbench.saving": "保存中…",
      "workbench.assets": "07/08/09 美术资产",
      "workbench.shots": "10/11 提示词 · 分镜",
      "workbench.characters": "人物",
      "workbench.scenes": "场景",
      "workbench.props": "道具",
      "workbench.notices": "提示",
      "workbench.empty": "还没有生成结果。",
      "workbench.emptyHint": "从项目导入只载入剧本/拆解镜头，不会凭空产生提示词。提示词必须在分镜资产里点「生成提示词」。",
      "workbench.goAssets": "去分镜资产生成",
      "workbench.noShotsGenerated": "生成结束，但没有返回任何镜头；模型可能只返回了资产或空 JSON。请检查上方错误/提示后重新生成。",
      "workbench.networkPartial": "网络中断，但已保存部分结果（{shots} 镜）。可在「分镜提示词」继续查看，或重新生成补全。",
      "workbench.count": "{count} 个",
      "workbench.camera": "镜头",
      "workbench.action": "动作",
      "workbench.dialogue": "对白",
      "workbench.prompt": "提示词",
      "workbench.negative": "负向",
      "workbench.assetsModel": "资产模型",
      "workbench.shotsModel": "镜头模型",
      "workbench.openSettings": "去剧本审核设置模型",
      "workbench.needScript": "先粘贴剧本。",
      "workbench.needGenres": "至少选一个叙事类型。",
      "workbench.needVendors": "至少选一个厂商。",
      "workbench.needModalities": "至少选一个模态。",
      "workbench.failed": "生成失败",
      "workbench.saved": "已保存到分镜工坊项目库",
      "workbench.connectPrev": "衔接上一镜",
      "workbench.refs": "参考",
      "workbench.loadingRules": "加载规则库…",
      "workbench.noModel": "请先给资产/镜头选择模型。",
      "workbench.loadScreenplay": "载入项目剧本",
      "workbench.projects": "项目库",
      "workbench.noProjects": "还没有保存过分镜项目。",
      "workbench.saveProject": "保存项目",
      "workbench.savedProject": "项目已保存",
      "workbench.load": "载入",
      "workbench.loaded": "已载入项目",
      "workbench.partial": "部分结果",
      "workbench.remove": "删除",
      "workbench.removed": "项目已删除",
      "workbench.exportJson": "导出 JSON",
      "workbench.exportMd": "导出 Markdown",
      "workbench.lock": "锁定",
      "workbench.locked": "已锁定",
      "workbench.unlock": "解锁",
      "workbench.lockedAssets": "锁定资产库",
      "workbench.noLocked": "还没有锁定资产。",
      "workbench.lockHint": "锁定后会在下一次生成时作为已建立资产复用。",
      "workbench.redraw": "重绘本镜",
      "workbench.redrawPlaceholder": "重绘要求（可选）",
      "workbench.redrawing": "重绘中…",
      "workbench.recommendModel": "推荐模型",
      "workbench.recommending": "筛选模型中…",
      "workbench.recommended": "推荐档案",
      "workbench.alternatives": "可选档案",
      "workbench.eliminated": "未通过硬约束",
      "workbench.useVendor": "使用此档案",
      "workbench.vendorReason": "推翻推荐原因",
      "workbench.overrideNeedReason": "选定原因后才能使用备选档案。",
      "workbench.redrew": "已重绘本镜",
      "workbench.frameStart": "首帧提示词",
      "workbench.frameEnd": "尾帧提示词",
      "workbench.framePair": "首尾帧检查",
      "workbench.frameTransition": "过渡动作",
      "workbench.frameApprove": "通过首尾帧",
      "workbench.frameReject": "打回重做",
      "workbench.framePending": "待人工检查",
      "workbench.frameApproved": "人工已通过",
      "workbench.frameMismatch": "首尾帧分辨率不一致，请重做其中一张。",
      "workbench.frameHumanCheck": "请确认人物身份、服装、光线方向与尾帧落点。语义一致性需要人工目视判断。",
      "workbench.frameNote": "改一处说明（选填）",
      "workbench.rules": "规则库",
      "workbench.rulesHint": "规则随插件发布，只读；要改需编辑 src/storyboard/data/*.json。",
      "workbench.learning": "投喂学习库",
      "workbench.learnHint": "粘贴一条跑通的提示词，抽成可复用基因；同一分类超过 15 条会压缩成 5 条黄金法则。",
      "learning.title": "投喂学习 · 提示词基因库",
      "learning.hint": "把跑通的提示词拆成可复用基因；这里不是项目资产，不会改动当前项目。",
      "learning.taxonomy": "按当前默认归类：题材 {genre} · 风格 {style} · 厂商 {vendor} · 模态 {modality}",
      "learning.model": "提取模型",
      "workbench.learnSample": "提示词样本",
      "workbench.learnPlaceholder": "粘贴一条实际跑通的提示词（至少 20 字）",
      "workbench.extract": "提取并入库",
      "workbench.extracting": "提取中…",
      "workbench.learned": "已入库",
      "workbench.golden": "黄金法则",
      "workbench.noLearned": "还没有投喂样本。",
      "workbench.sampleTooShort": "样本太短，至少 20 字。",
      "workbench.samples": "{count} 条",
      "workbench.edit": "编辑",
      "workbench.save": "保存",
      "workbench.cancel": "取消",
      "workbench.assetUpdated": "资产提示词已更新",
      "workbench.genes": "基因（每行一条）",
      "workbench.skeleton": "骨架",
      "workbench.sampleUpdated": "样本已更新",
      "workbench.sync": "从项目导入",
      "workbench.synced": "已同步项目剧本、人物、物品、场景和分镜",
      "workbench.syncHint": "自动带入已审核的剧本与拆解结果；生成的提示词保存在分镜工坊项目库。",
      "workbench.link": "关联影视项目",
      "workbench.noLink": "还没有关联项目。仍可独立生成提示词，但不会回填到项目。",
      "workbench.linked": "已关联，项目剧本和拆解会作为生成输入",
      "workbench.usePlan": "按拆解镜头生成提示词",
      "workbench.planCount": "拆解镜头 {count} 个",
      "workbench.knownCount": "拆解实体：{characters} 人物 / {scenes} 场景 / {props} 道具",
      "workbench.noPlan": "项目里还没有拆解镜头；会按剧本重新分镜。",
      "workbench.backfill": "回填提示词到项目镜头",
      "workbench.backfilled": "已回填 {count} 个镜头的提示词",
      "workbench.backfillMismatch": "项目拆解镜头 {project} 个，生成 {generated} 个，数量不一致。先同步项目拆解，或关闭「按拆解镜头生成」后重试。",
      "workbench.backfillNeedProject": "先选择影视项目，才能回填。",
      "workbench.stepExport": "3 检查并导出",
      "workbench.autoLinked": "已载入与项目关联的分镜工坊记录",
      "workbench.autoSynced": "已自动带入当前项目的剧本和拆解",
      "workbench.filmProject": "影视项目",
      "workbench.storyboardProject": "分镜工坊项目",
      "workbench.promptCount": "生成 {count} 个镜头提示词",
      "workbench.stepGenerate": "1 生成提示词",
      "workbench.stepBackfill": "2 回填项目镜头",
      "workbench.noPromptYet": "还没有生成镜头提示词，先点上面的「生成提示词」。",
      "workbench.generateHint": "设置好剧本、题材、风格和厂商后，点顶部的「1 生成提示词」。",
      "workbench.continuityStage": "12 连续性监制（回填后）",
      "workbench.continuityStageHint": "对回填后的项目镜头做跨镜连续性审核：轴线、服装、道具、场景拓扑、口型与伪字幕；输出 A/B/C 级返工单和裁剪建议。",
      "workbench.continuityEmpty": "先回填项目镜头，或打开已有项目镜头后再做连续性审核。",
      "workbench.currentSelection": "当前选择：",
      "workbench.adjust": "调整",
      "workbench.none": "未选",
      "workbench.settings": "生成设置",
      "workbench.settingsHint": "只决定提示词生成规格：题材/风格/单镜时长/画幅/声音；不会重新拆剧本。",
      "workbench.settingsOnly": "这里只改配置，不生成提示词。生成动作在「分镜资产」和「分镜提示词」。",
      "workbench.stageHelp.setup": "分镜设置只保存配置，不会生成提示词；下一步去「分镜资产」。",
      "workbench.stageHelp.crew": "岗位是可选质量增强（05/06/09），不生成提示词；下一步去「分镜资产」。",
      "workbench.stageHelp.assets": "分镜资产生成人物/场景/道具提示词；生成后去「分镜提示词」生成每镜提示词。",
      "workbench.stageHelp.shots": "分镜提示词生成每镜提示词；生成后回填项目，再去「连续性」审核。",
      "workbench.stageHelp.continuity": "连续性审核并将通过的提示词回填到项目；回填后从项目页检查门禁并导出制作包。",
      "workbench.scriptLoaded": "剧本已载入",
      "workbench.noScript": "未载入剧本",
      "workbench.nextAssets": "下一步：分镜资产",
      "workbench.nextShots": "下一步：分镜提示词",
      "workbench.advanced": "高级设置（目标厂商 / 生成模态）",
      "workbench.sub.script": "剧本与设置",
      "workbench.sub.crew": "岗位",
      "workbench.sub.assets": "资产",
      "workbench.sub.shots": "分镜",
      "workbench.sub.continuity": "连续性",
      "workbench.crewStage": "05 摄影 / 06 表演 / 09 服化道（拆解后 · 生成前）",
      "workbench.crewPlacement": "拆解完成后、生成提示词之前运行；它们读取拆解镜头和实体，产出上游约束。可跳过。",
      "workbench.crewOpen": "展开岗位（可选）",
      "workbench.crewStageHint": "先跑这三个岗位，交付会自动带入 10 图像 / 11 视频提示词生成；不跑也能生成，只是少了摄影轴线、表演时间轴和服化道状态。",
      "workbench.speechTiming": "台词约 {speech}s（{tone}，{rate} 字/秒）/ 镜头 {duration}s",
      "workbench.timingShort": "台词按语速需要更长时长，建议延长、拆镜或精简台词",
      "workbench.timingSummary": "有 {count} 个镜头的台词按语速需要更长时长；建议把单镜时长切到「按需自动」并调高单镜上限，或拆镜/精简台词。",
      "workbench.durationChanged": "时长设置已改变，当前分镜仍按旧档位生成；重新生成后才会按新上限放宽，旧警告暂时忽略。",
      "workbench.fieldMissing": "分镜字段缺失：{fields}",
      "workbench.imageDescription": "画面",
      "workbench.expression": "表情",
      "workbench.scriptQuote": "剧本原文",
      "workbench.visualFill": "视觉补镜",
      "workbench.sfx": "音效",
      "workbench.fieldSummary": "有 {count} 个镜头缺少分镜字段；请检查景别/角度/构图/画面描述/表情/音效/光影/转场/AI方式。",
      "workbench.silentWarning": "当前声音是「静音」：视频提示词会去掉对白和独白，但分镜表的 dialogue 仍会保留台词。要让提示词里出现对白/独白，请把「声音」切到「原生音画同步」后点右上角「重新生成提示词」。",
      "workbench.regenerate": "重新生成提示词",
      "workbench.fixDialogue": "改用原生音画同步并重新生成",

      "screenplay.title": "剧本",
      "screenplay.current": "当前版本",
      "screenplay.empty": "还没有剧本版本。",
      "screenplay.storyOnly": "当前项目只有故事概要，还没有生成剧本。去项目页点「AI 生成剧本」，生成成功后会自动保存到这里。",
      "screenplay.newVersion": "新建版本",
      "screenplay.titleField": "标题",
      "screenplay.bodyField": "正文",
      "screenplay.bodyPlaceholder": "在这里写剧本正文…",
      "screenplay.save": "保存新版本",
      "screenplay.saved": "剧本新版本已保存",
      "screenplay.history": "版本历史",
      "screenplay.load": "载入编辑器",
      "screenplay.version": "第 {version} 版",
      "screenplay.author": "作者",
      "screenplay.locked": "已锁定或已通过的剧本不能直接覆盖，服务端会拒绝本次保存。",
      "screenplay.revisionRequest": "当前版本已通过审核；保存会生成新的草稿版本，需要重新审核。",

      "cast.title": "人物与场景",
      "cast.characters": "人物",
      "cast.locations": "场景",
      "cast.empty": "还没有数据。可以在下方用 JSON 编辑或导入分析报告后自动回填。",
      "cast.edit": "编辑 JSON",
      "cast.saveCharacters": "保存人物",
      "cast.saveLocations": "保存场景",
      "cast.charactersSaved": "人物已保存",
      "cast.locationsSaved": "场景已保存",
      "cast.listRequired": "必须是一个 JSON 数组",
      "cast.count": "共 {count} 条",

      "sb.title": "分镜表",
      "sb.create": "新建分镜表",
      "sb.name": "分镜表名称",
      "sb.pickShots": "选择镜头",
      "sb.createDo": "创建分镜表",
      "sb.created": "分镜表已创建",
      "sb.empty": "还没有分镜表。",
      "sb.shots": "包含 {count} 个镜头",
      "sb.noShots": "还没有可挑选的镜头，请从项目导入剧本或镜头报告，或在分镜工坊生成镜头。",

      "shots.edit": "编辑镜头",
      "shots.saved": "镜头已更新",
      "shots.cancel": "取消编辑",
      "shots.prompt": "提示词",
      "shots.negative": "反向提示词",
      "shots.workflow": "工作流",
      "shots.duration": "时长（秒）",
      "shots.seed": "种子",
      "shots.references": "参考素材",
      "screenplay.restore": "恢复此版本",
      "screenplay.restored": "已用该版本生成新版本",
      "revisions.title": "版本历史",
      "revisions.hint": "每次修改都会生成一条快照；恢复会把项目回到该快照，并保留一条新的恢复记录。",
      "revisions.revision": "版本",
      "revisions.event": "事件",
      "revisions.at": "时间",
      "revisions.counts": "内容",
      "revisions.restore": "恢复",
      "revisions.confirm": "确认恢复？",
      "revisions.restored": "已恢复到该版本",
      "revisions.empty": "还没有版本记录。",
      "revisions.loading": "读取版本…",
      "aiAssist.title": "让 DSH 帮你改",
      "aiAssist.hint": "写下修改要求，复制生成的指令，发给 DSH 对话框里的 AI；它会调用插件工具修改并生成新版本。",
      "aiAssist.placeholder": "例如：把第一场缩短到 3 句台词，语气更冷峻",
      "aiAssist.requirementHint": "（在这里填写修改要求）",
      "aiAssist.copy": "复制修改指令",
      "aiAssist.copied": "已复制",
      "aiAssist.copyFailed": "复制失败，请手动选中下面的文字",
      "aiAssist.template": "项目 {project}（{name}）。请修改{target}，要求：{requirement}。\n请调用 DSH 影视工作室的 film_* 工具完成修改（剧本用 film_update_screenplay，人物/场景用 film_update_cast / film_update_locations，镜头用 film_update_shot），每次修改都会生成新版本并保留可恢复。",
      "aiAssist.target.screenplay": "剧本",
      "aiAssist.target.cast": "人物与场景",
      "aiAssist.target.storyboard": "分镜与镜头",
      "world.title": "世界观与视觉基准",
      "world.hint": "按剧本或已确认资料填写。不适用可留空，架空故事可填纪元。角色自有设定优先，不从国籍、地域或族裔推断长相、服装。故事年代和摄影风格可以不同。",
      "world.exact_era": "故事年代 / 纪元",
      "world.country": "国家 / 世界",
      "world.region": "地区 / 城市",
      "world.culture": "文化与生活背景",
      "world.technology": "科技与通讯水平",
      "world.costume": "服装剪裁与面料",
      "world.architecture": "建筑与室内陈设",
      "world.transport": "交通工具",
      "world.props": "道具年代与工艺",
      "world.lighting": "照明与光源",
      "world.tone_style": "影调与摄影风格",
      "world.forbidden_items": "禁用物品 / 穿帮项",
      "world.pending": "未填写（按需确认）",
      "world.checked": "已核对当前设定",
      "world.check": "确认当前设定（保存或生成时使用）",
      "world.import": "从当前项目复制世界观",
      "world.appearanceHint": "外观以角色本人已确认的发型、五官、肤色、服装和识别标志为准，不按族裔自动补全。",
      "world.ethnicity": "默认族裔 / 族群 / 物种",
      "world.ethnicityPlaceholder": "可选，仅填写剧本明确的族群或物种",
      "world.culturalStyle": "默认文化 / 时代服饰体系",
      "world.culturalStylePlaceholder": "例如：现代都市商务、中式古装、赛博机能风",
      "world.save": "保存项目基调",
      "world.saved": "项目默认基调已保存",
      "world.inherited": "继承项目默认：{value}",
      "world.unset": "未设置",
      "cast.ethnicity": "角色族裔 / 物种（可选）",
      "cast.culturalStyle": "文化 / 时代服饰",
      "cast.role": "角色定位 / 身份",
      "cast.description": "外貌与人物描述",
      "cast.editProfile": "编辑人物卡片",
      "cast.editJson": "编辑原始 JSON",
      "cast.addCharacter": "新增人物",
      "cast.removeCharacter": "移除",
      "cast.namePlaceholder": "角色名称",
      "cast.ethnicityPlaceholder": "留空继承项目默认，无依据请勿推断",
      "cast.culturalStylePlaceholder": "留空则继承项目默认（如：现代都市商务）",
      "cast.rolePlaceholder": "例如：主角 / 商业对手 / 投资人",
      "cast.descriptionPlaceholder": "骨相、肤色、发质、性格或关键服装细节",

      "review.title": "审核",
      "review.screenplayTitle": "02 剧本医生 · 审核结论",
      "review.screenplayHint": "剧本审核通过后，拆解结果才会写入项目并进入分镜工坊。",
      "review.approveScript": "审核通过",
      "review.rejectScript": "退回修改",
      "review.approvedScript": "剧本已通过审核",
      "review.rejectedScript": "剧本已退回修改",
      "review.needScreenplay": "当前项目还没有剧本，先写一版再审核。",
      "review.gotoExtract": "审核通过，去拆解",
      "review.gotoScreenplay": "去写剧本",
      "review.waiting": "等待审核",
      "review.lastDecision": "最近结论",
      "review.noDecision": "还没有审核记录",
      "review.pending": "待处理",
      "review.qualityNeedScore": "先运行剧本评分：13 维加权 ≥ 80、格式模块齐全、合规无否决、AI 五项可生成性通过，才能点「审核通过」。",
      "review.qualityCompliance": "合规一票否决：先处理侵权/违法/授权/平台规范问题，否则总分再高也不能通过。",
      "review.qualityFormat": "11 模块格式未通过：先补齐必须模块。",
      "review.qualityAi": "AI 可生成性五项未全部通过：角色可复现、场景可生成、动作可执行、镜头可拆分、视觉连续性。",
      "review.qualityScore": "当前加权分 {score}，低于 80；先按问题和建议修改，再重新评分。",
      "review.qualityPass": "质量门槛已通过：加权分 ≥ 80、格式通过、合规通过、AI 五项通过。",
      "review.approve": "通过",
      "review.reject": "驳回",
      "review.modified": "改一处后复核",
      "review.issueType": "问题类型（驳回/修改必选）",
      "review.repairHint": "系统修复建议",
      "review.notesPlaceholder": "审核备注（可选）",
      "review.history": "审核历史",
      "review.empty": "没有需要审核的内容。",
      "review.approved": "已通过",
      "review.rejected": "已驳回",
      "review.target": "对象",
      "review.noNotes": "无备注",

      "overview.title": "系统 · 从项目到提示词",
      "overview.hint": "这是整条 AI 短剧生产线的说明书：每一步需要什么、能做什么、交付什么，以及 14 个岗位的职责、能力、输入输出和硬约束。",
      "overview.stages": "生产步骤",
      "overview.roles": "岗位与故事开发",
      "overview.contracts": "数据契约",
      "overview.needs": "需要",
      "overview.abilities": "能力",
      "overview.delivers": "交付",
      "overview.constraints": "约束",
      "overview.model": "模型建议",
      "overview.enter": "进入本环节",
      "overview.noProject": "还没有项目。先去「项目」页写故事或创建项目，下面每个环节都会用到它。",
      "overview.flow": "流程",
      "overview.optional": "建议执行",
      "overview.setDefault": "设为默认",
      "overview.currentDefault": "当前默认",
      "overview.defaultMark": "默认",
      "overview.status": "状态",
      "overview.roleDuty": "职责",
      "overview.contractScreenplay": "剧本 11 模块",
      "overview.contractStoryboard": "分镜 15 字段",
      "constraint.title": "全流程逻辑约束与复核",
      "constraint.hint": "检查当前项目生产产物：生成前检查上游，生成时注入连续性约束，生成后自动复核；也可随时手动检查。每条问题须引用原文证据；有意设计由用户确认，系统不会擅自改稿。",
      "constraint.run": "手动复核当前项目",
      "constraint.model": "语义审校模型",
      "constraint.running": "正在复核…",
      "constraint.noArtifact": "当前没有可检查的剧本、拆解或分镜内容。",
      "constraint.noProject": "请先选择或创建项目。",
      "constraint.status.blocked": "发现明确冲突：需修正后再交付",
      "constraint.status.needs_review": "有候选问题：请人工确认",
      "constraint.status.passed_with_warnings": "通过，但有建议",
      "constraint.status.passed": "规则检查未发现问题",
      "constraint.status.partial": "语义检查未完成：请重试或人工检查",
      "constraint.counts": "明确冲突 {blocker} · 待确认 {review} · 建议 {warning}",
      "constraint.evidence": "原文证据",
      "constraint.suggestion": "建议处理",
      "constraint.source": "发现来源/置信度",
      "constraint.decision": "处理决定",
      "constraint.decisionSaved": "复核决定已保存",
      "constraint.decisionNote": "本次复核备注（可选）",
      "constraint.decisionNoteHint": "例如：导演确认这是角色故意穿旧衣；或注明已更新第 3 场后再次复核。",
      "constraint.markIntentional": "标记为有意设计",
      "constraint.markFixed": "已在新版本修复",
      "constraint.markDismissed": "忽略此候选",
      "constraint.preflight": "生成前候选",
      "constraint.postflight": "生成后自动检查",
      "constraint.manual": "手动复核结果",
      "constraint.collapse": "收起详情",
      "constraint.expand": "展开详情",
      "constraint.history": "最近复核记录",
      "constraint.noHistory": "暂无已保存的逻辑复核记录。",
      "constraint.modelOnly": "没有语义模型证据；规则候选不能视作完整语义审核已通过。",
      "overview.contractData": "ID / 时长 / 门禁",
      "system.title": "系统与 GPU",
      "system.gateway": "影视网关",
      "system.baseUrl": "网关地址",
      "system.token": "令牌",
      "system.tokenOk": "已配置",
      "system.tokenMissing": "未配置",
      "system.mode": "连接模式",
      "system.local": "本机",
      "system.remote": "内网 / Tailscale",
      "system.tools": "可用操作",
      "system.gpu": "GPU 状态",
      "system.gpuName": "显卡",
      "system.memory": "显存",
      "system.utilization": "利用率",
      "system.temperature": "温度",
      "system.processes": "进程",
      "system.queue": "任务队列",
      "system.queueDepth": "排队任务",
      "system.activeTask": "正在执行",
      "system.noQueue": "队列为空",
      "system.maintenance": "维护模式",
      "system.maintenanceOn": "维护中",
      "system.maintenanceOff": "正常",
      "system.maintenanceReason": "原因",
      "system.enterMaintenance": "进入维护模式",
      "system.exitMaintenance": "退出维护模式",
      "system.reset": "重置恢复状态",
      "system.reasonPlaceholder": "维护原因（可选）",
      "system.cancelTask": "取消",
      "system.cancelled": "已请求取消",
      "system.entered": "已进入维护模式",
      "system.exited": "已退出维护模式",
      "system.resetDone": "恢复状态已重置",
      "system.raw": "原始状态",
      "system.unavailable": "无法读取 GPU 状态",
      "system.recovery": "恢复原因",
      "system.lock": "占用者",

      "update.versionPending": "v? 待宿主重载",
      "update.versionRunning": "正在运行 v{version}",
      "update.versionDiskSuffix": "（磁盘上已是 v{diskVersion}，请完全退出并重启 DSH 才能激活宿主端最新修复；Cmd+R 仅刷新界面）",
      "update.versionHostPending": "宿主进程还没重新加载插件",
      "update.button": "🔄 自动更新",
      "update.updating": "⏳ 正在通过 DSH 更新...",
      "update.confirmTitle": "一键自动更新插件",
      "update.confirmPrompt": "是否自动更新插件？\n\n更新器会查询 GitHub 最新正式 Release，再调用 DSH 官方插件管理器将固定 commit 安装到当前 Profile。不会使用浮动的 main/latest 代码；更新后请完全退出并重启 DSH。",
      "update.planDetails": "目标版本：v{version}（{tag}）\n固定 commit：{commit}\n将更新 Profile：{profiles}\n计划有效 5 分钟；如果当前 Profile 在确认前发生变化，更新会取消。",
      "update.confirmAction": "开始自动更新",
      "update.inProgress": "正在查询 GitHub 正式 Release，并通过 DSH 官方插件管理器更新当前 Profile，请稍候...",
      "update.success": "🎉 插件已成功通过 DSH 更新{ver}{commit}！请完全退出并重启 DSH 激活宿主端最新修复（仅按 Cmd+R 不会重载宿主端 AI 代码）。",
      "update.upToDate": "✅ 已是最新版本 v{version}，无需更新。",
      "update.failed": "自动更新失败：{message}",
      "update.source": "安装来源：{kind} {ref} · 管理器更新类型：{update}",
      "update.kind.tag": "版本标签", "update.kind.commit": "固定提交", "update.kind.local": "本地路径", "update.kind.registry": "注册表", "update.kind.unknown": "无法识别",
      "update.reason.tag": "版本标签无法由管理器直接更新到指定提交。",
      "update.reason.local": "本地安装不支持 Git 自动更新。",
      "update.reason.unknown": "无法确认来源为官方仓库根目录的固定提交，请先核对来源。",
      "update.reason.registry": "注册表安装不能直接切换为 Git 更新。",
      "update.reason.notGit": "虽然来源为固定提交，但管理器未授权 Git 更新。",
      "update.reason.readonly": "当前安装只读，需先由管理员核查权限。",
      "update.reason.managerMissing": "暂未连接到 DSH 插件管理器。请在管理器加载完成后重新检查，当前未核实安装来源。",
      "update.reason.noInventory": "管理器未开放插件清单，暂时无法核实安装来源。",
      "update.reason.unavailable": "已读取安装信息，但当前管理器未开放更新操作。",
      "update.manual": "已安装 v{current}，有新版本 v{version}。请在 DSH 插件管理器核对安装来源和权限后手动安装以下地址。",
      "update.copy": "复制安装地址", "update.copied": "已复制安装地址", "update.copyFailed": "无法访问剪贴板，请在地址框中手动复制。",
      "update.reloadNow": "立即刷新网页",
    }

    const en = {
      ...planCopy(1),
      panel: "Film studio",
      title: "AI Film Studio",
      subtitle: "Projects, stories, screenplays, breakdowns, crew plans, prompts and reviews in one production workbench",
      refresh: "Refresh",
      refreshing: "Refreshing…",
      loading: "Connecting to the film gateway…",
      close: "Close",
      save: "Save",
      saving: "Saving…",
      cancel: "Cancel",
      add: "Add",
      delete: "Delete",
      viewRaw: "Show raw data",
      hideRaw: "Hide raw data",
      empty: "Nothing here yet",
      none: "—",
      updated: "Updated",
      gatewayMissing: "Gateway token is not configured",
      gatewayMissingHint: "Write the gateway token to ~/.dsh/film-studio.token or set FILM_STUDIO_API_TOKEN, then restart DSH.",
      selectProjectFirst: "Select a project first",
      project: "Project",
      projects: "Projects",
      stage: "Stage",
      status: "Status",
      actions: "Actions",
      details: "Details",
      count: "Count",
      created: "Created",
      updatedAt: "Updated",
      kind: "Kind",
      path: "Path",
      size: "Size",
      id: "ID",
      name: "Name",
      description: "Description",
      notes: "Notes",
      reviewer: "Reviewer",
      decision: "Decision",
      history: "History",
      time: "Time",
      all: "All",

      "tab.projects": "Projects",
      "tab.prepare": "Standalone",
      "prepare.title": "Start with existing material",
      "prepare.hint": "Start with a story, screenplay or shot list to create text and prompts without a project. Paste text or import TXT, Markdown or JSON. “Use for next step” fills in the input here without running the next step or saving to a project. Running sends text and structured data to the selected writing model and never renders media.",
      "prepare.stage": "Task",
      "prepare.story": "Analysis or synopsis → Story and character biographies",
      "prepare.screenplay": "Story → Screenplay",
      "prepare.breakdown": "Screenplay → Shot list",
      "prepare.plan": "Existing shots → Replan for a model",
      "prepare.assets": "Shots → Assets and sound design",
      "prepare.prompts": "Shots → Complete prompt pack",
      "prepare.input": "Previous artifact",
      "prepare.import": "Import text file",
      "prepare.useShots": "Use current project shots",
      "prepare.useScript": "Use current screenplay",
      "prepare.readStory": "Read the story first",
      "prepare.profileOnly": "Build profiles from existing prose",
      "prepare.keepStory": "Keep this draft and build profiles",
      "prepare.preserveStory": "Keep the complete story and fill missing profiles only",
      "prepare.run": "Produce artifact",
      "prepare.next": "Use for next step",
      "prepare.loaded": "Previous result loaded below. Current step: ",
      "prepare.continue": "This step has not run yet. Check the model and settings, then select “Produce artifact” below. The result will appear beneath the button on this page.",
      "prepare.writer": "Writing model (LLM)",
      "prepare.video": "Target video model",
      "prepare.compare": "Compare additional models (separate plans; may use extra model calls)",
      "prepare.image": "Target image model",
      "prepare.audio": "Target voice model",
      "prepare.music": "Target music model",
      "prepare.polish": "Polish prompts with the writing model (extra call)",
      "prepare.result": "Result",
      "prepare.baseline": "Use model duration limit",
      "prepare.waiting": "Processing text…",
      "prepare.badFile": "Use a TXT, MD or JSON file up to 2 MiB.",
      "prepare.badResult": "No usable artifact returned. Check the input or choose another writing model.",
      "prepare.downloadError": "Could not download. Copy the text or structured result below.",
      "prepare.review": "Resolve the reported issues before continuing.",
      "bible.title": "Asset bible · Review before screenplay",
      "bible.guide": "Edit world, characters, scenes, props and timeline in the JSON below. Check nationality, nation, ethnicity, race, culture and species separately. Do not infer identity from names or appearance.",
      "bible.timeline": "Timeline snapshot at generation",
      "bible.date": "Date",
      "bible.scene": "Scene",
      "bible.season": "Season",
      "bible.age": "Age in years",
      "bible.unknown": "Check required",
      "bible.editor": "Asset bible JSON",
      "bible.hint": "For each event check date, scene, season, characters, props and changes. Edits require fresh confirmation. The server validates the new draft and recalculates ages before generating the screenplay.",
      "bible.changed": "Editing a new draft. The original snapshot, issues and original exports do not include these edits.",
      "bible.invalid": "Invalid JSON. Check quotes, commas and brackets.",
      "bible.shape": "Expected an object with a world object and characters, scenes, props and timeline arrays.",
      "bible.confirm": "I have reviewed the current asset bible and timeline and confirm handoff to the screenwriter.",
      "bible.original": "Original story output",
      "bible.export": "Export edited JSON",
      "prepare.replan": "Replan from this version",
      "prepare.exportVariant": "Export prompts for this model",
      "tab.screenplay": "Screenplay",
      "tab.dialogue": "Dialogue",
      "tab.ai": "Script review",
      "tab.extract": "Breakdown & setup",
      "tab.workbench": "Storyboard lab",
      "tab.wbSetup": "Shot setup",
      "tab.wbCrew": "Crew (optional)",
      "tab.wbAssets": "1 Shot assets",
      "tab.wbShots": "2 Shot prompts",
      "tab.wbContinuity": "3 Continuity",
      "tab.cast": "Cast & items",
      "tab.storyboard": "Storyboards",
      "tab.review": "Review",
      "tab.system": "System",
      "tab.optional": "optional",
      "tab.groupFlow": "Flow",
      "tab.groupData": "Reference",
      "tab.groupSystem": "Learn",
      "tab.learning": "Prompt learning",
      "tab.scrollLeft": "Scroll tabs left",
      "tab.scrollRight": "Scroll tabs right",
      "tab.crew": "Virtual crew",
      "crew.title": "Virtual crew · 12 production roles",
      "crew.hint": "Run the V2.0 industrial pipeline role by role: each role has a fixed system prompt, upstream inputs, delivery contract and model route; outputs are versioned per project.",
      "crew.refresh": "Refresh crew state",
      "crew.loading": "Loading crew state…",
      "crew.needProject": "Select a project before running crew roles.",
      "crew.run": "Run this role",
      "crew.running": "Running…",
      "crew.model": "Role model",
      "crew.input": "Extra input / requirement",
      "crew.inputPlaceholder": "e.g. episode 1 only; 9:16 vertical; make this shot a rainy night…",
      "crew.output": "Role delivery",
      "crew.noOutput": "No delivery yet.",
      "crew.parseError": "The model returned malformed JSON; the raw answer is kept in the delivery panel.",
      "crew.runDone": "Role delivery saved",
      "crew.runFailed": "Role run failed",
      "crew.updated": "Updated",
      "crew.upstream": "Upstream",
      "crew.flow": "Flow",
      "crew.globalRules": "Global rules: LOCKED/EDITABLE/TEMPORARY data; clean frames; 3–5s single-shot; I2V/R2V split; no cross-role edits.",
      "crew.roleStatus": "Role status",
      "crew.statusRevision": "This is not a system error. It is the review verdict: the current delivery needs changes before render/backfill. The actionable issues are below; if only the status came back, press “Ask AI to fill the issue list”.",
      "crew.statusApproved": "Approved; you can move to the next step.",
      "crew.statusLocked": "Locked; do not change it unless you unlock it first.",
      "crew.statusReview": "Submitted and waiting for review or the next confirmation.",
      "crew.statusDraft": "Draft only; still editable.",
      "crew.statusParse": "The model output is not parseable JSON. The raw text is kept; rerun when ready.",
      "crew.statusOther": "The role returned a delivery; read the issues below.",
      "crew.scope": "Review scope",
      "crew.basedOn": "Based on {count} source(s): screenplay / breakdown / characters / scenes / props",
      "crew.issueCount": "{count} concrete issue(s)",
      "crew.severityA": "A critical, must fix",
      "crew.severityB": "B severe, should fix",
      "crew.severityC": "C minor, record it",
      "crew.severityD": "D optimization",
      "crew.severityUnknown": "Unrated",
      "crew.suggestion": "Suggested fix",
      "crew.responsible": "Responsible role",
      "crew.brokenRelations": "{count} relation(s) reference a character that is not defined; add the character or remove the relation.",
      "crew.fixThis": "Fix this item",
      "crew.noIssues": "The model returned only the verdict, without a concrete issue list. Press “Ask AI to fill the issue list” to re-review.",
      "crew.aiComplete": "Ask AI to fill the issue list",
      "crew.gotoShots": "Fix in shots",
      "crew.gotoAssets": "Fix in assets",
      "crew.gotoScript": "Fix in screenplay",
      "crew.raw": "View raw delivery JSON",
      "crew.recheckInstruction": "The delivery is marked REVISION_REQUIRED, but the issue/rework list is incomplete. Follow your JSON contract and fill in severity (A/B/C/D), location, problem, suggestion and responsible_agent for every issue; do not return only the status fields.",
      "crew.saveScreenplay": "Save as screenplay version",
      "crew.saveScreenplayDone": "Screenplay version saved; open Script review",

      "pipeline.title": "Production flow",
      "pipeline.main": "Main:",
      "pipeline.optional": "Optional:",
      "pipeline.hint": "Recommended order: screenplay → review and approve → breakdown & setup → Storyboard lab; send prompts to an external model to generate video.",
      "pipeline.roles": "Story developer → story editor → 01 writer → 02 script doctor → 03 character architect → 04 director → 05 DP / 06 acting → 07/08/09 art → 10 image / 11 video → 12 continuity",
      "pipeline.screenplay": "Screenplay",
      "pipeline.review": "Script review",
      "pipeline.extract": "Breakdown",
      "pipeline.workbench": "Storyboard lab",
      "pipeline.done": "Done",
      "pipeline.current": "Current",
      "pipeline.todo": "To do",
      "pipeline.open": "Open",
      "pipeline.blockedReview": "Review the screenplay first",
      "pipeline.needScript": "Write the screenplay first",
      "pipeline.needExtract": "Break the screenplay down first",
      "pipeline.needPrompts": "Generate shot prompts",
      "workflow.title": "Start here",
      "workflow.subtitle": "Recommended route for a saved project. Follow this path; you do not need to open every page.",
      "workflow.primary": "Project → screenplay → review and approve → breakdown & setup → 1 shot assets → 2 shot prompts → 3 continuity",
      "workflow.start": "No complete screenplay yet: enter a story synopsis in the creation card at the top of this page and generate one. Already have a screenplay: open Screenplay, paste it, and save.",
      "workflow.end": "The plugin produces prompt text. Copy it into an external video tool such as Seedance or HappyWan to generate the video.",
      "workflow.otherTitle": "How are Standalone production and Production planning different?",
      "workflow.standalone": "Standalone production: work without a project, one text stage at a time. Click Generate output for each stage. Pass to next only fills the next input on this page; it does not write to a project. Download the results before leaving.",
      "workflow.planning": "Production planning: open it from Project or Standalone production to create a text draft from a project screenplay or standalone source.",
      "workflow.unattended": "With Unattended · automatic text checks selected, a healthy run drafts, performs an independent review, and validates the text without asking you to continue each stage. You still choose the source and text model, set a request cap, and start it. Review the result afterward; formal approval and video generation are separate. The request cap counts calls, not dollars. A reached cap, uncertain service status, or failed checks needs human attention.",
      "workflow.externalVideo": "External video generation",
      "workflow.optionalScore": "AI scoring",
      "workflow.optionalAnalysis": "Analysis",

      "quick.title": "Start from a screenplay",
      "quick.hint": "Create a project and save the first screenplay version; AI script review comes next.",
      "quick.projectName": "Project name",
      "quick.projectPlaceholder": "e.g. Rainy Night",
      "quick.screenplayTitle": "Screenplay title",
      "quick.screenplayBody": "Screenplay body",
      "quick.screenplayPlaceholder": "Paste or write the screenplay here…",
      "quick.create": "Create project and save screenplay",
      "quick.createProjectOnly": "Create project only",
      "quick.creating": "Creating…",
      "quick.created": "Project created and screenplay saved",
      "quick.saved": "Screenplay saved",
      "quick.needName": "Enter a project name first.",
      "quick.needBody": "Write the screenplay body first.",
      "quick.goReview": "Go to script review",
      "quick.startInProject": "Write a screenplay in this project",

      "projects.new": "New project",
      "projects.namePlaceholder": "Project name",
      "projects.briefPlaceholder": "One-line brief (optional)",
      "projects.create": "Create project",
      "projects.createOnly": "Create project only",
      "projects.newTitle": "New project · story to screenplay",
      "projects.continueTitle": "Current project · generate another screenplay",
      "projects.storyHint": "The project's story synopsis; the script doctor and AI rewrite use it to avoid dropping scenes or lines.",
      "projects.storyPlaceholder": "This project has no story synopsis yet. Write one, save it, then generate the screenplay.",
      "projects.saveStory": "Save story",
      "projects.storySaved": "Story synopsis saved",
      "projects.history": "Projects",
      "projects.historyHint": "Open a project to keep working; create a new one above with a story and generate its screenplay.",
      "projects.current": "Current",
      "projects.open": "Open",
      "projects.creating": "Creating…",
      "projects.created": "Project created",
      "projects.empty": "No projects yet. Create one below, or upload an asset to start.",
      "projects.selected": "Current project",
      "projects.stageLine": "Production stage",
      "projects.export": "Export project",
      "projects.exported": "Export completed",
      "projects.exports": "Exports",
      "projects.skipped": "Skipped stages",
      "projects.skip": "Skip stage",
      "projects.skipStage": "Stage name",
      "projects.skipReason": "Reason (required)",
      "projects.skipDo": "Skip it",
      "projects.skippedDone": "Stage skipped",
      "projects.upload": "Upload asset",
      "projects.uploadKind": "Asset kind",
      "projects.uploadChoose": "Choose file",
      "projects.uploadDo": "Upload to server",
      "projects.uploading": "Uploading…",
      "projects.uploaded": "Asset uploaded",
      "projects.uploadHint": "The file streams into the configured gateway's ingest directory for later workflow use.",
      "projects.assets": "Assets",
      "projects.assetsEmpty": "No assets yet.",
      "projects.metrics": "Project overview",
      "projects.reports": "Analysis reports",
      "projects.screenplays": "Screenplay versions",
      "projects.storyboards": "Storyboards",
      "projects.shots": "Shots",
      "projects.characters": "Characters",
      "projects.locations": "Locations",
      "projects.events": "Recent events",

      "analysis.title": "Shot analysis reports and storyboard import",
      "analysis.reports": "Analysis reports",
      "analysis.empty": "No analysis report yet. Import an external analysis JSON.",
      "analysis.import": "Import analysis report",
      "analysis.importHint": "Paste the analysis document JSON or choose a .json file. Importing backfills characters, locations and shots.",
      "analysis.importPlaceholder": "Paste analysis document JSON…",
      "analysis.chooseFile": "Choose JSON file",
      "analysis.importDo": "Import report",
      "analysis.imported": "Analysis report imported",
      "analysis.invalidJson": "JSON parse failed",
      "analysis.task": "Task",
      "analysis.summary": "Summary",
      "analysis.shots": "Detected shots",
      "analysis.shotName": "Shot",
      "analysis.shotTime": "Time",
      "analysis.shotSize": "Framing",
      "analysis.dialogue": "Dialogue",
      "analysis.reviewStatus": "Review status",
      "analysis.importedAt": "Imported",
      "analysis.decomposition": "Four analysis fields",
      "analysis.decompose": "Decompose a screenplay",
      "analysis.decomposeHint": "Turn a screenplay into dialogue, characters/items, scenes and shots whose actions continue from the previous shot.",
      "analysis.decompTitle": "Screenplay title",
      "analysis.decompScript": "Screenplay text",
      "analysis.decompPlaceholder": "Paste a screenplay, or load the current one",
      "analysis.loadScreenplay": "Load current screenplay",
      "analysis.decomposeRun": "Decompose",
      "analysis.decomposing": "Decomposing…",
      "analysis.writeProject": "Write to project",
      "analysis.decomposed": "Decomposition written to the project",
      "analysis.gotoWorkbench": "Generate shot prompts in Storyboard lab",
      "analysis.gotoStoryboard": "View storyboards",
      "analysis.connectPrev": "Connects previous",
      "analysis.noModel": "Pick a decomposition model in script review first.",
      "extract.title": "04 Director · screenplay breakdown",
      "extract.hint": "Content extraction only: split the approved screenplay into dialogue, cast, items, scenes and shots and write them to the project. No visual style and no prompt generation here; prompts are generated after 分镜设置.",
      "extract.gate": "The screenplay has not passed review. Finish script review before breaking it down.",
      "extract.gateAction": "Go to script review",
      "extract.approved": "The screenplay is approved and ready to break down",
      "extract.exists": "This project already has a breakdown: {shots} shots. Running it again replaces those breakdown shots; manual shots stay.",
      "extract.shotDuration": "Shot duration range",
      "extract.shotDurationHint": "Controls per-shot duration (integer seconds only, no decimals); longer dialogue extends to the upper bound, then split the shot instead of cutting lines.",
      "extract.selectionSummary": "This breakdown: per shot {duration} · genre {genre} · style {style}",
      "extract.genre": "Genre (visual baseline)",
      "extract.style": "Visual style (visual baseline)",
      "extract.run": "Start breakdown",
      "extract.running": "Breaking down…",
      "extract.readonly": "The approved screenplay body is used as-is; to change it, reject the review or create a new version.",
      "extract.needProject": "No project yet. Create one with a screenplay first.",
      "extract.needScreenplay": "This project has no screenplay yet.",
      "extract.startScript": "Start with a screenplay",
      "extract.writeProject": "Write to project",
      "extract.written": "Breakdown written to the project",
      "extract.autosaved": "Breakdown auto-saved as a draft version",
      "extract.gotoWorkbench": "Generate prompts in Storyboard lab",
      "extract.summary": "Breakdown result",
      "extract.summaryEmpty": "No breakdown result yet.",
      "extract.dialogues": "Dialogue",
      "extract.items": "Items",
      "extract.scenes": "Scenes",
      "extract.shots": "Shots",
      "extract.crewTitle": "Crew (optional) · 05 DP / 06 Acting / 09 Props & costume",
      "extract.crewHint": "Not required; their deliveries become upstream constraints for shot assets/prompts.",
      "extract.crewOpen": "Run crew (optional, can skip)",
      "extract.jobInterrupted": "The breakdown job was interrupted (plugin reload/page refresh). Press “Re-run breakdown” to resume from the last completed chunk; finished chunks are not repeated.",
      "extract.coverage": "Coverage",
      "extract.coverageOk": "Coverage passed: every dialogue line, script_anchor and scene opening_anchor is claimed.",
      "extract.coverageFail": "Coverage failed: a dialogue line, shot anchor or scene opening anchor is missing; cannot write it to the project.",
      "extract.coverageDetail": "{anchored}/{shots} shots anchored · {visual} visual-fill shot(s)",
      "extract.missingDialogue": "Unclaimed dialogue",
      "extract.unanchoredShots": "Shots missing script_anchor",
      "extract.openingAnchorMissing": "Scenes missing opening_anchor",
      "extract.coverageBlocked": "Coverage failed — re-break down first",
      "extract.coverageRepaired": "Attached {count} unclaimed dialogue line(s) to the closest shots; review before writing.",
      "extract.coverageRecheck": "Recheck coverage",
      "extract.coverageRechecking": "Checking…",
      "extract.coverageRechecked": "Coverage rechecked; missing dialogue was attached where possible",
      "extract.result": "Breakdown text",
      "extract.script": "Screenplay body",
      "extract.characterList": "Characters",
      "extract.itemList": "Items",
      "extract.sceneList": "Scenes",
      "extract.dialogueList": "Dialogue",
      "extract.shotList": "Shots",
      "extract.rerun": "Break down again",
      "extract.noText": "This breakdown returned no readable text; expand the raw data to inspect the full response.",
      "extract.nextWorkbench": "Next: Shot assets",
      "extract.chunkHint": "Long screenplays are split into paragraph chunks and merged; this can take 1–2 minutes.",
      "dialogue.title": "Dialogue",
      "dialogue.empty": "This analysis has no dialogue data.",
      "dialogue.time": "Time",
      "dialogue.speaker": "Speaker",
      "dialogue.text": "Line",
      "dialogue.hint": "From Script AI's complete dialogue list; falls back to shot dialogue when that section is absent.",
      "cast.items": "Items",
      "cast.itemsEmpty": "This analysis has no prop data.",
      "cast.itemsHint": "Collected from each shot's prop field; cast and locations are editable, items are read-only for now.",
      "cast.peopleItemsSection": "Script AI's cast & items section",
      "ai.models": "Model settings",
      "ai.modelsHint": "Each step can use a different model; screenplay scoring can use several models as a panel.",
      "ai.noModels": "DSH has no model route yet. Configure one in settings first.",
      "ai.step.score": "Screenplay scoring (multiple)",
      "ai.step.optimize": "Script doctor rewrite (single)",
      "ai.step.writer": "AI screenwriter (single)",
      "ai.step.assets": "Asset prompts (single)",
      "ai.step.shots": "Shot prompts (single)",
      "ai.step.redraw": "Shot redraw (single)",
      "ai.step.learn": "Gene extraction (single)",
      "ai.step.decompose": "Screenplay decomposition (single)",
      "ai.storyboardPending": "Both storyboard stages are live in Storyboard lab; the choices here drive that generation.",
      "ai.score": "Screenplay scoring",
      "ai.scoreHint": "The same screenplay goes to several models independently; the page averages the scores and keeps every opinion.",
      "ai.criteria": "Focus points",
      "ai.runScore": "Run scoring",
      "ai.scoring": "Scoring…",
      "ai.average": "Average",
      "ai.noScreenplay": "This project has no screenplay yet; save one under Screenplay first.",
      "ai.selectModels": "Select at least one scoring model.",
      "ai.dimensions": "Dimensions",
      "ai.strengths": "Strengths",
      "ai.problems": "Problems",
      "ai.suggestions": "Suggestions",
      "ai.summary": "Summary",
      "ai.storyBase": "Story baseline",
      "ai.storyMissing": "This project has no story synopsis yet; add and save one on the Projects tab so the doctor and rewrite can use it.",
      "ai.preservation": "Original preservation check",
      "ai.preservationOk": "Scenes and key dialogue preserved",
      "ai.preservationWarning": "The rewrite lost {scenes} scenes and {lines} dialogue lines; an automatic repair was attempted, please inspect before saving.",
      "ai.structure": "Structure check",
      "ai.modulePresent": "present",
      "ai.moduleMissing": "missing",
      "ai.missingModules": "Required modules missing: {modules}",
      "ai.failed": "Call failed",
      "ai.optimize": "Script doctor rewrite",
      "ai.optimizeHint": "Pick one model, merge the reviews and your requirement into a new version; saving adds it to the screenplay history.",
      "ai.writer": "AI screenwriter rewrite",
      "ai.writerHint": "The AI screenwriter rewrites a version from the review scores, problems, suggestions and the doctor draft; it keeps the core story and relationships but may restructure scenes and dialogue.",
      "ai.writerRequirement": "Writer requirement (optional)",
      "ai.writerPlaceholder": "e.g. make episode one open harder and end on a bigger hook",
      "ai.runWriter": "Let the AI screenwriter rewrite",
      "ai.writing": "AI screenwriter is rewriting…",
      "ai.writerResult": "AI screenwriter draft",
      "ai.writerNoModel": "Select an AI screenwriter model first.",
      "ai.characterStage": "03 Character & relationship architect",
      "ai.characterStageHint": "Run after the screenplay is approved: builds CHAR_ID, psychology, REL_ID, VOICE_ID and the information-gap matrix for 04/07/09 and the prompt stages.",
      "ai.writerSaved": "Saved as a new screenplay version (AI screenwriter)",
      "ai.writerNoContext": "No review or doctor draft yet; the AI screenwriter will mainly follow your requirement. Running score and doctor first is recommended.",
      "narrative.agent": "Narrative design agent",
      "narrative.ready": "Designed",
      "narrative.pending": "Not designed",
      "narrative.design": "Design narrative",
      "narrative.redesign": "Redesign",
      "narrative.working": "Designing…",
      "narrative.hint": "Decide how the story is told first: structure, information release, emotional curve, conflict, pacing, twists, suspense and per-episode hooks. The screenwriter follows this design.",
      "narrative.empty": "No narrative design yet. Design it before the head writer drafts the screenplay.",
      "narrative.structure": "Structure",
      "narrative.constraints": "Genre constraints",
      "narrative.view": "View full narrative plan",
      "narrative.model": "Narrative model",
      "narrative.saved": "Narrative design saved to project",
      "ai.writerCreate": "01 Head writer · start from a synopsis",
      "ai.writerCreateHint": "Start from a scene analysis or synopsis, or rewrite an existing story. The screenwriter reads the story and its character biographies together.",
      "ai.synopsis": "Story synopsis",
      "ai.synopsisPlaceholder": "e.g. a man betrayed and killed by his first love is reborn and buys an old violin case for three yuan to take revenge on everyone who looked down on him.",
      "ai.synopsisAllHint": "Every character, event, key line and the ending in the synopsis goes into the screenplay, not just the first part.",
      "ai.writerProjectName": "Project name",
      "ai.writerTitle": "Screenplay title (optional)",
      "ai.writerGenre": "Genre (optional)",
      "ai.genreUnset": "Unset / infer from story",
      "ai.episodeCount": "Episodes",
      "ai.singleEpisodeHint": "1 episode = single-episode short drama: write one complete episode only.",
      "ai.moreSettings": "More settings (title / genre / episodes / duration / requirement)",
      "ai.duration": "Episode duration range",
      "ai.generate": "Generate screenplay",
      "ai.generating": "AI screenwriter is writing…",
      "ai.writerPreview": "AI screenwriter draft",
      "ai.saveDraft": "Save as screenplay and open",
      "ai.autoSaved": "Auto-saved to screenplay",
      "ai.openScreenplay": "Open screenplay",
      "ai.synopsisRequired": "Write a story synopsis first.",
      "ai.storyUse": "Use this story",
      "ai.storyChange": "Adapt the story",
      "ai.storyRewrite": "Rewrite the story",
      "ai.storyChangeHint": "Adapt minor scenes while keeping the motivations, hook, key events and payoff.",
      "ai.storyRewriteHint": "Rewrite the prose, dialogue and staging. Check the premise, hook, pacing and payoff against the source.",
      "ai.storyGenerate": "Write story and character bios",
      "ai.storyWorking": "Writing a new story…",
      "ai.storySeedRequired": "Write a spark, genre, or existing story first.",
      "ai.storyReady": "The story and character bios are ready.",
      "storyDev.bios": "Character biographies",
      "storyDev.paired": "Screenwriting reads this story and its character bios together. You can also review the episode beats first.",
      "bio.background":"Background and work","bio.portrait":"Appearance and habits","bio.inner":"Personality and emotion","bio.relationships":"Relationships and subtext","bio.choice":"Choices and stakes","bio.behavior":"Observable behavior","bio.evidence":"Story evidence",
      "storyDev.developer": "Story developer",
      "storyDev.reviewer": "Story editor",
      "storyDev.run": "Develop story bible",
      "storyDev.working": "Developing story",
      "storyDev.pending": "Not locked",
      "storyDev.locked": "Story bible locked",
      "storyDev.aborted": "Story development did not pass. Revise the idea and retry.",
      "storyDev.failed": "Story development failed",
      "storyDev.bible": "View story bible and beats",
      "storyDev.hint": "After adaptation or rewriting, the developer drafts the bible and the editor reviews it independently. The screenwriter can only read the locked result.",
      "projects.switch": "Switch project",
      "projects.switchEmpty": "No other projects yet",
      "ai.requirement": "Requirement",
      "ai.requirementPlaceholder": "e.g. stronger first-three-second hook, less voice-over, an ending twist",
      "ai.runOptimize": "Generate rewrite",
      "ai.optimizing": "Rewriting…",
      "ai.optimized": "Rewrite",
      "ai.changes": "Changes",
      "ai.saveVersion": "Save as new screenplay version",
      "ai.saved": "Saved as a new screenplay version",
      "ai.open": "AI scoring & rewrite",
      "ai.noScores": "No scores yet.",
      "ai.dimension.commercial": "Commercial",
      "ai.dimension.structure": "Structure",
      "ai.dimension.opening": "Opening hook",
      "ai.dimension.pacing": "Pacing",
      "ai.dimension.conflict": "Conflict",
      "ai.dimension.character": "Character",
      "ai.dimension.emotion": "Emotion",
      "ai.dimension.twist": "Twist/suspense",
      "ai.dimension.dialogue": "Dialogue",
      "ai.dimension.producibility": "Scene/producibility",
      "ai.dimension.logic": "Logic/continuity",
      "ai.dimension.compliance": "Compliance",
      "ai.dimension.ai_generability": "AI generability",
      "ai.formatOk": "Format passed",
      "ai.formatFail": "Format missing",
      "ai.complianceVeto": "Compliance veto",
      "ai.complianceOk": "Compliance passed",
      "ai.aiCheckOk": "AI generability passed",
      "ai.aiCheckIncomplete": "AI generability incomplete",
      "ai.passedCount": "{count} model(s) reach 80",
      "ai.contentPassed": "Ready for storyboard",
      "ai.contentBlocked": "Needs revision",
      "workbench.hint": "Use Storyboard Studio's five axes to turn a script into asset prompts and per-vendor shot prompts; the asset and shot stages can use different models.",
      "workbench.script": "Script",
      "workbench.scriptPlaceholder": "Paste or import a script; scene headers such as 第N场 / 【场景】 / INT. split it",
      "workbench.titleField": "Project name",
      "workbench.genres": "Genres (multiple)",
      "workbench.style": "Visual style",
      "workbench.duration": "Shot duration",
      "workbench.durationMax": "Max shot seconds",
      "workbench.aspect": "Aspect",
      "workbench.audio": "Audio",
      "workbench.vendors": "Target vendors (multiple)",
      "workbench.modalities": "Modalities",
      "workbench.useLocked": "Reuse locked assets",
      "workbench.generate": "Generate",
      "workbench.generating": "Generating…",
      "workbench.saving": "Saving…",
      "workbench.assets": "07/08/09 Art department assets",
      "workbench.shots": "10/11 Prompts · shots",
      "workbench.characters": "Characters",
      "workbench.scenes": "Scenes",
      "workbench.props": "Props",
      "workbench.notices": "Notices",
      "workbench.empty": "Nothing generated yet.",
      "workbench.emptyHint": "“Import from project” only loads the screenplay/breakdown shots; it does not invent prompts. Generate prompts in Shot assets first.",
      "workbench.goAssets": "Go to Shot assets",
      "workbench.noShotsGenerated": "Generation finished but returned zero shots; the model may have returned only assets or empty JSON. Check the error/notices above and regenerate.",
      "workbench.networkPartial": "Network interrupted, but partial results were saved ({shots} shots). Review them in Shot prompts or regenerate to complete.",
      "workbench.count": "{count}",
      "workbench.camera": "Camera",
      "workbench.action": "Action",
      "workbench.dialogue": "Dialogue",
      "workbench.prompt": "Prompt",
      "workbench.negative": "Negative",
      "workbench.assetsModel": "Asset model",
      "workbench.shotsModel": "Shot model",
      "workbench.openSettings": "Set models in script review",
      "workbench.needScript": "Paste a script first.",
      "workbench.needGenres": "Pick at least one genre.",
      "workbench.needVendors": "Pick at least one vendor.",
      "workbench.needModalities": "Pick at least one modality.",
      "workbench.failed": "Generation failed",
      "workbench.saved": "Saved to the storyboard project library",
      "workbench.connectPrev": "Connect previous",
      "workbench.refs": "References",
      "workbench.loadingRules": "Loading rule libraries…",
      "workbench.noModel": "Select an asset/shot model first.",
      "workbench.loadScreenplay": "Load project screenplay",
      "workbench.projects": "Project library",
      "workbench.noProjects": "No storyboard project saved yet.",
      "workbench.saveProject": "Save project",
      "workbench.savedProject": "Project saved",
      "workbench.load": "Load",
      "workbench.loaded": "Project loaded",
      "workbench.partial": "Partial result",
      "workbench.remove": "Delete",
      "workbench.removed": "Project deleted",
      "workbench.exportJson": "Export JSON",
      "workbench.exportMd": "Export Markdown",
      "workbench.lock": "Lock",
      "workbench.locked": "Locked",
      "workbench.unlock": "Unlock",
      "workbench.lockedAssets": "Locked assets",
      "workbench.noLocked": "No locked assets yet.",
      "workbench.lockHint": "Locked assets are reused as established assets in the next generation.",
      "workbench.redraw": "Redraw this shot",
      "workbench.redrawPlaceholder": "Redraw instruction (optional)",
      "workbench.redrawing": "Redrawing…",
      "workbench.recommendModel": "Recommend model",
      "workbench.recommending": "Filtering models…",
      "workbench.recommended": "Recommended profile",
      "workbench.alternatives": "Alternative profiles",
      "workbench.eliminated": "Failed hard constraints",
      "workbench.useVendor": "Use this profile",
      "workbench.vendorReason": "Reason for overriding",
      "workbench.overrideNeedReason": "Choose a reason before using an alternative profile.",
      "workbench.redrew": "Shot redrawn",
      "workbench.frameStart": "Start frame prompt",
      "workbench.frameEnd": "End frame prompt",
      "workbench.framePair": "Start/end frame review",
      "workbench.frameTransition": "Transition action",
      "workbench.frameApprove": "Approve frame pair",
      "workbench.frameReject": "Send back for rework",
      "workbench.framePending": "Awaiting human review",
      "workbench.frameApproved": "Approved by reviewer",
      "workbench.frameMismatch": "Frame dimensions do not match. Regenerate one image.",
      "workbench.frameHumanCheck": "Check character identity, clothing, light direction and the end pose. Semantic consistency requires visual human review.",
      "workbench.frameNote": "One requested change (optional)",
      "workbench.rules": "Rule libraries",
      "workbench.rulesHint": "Rules ship read-only; edit src/storyboard/data/*.json to change them.",
      "workbench.learning": "Feed-learning library",
      "workbench.learnHint": "Paste a prompt that worked; it is distilled into reusable genes, and a category over 15 samples compresses into five golden rules.",
      "learning.title": "Prompt learning · gene library",
      "learning.hint": "Distil a working prompt into reusable genes; this is not project data and does not change the current project.",
      "learning.taxonomy": "Categorized by current defaults: genre {genre} · style {style} · vendor {vendor} · modality {modality}",
      "learning.model": "Extraction model",
      "workbench.learnSample": "Prompt sample",
      "workbench.learnPlaceholder": "Paste a prompt that actually worked (at least 20 characters)",
      "workbench.extract": "Extract and store",
      "workbench.extracting": "Extracting…",
      "workbench.learned": "Stored",
      "workbench.golden": "Golden rules",
      "workbench.noLearned": "No samples yet.",
      "workbench.sampleTooShort": "Sample is too short; at least 20 characters.",
      "workbench.samples": "{count}",
      "workbench.edit": "Edit",
      "workbench.save": "Save",
      "workbench.cancel": "Cancel",
      "workbench.assetUpdated": "Asset prompt updated",
      "workbench.genes": "Genes (one per line)",
      "workbench.skeleton": "Skeleton",
      "workbench.sampleUpdated": "Sample updated",
      "workbench.sync": "Import from project",
      "workbench.synced": "Synced the project screenplay, cast, items, scenes and shots",
      "workbench.syncHint": "Approved screenplay and breakdown are pulled in automatically; generated prompts stay in the Storyboard lab project library.",
      "workbench.link": "Linked film project",
      "workbench.noLink": "No film project linked. Prompts still work standalone, but nothing is written back.",
      "workbench.linked": "Linked; the project screenplay and breakdown feed generation",
      "workbench.usePlan": "Use the breakdown shots",
      "workbench.planCount": "{count} breakdown shots",
      "workbench.knownCount": "Breakdown entities: {characters} characters / {scenes} scenes / {props} props",
      "workbench.noPlan": "The project has no breakdown shots yet; the script is split into shots instead.",
      "workbench.backfill": "Write prompts back to project shots",
      "workbench.backfilled": "Wrote prompts for {count} shots",
      "workbench.backfillMismatch": "The project has {project} breakdown shots but {generated} were generated. Sync the breakdown or turn off “Use the breakdown shots”.",
      "workbench.backfillNeedProject": "Select a film project before writing prompts back.",
      "workbench.stepExport": "3 Review and export",
      "workbench.autoLinked": "Loaded the Storyboard lab record linked to this project",
      "workbench.autoSynced": "Pulled in the current project screenplay and breakdown",
      "workbench.filmProject": "Film project",
      "workbench.storyboardProject": "Storyboard lab project",
      "workbench.promptCount": "{count} shot prompts generated",
      "workbench.stepGenerate": "1 Generate prompts",
      "workbench.stepBackfill": "2 Write back",
      "workbench.noPromptYet": "No shot prompts yet; use “Generate prompts” above first.",
      "workbench.generateHint": "Set the screenplay, genre, style, vendors and modalities, then use “1 Generate prompts” at the top.",
      "workbench.continuityStage": "12 Continuity supervisor (after backfill)",
      "workbench.continuityStageHint": "Cross-shot continuity review of the project shots: axis, costume, props, scene topology, lip-sync and fake subtitles; returns A/B/C rework orders and trim suggestions.",
      "workbench.continuityEmpty": "Backfill project shots, or load an existing project with shots, before running continuity review.",
      "workbench.currentSelection": "Current:",
      "workbench.adjust": "Adjust",
      "workbench.none": "Not set",
      "workbench.settings": "Generation setup",
      "workbench.settingsHint": "Only chooses prompt-generation specs: genre/style/per-shot duration/aspect/audio. It does not re-break down the screenplay.",
      "workbench.settingsOnly": "This page only saves settings; it does not generate prompts. Generation happens in Shot assets and Shot prompts.",
      "workbench.stageHelp.setup": "Setup only saves configuration and does not generate prompts; next go to Shot assets.",
      "workbench.stageHelp.crew": "Crew is an optional quality layer (05/06/09); it does not generate prompts. Next go to Shot assets.",
      "workbench.stageHelp.assets": "Shot assets write character/scene/prop prompts; then go to Shot prompts for the per-shot prompts.",
      "workbench.stageHelp.shots": "Shot prompts write per-shot prompts; after generating, backfill the project and review in Continuity.",
      "workbench.stageHelp.continuity": "Review continuity and write approved prompts back to the project; then check the delivery gate and export from the project page.",
      "workbench.scriptLoaded": "Screenplay loaded",
      "workbench.noScript": "No screenplay loaded",
      "workbench.nextAssets": "Next: Shot assets",
      "workbench.nextShots": "Next: Shot prompts",
      "workbench.advanced": "Advanced (target vendors / modalities)",
      "workbench.sub.script": "Script & setup",
      "workbench.sub.crew": "Crew",
      "workbench.sub.assets": "Assets",
      "workbench.sub.shots": "Shots",
      "workbench.sub.continuity": "Continuity",
      "workbench.crewStage": "05 DP / 06 Acting / 09 Props & costume (after breakdown · before generation)",
      "workbench.crewPlacement": "Run after breakdown and before generating prompts; they read the shot list/entities and produce upstream constraints. Optional.",
      "workbench.crewOpen": "Run crew (optional)",
      "workbench.crewStageHint": "Run these three roles first; their deliveries are injected into the 10 image and 11 video prompt stages. Generation also works without them, but loses axis, performance timing and costume/prop state.",
      "workbench.speechTiming": "Dialogue ≈ {speech}s ({tone}, {rate} chars/s) / shot {duration}s",
      "workbench.timingShort": "This line needs more time at a natural speech rate; extend the shot, split it, or trim the line.",
      "workbench.timingSummary": "{count} shots need more time for their dialogue; switch Shot duration to “Auto”, raise the max shot seconds, or split/trim the lines.",
      "workbench.durationChanged": "The duration setting changed; these shots were generated with the old budget. Regenerate to apply the new limit — the old warning is ignored for now.",
      "workbench.fieldMissing": "Missing storyboard fields: {fields}",
      "workbench.imageDescription": "Frame",
      "workbench.expression": "Expression",
      "workbench.scriptQuote": "Screenplay source",
      "workbench.visualFill": "Visual fill",
      "workbench.sfx": "SFX",
      "workbench.fieldSummary": "{count} shots are missing storyboard fields; check shot size, angle, composition, image description, expression, SFX, lighting, transition and AI mode.",
      "workbench.silentWarning": "Audio is “silent”: the video prompts omit dialogue and monologue, while the shot dialogue field is still kept for dubbing. To include dialogue in the prompts, switch “Audio” to “native sync” and use “Regenerate prompts” in the top-right corner.",
      "workbench.regenerate": "Regenerate prompts",
      "workbench.fixDialogue": "Use native sync and regenerate",

      "screenplay.title": "Screenplay",
      "screenplay.current": "Current version",
      "screenplay.empty": "No screenplay version yet.",
      "screenplay.storyOnly": "This project only has a story synopsis. Generate a screenplay from the Projects tab; it will be saved here automatically.",
      "screenplay.newVersion": "New version",
      "screenplay.titleField": "Title",
      "screenplay.bodyField": "Body",
      "screenplay.bodyPlaceholder": "Write the screenplay here…",
      "screenplay.save": "Save new version",
      "screenplay.saved": "New screenplay version saved",
      "screenplay.history": "Version history",
      "screenplay.load": "Load into editor",
      "screenplay.version": "Version {version}",
      "screenplay.author": "Author",
      "screenplay.locked": "A locked or approved screenplay cannot be overwritten; the server rejects this save.",
      "screenplay.revisionRequest": "This version is approved; saving creates a new draft that needs review again.",

      "cast.title": "Characters and locations",
      "cast.characters": "Characters",
      "cast.locations": "Locations",
      "cast.empty": "No data yet. Edit the JSON below, or import an analysis report to backfill it.",
      "cast.edit": "Edit JSON",
      "cast.saveCharacters": "Save characters",
      "cast.saveLocations": "Save locations",
      "cast.charactersSaved": "Characters saved",
      "cast.locationsSaved": "Locations saved",
      "cast.listRequired": "Must be a JSON array",
      "cast.count": "{count} entries",

      "sb.title": "Storyboards",
      "sb.create": "New storyboard",
      "sb.name": "Storyboard title",
      "sb.pickShots": "Select shots",
      "sb.createDo": "Create storyboard",
      "sb.created": "Storyboard created",
      "sb.empty": "No storyboard yet.",
      "sb.shots": "{count} shots",
      "sb.noShots": "No shots to pick yet. Import a screenplay or shot report from a project, or generate shots in Storyboard Lab.",

      "shots.edit": "Edit shot",
      "shots.saved": "Shot updated",
      "shots.cancel": "Cancel edit",
      "shots.prompt": "Prompt",
      "shots.negative": "Negative prompt",
      "shots.workflow": "Workflow",
      "shots.duration": "Duration (s)",
      "shots.seed": "Seed",
      "shots.references": "Reference assets",
      "screenplay.restore": "Restore this version",
      "screenplay.restored": "New version created from that one",
      "revisions.title": "Version history",
      "revisions.hint": "Every change writes a snapshot; restoring returns the project to it and keeps a new restore record.",
      "revisions.revision": "Revision",
      "revisions.event": "Event",
      "revisions.at": "Time",
      "revisions.counts": "Contents",
      "revisions.restore": "Restore",
      "revisions.confirm": "Confirm restore?",
      "revisions.restored": "Restored to that revision",
      "revisions.empty": "No revisions yet.",
      "revisions.loading": "Loading revisions…",
      "aiAssist.title": "Ask DSH to change it",
      "aiAssist.hint": "Write the requirement, copy the generated instruction, and send it to the AI in DSH; it calls the plugin tools and writes a new version.",
      "aiAssist.placeholder": "e.g. shorten scene one to three lines and make the tone colder",
      "aiAssist.requirementHint": "(write the requirement here)",
      "aiAssist.copy": "Copy instruction",
      "aiAssist.copied": "Copied",
      "aiAssist.copyFailed": "Copy failed; select the text below manually",
      "aiAssist.template": "Project {project} ({name}). Please revise the {target} with this requirement: {requirement}.\nUse the Film studio film_* tools (film_update_screenplay for the screenplay, film_update_cast / film_update_locations for cast and locations, film_update_shot for shots). Every change creates a new version that can be restored.",
      "aiAssist.target.screenplay": "screenplay",
      "aiAssist.target.cast": "cast and locations",
      "aiAssist.target.storyboard": "storyboard and shots",
      "world.title": "World and visual settings",
      "world.hint": "Use confirmed details only. Leave inapplicable fields blank or use a fictional era. Character overrides take precedence. Never infer appearance or wardrobe from ethnicity or location. Cinematography need not match the story period.",
      "world.exact_era": "Story year / era",
      "world.country": "Country / world",
      "world.region": "Region / city",
      "world.culture": "Culture and daily life",
      "world.technology": "Technology and communication",
      "world.costume": "Costume cut and materials",
      "world.architecture": "Architecture and interiors",
      "world.transport": "Transport",
      "world.props": "Props and manufacturing period",
      "world.lighting": "Lighting and sources",
      "world.tone_style": "Tone and cinematography",
      "world.forbidden_items": "Excluded items / anachronisms",
      "world.pending": "Unspecified (review if applicable)",
      "world.checked": "Current settings reviewed",
      "world.check": "Confirm current settings for saving or generation",
      "world.import": "Copy world settings from current project",
      "world.appearanceHint": "Describe confirmed hair, facial features, skin tone, wardrobe and distinctive marks. Do not infer appearance from ethnicity.",
      "world.ethnicity": "Default ethnicity / species",
      "world.ethnicityPlaceholder": "e.g. East Asian, Middle Eastern / Arab, Elf",
      "world.culturalStyle": "Default cultural / era attire",
      "world.culturalStylePlaceholder": "e.g. Modern urban business, Traditional Chinese, Cyberpunk techwear",
      "world.save": "Save world defaults",
      "world.saved": "Project world defaults saved",
      "world.inherited": "Inherited from project: {value}",
      "world.unset": "Unset",
      "cast.ethnicity": "Character ethnicity / species (optional)",
      "cast.culturalStyle": "Cultural / era attire",
      "cast.role": "Role / identity",
      "cast.description": "Appearance & bio",
      "cast.editProfile": "Edit character cards",
      "cast.editJson": "Edit raw JSON",
      "cast.addCharacter": "Add character",
      "cast.removeCharacter": "Remove",
      "cast.namePlaceholder": "Character name",
      "cast.ethnicityPlaceholder": "Blank inherits project default. Do not guess.",
      "cast.culturalStylePlaceholder": "Blank inherits project default (e.g. Modern urban business)",
      "cast.rolePlaceholder": "e.g. Lead / Rival / Investor",
      "cast.descriptionPlaceholder": "Bone structure, skin tone, hair texture, key attire notes",

      "review.title": "Review",
      "review.screenplayTitle": "02 Script doctor · review decision",
      "review.screenplayHint": "Only after the screenplay passes review does the breakdown get written to the project and feed the Storyboard lab.",
      "review.approveScript": "Approve screenplay",
      "review.rejectScript": "Send back for revision",
      "review.approvedScript": "Screenplay approved",
      "review.rejectedScript": "Screenplay sent back",
      "review.needScreenplay": "This project has no screenplay yet; write one before reviewing.",
      "review.gotoExtract": "Approved — go to breakdown",
      "review.gotoScreenplay": "Go to screenplay",
      "review.waiting": "Waiting for review",
      "review.lastDecision": "Last decision",
      "review.noDecision": "No review yet",
      "review.pending": "Pending",
      "review.qualityNeedScore": "Run the 13-dimension score first: weighted ≥ 80, all format modules present, no compliance veto, and all five AI-generability checks passed.",
      "review.qualityCompliance": "Compliance veto: resolve infringement/illegal/authorization/platform issues first; a high score cannot pass it.",
      "review.qualityFormat": "11-module format failed: fill the required modules first.",
      "review.qualityAi": "AI generability is incomplete: character reproducibility, scene generability, action executability, shot decomposability and visual continuity.",
      "review.qualityScore": "Weighted score is {score}, below 80. Revise from the issues and re-score.",
      "review.qualityPass": "Quality gate passed: weighted ≥ 80, format passed, compliance passed, AI five checks passed.",
      "review.approve": "Approve",
      "review.reject": "Reject",
      "review.modified": "Edit one thing",
      "review.issueType": "Issue type (required for return/edit)",
      "review.repairHint": "System repair suggestion",
      "review.notesPlaceholder": "Review notes (optional)",
      "review.history": "Review history",
      "review.empty": "Nothing to review.",
      "review.approved": "Approved",
      "review.rejected": "Rejected",
      "review.target": "Target",
      "review.noNotes": "No notes",

      "overview.title": "System · project to prompts",
      "overview.hint": "The production manual: what every step needs, does and delivers, plus the 14 roles' duties, abilities, I/O and hard constraints.",
      "overview.stages": "Production steps",
      "overview.roles": "Roles and story development",
      "overview.contracts": "Data contracts",
      "overview.needs": "Needs",
      "overview.abilities": "Abilities",
      "overview.delivers": "Delivers",
      "overview.constraints": "Constraints",
      "overview.model": "Suggested model",
      "overview.enter": "Open this step",
      "overview.noProject": "No project yet. Create one or write its story on the Projects tab; every later step uses it.",
      "overview.flow": "Flow",
      "overview.optional": "Recommended",
      "overview.setDefault": "Set default",
      "overview.currentDefault": "Current default",
      "overview.defaultMark": "default",
      "overview.status": "Status",
      "overview.roleDuty": "Duty",
      "overview.contractScreenplay": "Screenplay 11 modules",
      "overview.contractStoryboard": "Storyboard 15 fields",
      "constraint.title": "Production logic constraints & review",
      "constraint.hint": "Check the selected project's production artifacts: validate prior-stage context before generation, inject continuity constraints during generation, automatically review outputs, and rerun a manual audit any time. Every finding must quote source evidence. Intentional creative choices remain for you to confirm; the system never silently rewrites them.",
      "constraint.run": "Review current project",
      "constraint.model": "Semantic review model",
      "constraint.running": "Reviewing…",
      "constraint.noArtifact": "There is no screenplay, breakdown, or storyboard content to audit yet.",
      "constraint.noProject": "Select or create a project first.",
      "constraint.status.blocked": "Explicit conflict found: fix before delivery",
      "constraint.status.needs_review": "Candidate issue found: human review required",
      "constraint.status.passed_with_warnings": "Passed with suggestions",
      "constraint.status.passed": "No rule issue found",
      "constraint.status.partial": "Semantic review incomplete: retry or inspect manually",
      "constraint.counts": "Conflicts {blocker} · Review {review} · Suggestions {warning}",
      "constraint.evidence": "Source evidence",
      "constraint.suggestion": "Suggested action",
      "constraint.source": "Finding source / confidence",
      "constraint.decision": "Decision",
      "constraint.decisionSaved": "Review decision saved",
      "constraint.decisionNote": "Review note (optional)",
      "constraint.decisionNoteHint": "For example: director confirms this is intentional character styling, or note the fixed scene and recheck.",
      "constraint.markIntentional": "Mark intentional",
      "constraint.markFixed": "Mark fixed in a new version",
      "constraint.markDismissed": "Dismiss candidate",
      "constraint.preflight": "Pre-generation candidates",
      "constraint.postflight": "Automatic post-generation review",
      "constraint.manual": "Manual review result",
      "constraint.collapse": "Hide details",
      "constraint.expand": "Show details",
      "constraint.history": "Recent review history",
      "constraint.noHistory": "No saved logic review yet.",
      "constraint.modelOnly": "No semantic-model evidence is available; deterministic rule candidates do not mean a full semantic review passed.",
      "overview.contractData": "IDs / duration / gates",
      "system.title": "System and GPU",
      "system.gateway": "Film gateway",
      "system.baseUrl": "Gateway URL",
      "system.token": "Token",
      "system.tokenOk": "Configured",
      "system.tokenMissing": "Missing",
      "system.mode": "Connection",
      "system.local": "Local",
      "system.remote": "LAN / Tailscale",
      "system.tools": "Operations",
      "system.gpu": "GPU status",
      "system.gpuName": "Device",
      "system.memory": "Memory",
      "system.utilization": "Utilization",
      "system.temperature": "Temperature",
      "system.processes": "Processes",
      "system.queue": "Task queue",
      "system.queueDepth": "Queued",
      "system.activeTask": "Running",
      "system.noQueue": "Queue is empty",
      "system.maintenance": "Maintenance",
      "system.maintenanceOn": "In maintenance",
      "system.maintenanceOff": "Normal",
      "system.maintenanceReason": "Reason",
      "system.enterMaintenance": "Enter maintenance",
      "system.exitMaintenance": "Exit maintenance",
      "system.reset": "Reset recovery",
      "system.reasonPlaceholder": "Maintenance reason (optional)",
      "system.cancelTask": "Cancel",
      "system.cancelled": "Cancellation requested",
      "system.entered": "Entered maintenance mode",
      "system.exited": "Exited maintenance mode",
      "system.resetDone": "Recovery state reset",
      "system.raw": "Raw status",
      "system.unavailable": "GPU status is unavailable",
      "system.recovery": "Recovery reason",
      "system.lock": "Lock holder",

      "update.versionPending": "v? Reload pending",
      "update.versionRunning": "Running v{version}",
      "update.versionDiskSuffix": " (disk has v{diskVersion}; restart DSH completely to activate host AI fixes — Cmd+R only reloads the UI)",
      "update.versionHostPending": "The host process has not reloaded the plugin yet",
      "update.button": "🔄 Auto Update",
      "update.updating": "⏳ Updating via DSH...",
      "update.confirmTitle": "One-Click Plugin Update",
      "update.confirmPrompt": "Update this plugin now?\n\nThe updater resolves GitHub's latest stable Release, then asks DSH's official plugin manager to install its pinned commit in the current Profile. It never installs floating main/latest code. Restart DSH completely after updating.",
      "update.planDetails": "Target version: v{version} ({tag})\nPinned commit: {commit}\nCurrent Profile to update: {profiles}\nThis plan expires in 5 minutes. Any Profile change before confirmation cancels the update.",
      "update.confirmAction": "Start Update",
      "update.inProgress": "Resolving the latest stable GitHub Release and updating the current Profile through DSH's official plugin manager...",
      "update.success": "🎉 Plugin updated via DSH{ver}{commit}! Restart DSH completely to activate host-side fixes (Cmd+R only reloads the UI).",
      "update.upToDate": "✅ Already on the latest version v{version} — no update needed.",
      "update.failed": "Auto update failed: {message}",
      "update.source": "Source: {kind} {ref} · Manager update type: {update}",
      "update.kind.tag": "Version tag", "update.kind.commit": "Pinned commit", "update.kind.local": "Local path", "update.kind.registry": "Registry", "update.kind.unknown": "Unrecognized",
      "update.reason.tag": "The manager cannot update a tag directly to a commit.",
      "update.reason.local": "Local installations do not support Git updates.",
      "update.reason.unknown": "Could not verify a pinned commit at the official repository root. Check the source first.",
      "update.reason.registry": "Registry installs cannot switch directly to Git updates.",
      "update.reason.notGit": "Commit pinned, but the manager has not enabled Git updates.",
      "update.reason.readonly": "This installation is read-only. Contact the administrator first.",
      "update.reason.managerMissing": "DSH Plugin Manager is not connected. Check again after it loads. The source has not been verified.",
      "update.reason.noInventory": "The manager does not expose the bundle inventory. The source cannot be verified.",
      "update.reason.unavailable": "Installation identified, but the manager does not expose the update operation.",
      "update.manual": "Installed v{current}; v{version} available. Check the source and permissions in DSH Plugin Manager before manually installing this spec.",
      "update.copy": "Copy install spec", "update.copied": "Install spec copied", "update.copyFailed": "Clipboard unavailable. Copy from the address field manually.",
      "update.reloadNow": "Reload Now",
    }

// Local, uncompressed ZIP32 for text artifacts. No external scripts, host paths or uploads.
function draftZip(job){
  if(!job?.runId||!Array.isArray(job.artifacts)||job.artifacts.length>512)throw Error('Invalid draft')
  const encoder=new TextEncoder(),parts=[],directory=[]
  const crcTable=Uint32Array.from({length:256},(_,x)=>{for(let k=0;k<8;k++)x=x&1?0xedb88320^(x>>>1):x>>>1;return x>>>0})
  let offset=0
  function file(name,value){
    const path=encoder.encode(name),bytes=encoder.encode(typeof value==='string'?value:JSON.stringify(value,null,2))
    if(bytes.length+offset>128*1024*1024)throw Error('Draft too large')
    let crc=0xffffffff
    for(const b of bytes)crc=crcTable[(crc^b)&255]^(crc>>>8)
    const header=central=>{
      const size=central?46:30,buf=new Uint8Array(size+path.length),view=new DataView(buf.buffer)
      const u16=(i,v)=>view.setUint16(i,v,true),u32=(i,v)=>view.setUint32(i,v,true)
      u32(0,central?0x02014b50:0x04034b50)
      if(central){u16(4,20);u32(42,offset)}
      const p=central?6:4
      u16(p,20);u16(p+2,0x800);u16(p+8,33);u32(p+10,~crc);u32(p+14,bytes.length);u32(p+18,bytes.length);u16(p+22,path.length)
      buf.set(path,size);return buf
    }
    const h=header(false);directory.push(header(true));parts.push(h,bytes);offset+=h.length+bytes.length
  }
  const {runId,status,engine,selection,progress,issues,usage,limits,updatedAt,sourceSha256,checkpointSummary}=job
  const audit=job.approvalMode==='unattended'?{approvalMode:job.approvalMode,unattended:job.summary?.unattended}:{}
  file('运行记录.json',{runId,status,engine,selection,progress,issues,usage,limits,updatedAt,sourceSha256,checkpointSummary,...audit,approved:false})
  if(job.markdown)file('制作草稿.md',job.markdown)
  for(const [i,a] of job.artifacts.entries()){
    if(a?.data==null)continue
    const id=String(a.id||'data').replace(/[^A-Za-z0-9_-]/g,'_').slice(0,56)
    if(id==='reading-md' && typeof a.data==='string')file('全量包阅读版.DRAFT.md',a.data)
    else if(id==='screenplay-md'&&typeof a.data==='string')file('编剧草稿.md',a.data)
    else if(id==='craft-md' && typeof a.data==='string')file('创作审核记录.md',a.data)
    else if(id==='storyboard-md' && typeof a.data==='string')file('分镜草稿.md',a.data)
    else if(id==='keyframes-md' && typeof a.data==='string')file('逐镜图像提示词草稿.md',a.data)
    else if(id==='pre-audit' && typeof a.data==='string')file('验收前底稿.md',a.data)
    else if(id==='independent-review' && typeof a.data==='object')file('独立文字复核记录.json',a.data)
    else file(`artifacts/${String(i+1).padStart(3,'0')}-${id}.${typeof a.data==='string'?'txt':'json'}`,a.data)
  }
  const footer=new Uint8Array(22),v=new DataView(footer.buffer)
  v.setUint32(0,0x06054b50,true);v.setUint16(8,directory.length,true);v.setUint16(10,directory.length,true)
  v.setUint32(12,directory.reduce((n,h)=>n+h.length,0),true);v.setUint32(16,offset,true)
  return new Blob([...parts,...directory,footer],{type:'application/zip'})
}
function downloadDraftZip(job){
  let url
  try{
    const anchor=document.createElement('a')
    url=URL.createObjectURL(draftZip(job));anchor.href=url
    anchor.download=String(job.runId).replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,80)+'.DRAFT.zip'
    anchor.click();return true
  }catch{return false}
  finally{if(url)setTimeout(()=>URL.revokeObjectURL(url),30000)}
}

function createClientTransport({ fetchImpl = globalThis.fetch, storage = globalThis.localStorage, namespace = "filmStudio", storageKey = "", desktop = false } = {}) {
    const fetch = fetchImpl
    const localStorage = storage
    const NS = namespace
    const STORAGE_KEY = storageKey
    const UPDATE_ENDPOINT = "/api/dsh-ai-film-studio/update"
    // ------------------------------------------------------------- transport ---
    async function readEnvelope(response) {
      const text = await response.text()
      let parsed = null
      try {
        parsed = text ? JSON.parse(text) : null
      } catch {
        parsed = null
      }
      return parsed
    }

    /** One gateway operation through the Host bridge. Throws on a refused call. */
    async function apiCall(tool, args = {}, body = undefined) {
      const response = await fetch("/film-studio/api/call", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tool, args, body }),
      })
      const envelope = await readEnvelope(response)
      if (!response.ok) {
        const error = new Error(envelope?.error?.message || `Film Studio bridge answered ${response.status}`)
        error.code = envelope?.error?.code || "BRIDGE_ERROR"
        throw error
      }
      if (!envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || "Film Studio operation failed")
        error.code = envelope?.error?.code || "GATEWAY_ERROR"
        throw error
      }
      return envelope.result
    }

    async function apiState() {
      const response = await fetch("/film-studio/api/state", { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) return null
      return envelope.result
    }

    async function apiCreateUpdatePlan(installedVersion = "") {
      let response = await fetch(UPDATE_ENDPOINT, { headers: { accept: "application/json" } })
      let envelope = await readEnvelope(response)
      if (response.status === 404) {
        response = await fetch("/film-studio/api/update-plan", { headers: { accept: "application/json" } })
        envelope = await readEnvelope(response)
      }
      if (!response.ok || !envelope || envelope.ok !== true) {
        const message = envelope?.error?.message || (response.status === 404
          ? "This DSH Host does not expose an authenticated plugin update route. Install the fixed release through DSH Plugin Manager."
          : `Film Studio update plan answered ${response.status}`)
        const error = new Error(message)
        error.code = envelope?.error?.code || "UPDATE_PLAN_FAILED"
        throw error
      }
      const plan = envelope.result
      // Old hosts may return a usable-looking plan for the already installed release.
      const normalize = v => String(v || '').trim().replace(/^v/i, '').replace(/^(\d+\.\d+)$/, '$1.0')
      const current = normalize(installedVersion || plan.currentVersion)
      const target = normalize(plan.version)
      if (plan.upToDate || (target && (target === current || target === normalize(plan.currentVersion)))) {
        return { upToDate:true, currentVersion:plan.upToDate ? plan.currentVersion || current : target, installation:plan.installation }
      }
      return plan
    }

    async function apiUpdatePlugin(planId) {
      const init = {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirm: true, planId }),
      }
      let response = await fetch(UPDATE_ENDPOINT, init)
      let envelope = await readEnvelope(response)
      if (response.status === 404) {
        response = await fetch("/film-studio/api/update-plugin", init)
        envelope = await readEnvelope(response)
      }
      if (!response.ok) {
        const message = envelope?.error?.message || (response.status === 404
          ? "This DSH Host does not expose an authenticated plugin update route. Install the fixed release through DSH Plugin Manager."
          : `Film Studio update answered ${response.status}`)
        const error = new Error(message)
        error.code = envelope?.error?.code || "BRIDGE_ERROR"
        throw error
      }
      if (!envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || "Plugin update failed")
        error.code = envelope?.error?.code || "UPDATE_FAILED"
        throw error
      }
      return envelope.result
    }

    async function apiAiModels() {
      const response = await fetch("/film-studio/ai/models", { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) throw new Error(envelope?.error?.message || "model catalog failed")
      return envelope.result
    }

    async function apiMigration(payload = {}) {
      const projectId = String(payload.project_id || payload.projectId || "")
      if (!projectId) throw new Error("缺少项目 ID，无法迁移旧项目")
      const endpoint = "/film-studio/storyboard/project/migration?project_id=" + encodeURIComponent(projectId)
      const previewOnly = payload.action === "preview"
      const response = previewOnly
        ? await fetch(endpoint, { headers: { accept: "application/json" } })
        : await fetch("/film-studio/storyboard/project/migration", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            project_id: projectId,
            confirm: true,
            revision: payload.revision,
            review: payload.review,
          }),
        })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || `Project migration failed (${response.status})`)
        error.code = envelope?.error?.code || "MIGRATION_FAILED"
        throw error
      }
      return envelope.result
    }

    async function startAiJob(kind, payload) {
      const response = await fetch("/film-studio/ai/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...payload, kind }),
      })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || `AI job failed (${response.status})`)
        error.code = envelope?.error?.code
        throw error
      }
      return envelope.result
    }

    async function getAiJob(id) {
      const response = await fetch(`/film-studio/ai/jobs/${encodeURIComponent(id)}`, { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || `AI job status failed (${response.status})`)
        error.code = envelope?.error?.code
        throw error
      }
      return envelope.result
    }

    function loadAiJobRecord() {
      try {
        const raw = localStorage.getItem(AI_JOB_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        return parsed && typeof parsed.id === "string" ? parsed : null
      } catch {
        return null
      }
    }

    function saveAiJobRecord(record) {
      try { localStorage.setItem(AI_JOB_KEY, JSON.stringify(record)) } catch { /* private mode */ }
    }

    function clearAiJobRecord() {
      try { localStorage.removeItem(AI_JOB_KEY) } catch { /* private mode */ }
    }

    function loadWriterJobRecord() {
      try {
        const raw = localStorage.getItem(WRITER_JOB_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        return parsed && typeof parsed.id === "string" ? parsed : null
      } catch {
        return null
      }
    }

    function saveWriterJobRecord(record) {
      try { localStorage.setItem(WRITER_JOB_KEY, JSON.stringify(record)) } catch { /* private mode */ }
    }

    function clearWriterJobRecord() {
      try { localStorage.removeItem(WRITER_JOB_KEY) } catch { /* private mode */ }
    }

    function loadDecomposeJobRecord() {
      try {
        const raw = localStorage.getItem(DECOMPOSE_JOB_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        return parsed && typeof parsed.id === "string" ? parsed : null
      } catch {
        return null
      }
    }

    function saveDecomposeJobRecord(record) {
      try { localStorage.setItem(DECOMPOSE_JOB_KEY, JSON.stringify(record)) } catch { /* private mode */ }
    }

    function clearDecomposeJobRecord() {
      try { localStorage.removeItem(DECOMPOSE_JOB_KEY) } catch { /* private mode */ }
    }

    async function apiStoryboardBootstrap() {
      const response = await fetch("/film-studio/storyboard/bootstrap", { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        throw new Error(envelope?.error?.message || "storyboard bootstrap failed")
      }
      // The Host's bootstrap endpoint predates the `{ok,result}` envelope and
      // answers `{ok, rules, data, selection}` directly; accept both shapes.
      return envelope.result ?? envelope
    }

    async function apiCrewState(projectId) {
      const query = projectId ? `?project_id=${encodeURIComponent(projectId)}` : ""
      const response = await fetch(`/film-studio/crew/state${query}`, { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        throw new Error(envelope?.error?.message || "crew state failed")
      }
      return envelope.result
    }

    async function apiCrewRun(payload, action = "run", signal) {
      if (!["run","decide","cases","result","confirm","preview"].includes(action)) throw new Error("未知剧组操作")
      const response = await fetch("/film-studio/crew/"+action, {
        signal,
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || `crew run failed (${response.status})`)
        error.code = envelope?.error?.code
        throw error
      }
      return envelope.result
    }

    /** Stream one generation as NDJSON events, calling `onEvent` per line. */
    async function streamStoryboard(payload, onEvent) {
      const response = await fetch("/film-studio/storyboard/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      })
      if (!response.ok) {
        let message = `storyboard generation failed (${response.status})`
        try {
          const envelope = JSON.parse(await response.text())
          message = envelope?.error?.message || message
        } catch { /* keep the status message */ }
        throw new Error(message)
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      let terminal = false
      const emit = (line) => {
        const text = line.trim()
        if (!text) return
        const event = JSON.parse(text)
        if (event.type === "done" || event.type === "error") terminal = true
        onEvent(event)
      }
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split("\n")
        buffer = lines.pop() ?? ""
        for (const line of lines) emit(line)
      }
      buffer += decoder.decode()
      emit(buffer)
      if (!terminal) throw new Error("分镜生成连接中断，未收到完成结果。请检查已保存的分镜。")
    }

    async function postStoryboard(path, payload) {
      const response = await fetch(`/film-studio/storyboard${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || `storyboard request failed (${response.status})`)
        error.code = envelope?.error?.code
        throw error
      }
      return envelope.result ?? envelope
    }

    function parseStageInput(value) {
      const text = String(value || "").trim()
      if (!text) throw new Error("请粘贴或导入上一环节的产物。")
      const fenced = text.match(/^```json\s*([\s\S]*?)\s*```$/i)
      if (!fenced && !/^(?:\{|\[\s*(?:\{|\]|\"))/.test(text)) return text
      try {
        const parsed = JSON.parse(fenced ? fenced[1] : text)
        if (parsed && typeof parsed === "object") return parsed
      } catch { /* malformed structured input must never be sent as prose */ }
      throw new Error("无法解析 JSON，请检查格式并提供对象或数组。")
    }

    function promptProfile(rules, vendor, mode) {
      const catalog = rules?.vendors || []
      const profile = catalog.find(item => item.id === (vendor || "seedance25@vercel-gateway")) || catalog[0]
      const modes = (rules?.modalities || []).filter(item => !profile?.modes?.length || profile.modes.includes(item.id))
      const modality = modes.find(item => item.id === mode)?.id || modes.find(item=>item.id==='ref_video')?.id || modes.find(item=>item.id==='multi_ref')?.id || 'ref_video'
      if(!modes.some(item=>item.id===modality)) modes.unshift({id:'ref_video',zh:'不支持参考生视频，请手动选择模式'})
      const duration = profile?.duration || {}
      const allowed = duration.enum?.filter(n => Number.isInteger(n) && n > 0)
      const max = allowed?.length ? Math.max(...allowed) : Number(duration.max || profile?.max_duration_sec) || undefined
      const seconds = allowed?.length ? allowed.join(" / ") : max ? `${duration.min || 1}–${max}` : ""
      return { profile, modes, modality, max, seconds }
    }

    // Reject the whole batch before writing anything if a shot cannot be
    // identified, has been split/merged, or lacks a usable target prompt.
    function storyboardPatches(targets, shots, meta = {}) {
      const idOf = shot => String(shot?.shot_id ?? shot?.id ?? "").trim()
      const byId = new Map(targets.map(target => [idOf(target), target]))
      if (!shots.length || targets.length !== shots.length || byId.size !== targets.length || byId.has("")) {
        throw new Error("镜头数量或编号不一致。拆分、合并后请另存版本，不可覆盖原分镜。")
      }
      return shots.map(shot => {
        const id = idOf(shot)
        const target = byId.get(id)
        const sources = shot.source_shot_ids || []
        if (!target || (sources.length && (sources.length !== 1 || String(sources[0]) !== id))) {
          throw new Error(`镜头 ${id || "（无编号）"} 重复、来源不符或不存在，请另存版本。`)
        }
        byId.delete(id)
        const vendor = shot.selected_vendor_profile || meta.vendors?.[0]
        const mode = shot.selected_modality || meta.modalities?.[0] || shot.ai_mode
        const text = shot.prompts?.[mode]?.[vendor]
        const seconds = Number(shot.duration_sec)
        if (shot.generation_status === "blocked" || shot.ir_status === "blocked" || !vendor || !mode || typeof text !== "string" || !text.trim() || !Number.isInteger(seconds) || seconds < 1) {
          throw new Error(`镜头 ${id} 缺少可用的 ${vendor || "目标厂商"} / ${mode || "目标模态"} 提示词或有效时长，未回填。`)
        }
        const { parameters, versions, ...storyboard } = shot
        return {
          shot_id: target.shot_id ?? target.id, prompt: text,
          negative_prompt: shot.negatives_by_vendor?.[vendor] ?? shot.negative_prompt ?? "",
          duration_seconds: seconds,
          parameters: { ...target.parameters, storyboard: { ...storyboard, shot_id: id,
            selected_vendor_profile: vendor, ai_mode: mode, selected_delivery_kind: "prompt_text" } },
        }
      })
    }

    async function auditProductionArtifact(payload) {
      const started = await startAiJob("audit", payload)
      const startedAt = Date.now()
      while (Date.now() - startedAt < 120000) {
        const state = await getAiJob(started.job_id)
        if (state.status === "done") return state.result
        if (state.status === "error") throw new Error(state.error?.message || "Production audit failed")
        await new Promise((resolve) => setTimeout(resolve, 800))
      }
      throw new Error("Production audit is still running; reopen System and retry the review.")
    }

    async function decideProductionAudit(payload) {
      const response = await fetch(`/film-studio/ai/audits/${encodeURIComponent(payload.audit_id)}/decision`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ project_id: payload.project_id, finding_id: payload.finding_id, state: payload.state, note: payload.note || "" }),
      })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) throw new Error(envelope?.error?.message || `audit decision failed (${response.status})`)
      return envelope.result
    }

    async function loadProductionAudits(projectId) {
      const query = projectId ? `?project_id=${encodeURIComponent(projectId)}` : ""
      const response = await fetch(`/film-studio/ai/audits${query}`, { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) throw new Error(envelope?.error?.message || `audit history failed (${response.status})`)
      return envelope.result?.audits || []
    }

    async function getStoryboard(path) {
      const response = await fetch(`/film-studio/storyboard${path}`, { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        throw new Error(envelope?.error?.message || `storyboard request failed (${response.status})`)
      }
      return envelope.result ?? envelope
    }

    function downloadText(filename, text, mime = "application/json") {
      try {
        if (typeof document === "undefined" || typeof document.createElement !== "function") return false
        const url = URL.createObjectURL(new Blob([text], { type: mime }))
        const anchor = document.createElement("a")
        anchor.href = url
        anchor.download = filename
        anchor.click()
        URL.revokeObjectURL(url)
        return true
      } catch {
        return false
      }
    }

    const MODEL_STORAGE_KEY = "dsh-film-studio:models"
    const AI_JOB_KEY = "dsh-film-studio:last-ai-job"
    const WRITER_JOB_KEY = "dsh-film-studio:last-writer-job"
    const DECOMPOSE_JOB_KEY = "dsh-film-studio:last-decompose-job"
    const DEFAULT_GENRE_KEY = "dsh-film-studio:default-genre"
    const DEFAULT_STYLE_KEY = "dsh-film-studio:default-style"
    const WORKBENCH_META_KEY = "dsh-film-studio:workbench-meta"

    function loadWorkbenchMeta() {
      try {
        const parsed = JSON.parse(localStorage.getItem(WORKBENCH_META_KEY) || "null")
        return parsed && typeof parsed === "object" ? parsed : {}
      } catch { return {} }
    }

    function saveWorkbenchMeta(patch) {
      try {
        const current = loadWorkbenchMeta()
        localStorage.setItem(WORKBENCH_META_KEY, JSON.stringify({ ...current, ...patch }))
      } catch { /* private mode */ }
    }

    function loadDefaultSelection(key) {
      try { return localStorage.getItem(key) || "" } catch { return "" }
    }

    function saveDefaultSelection(key, value) {
      try { localStorage.setItem(key, value) } catch { /* private mode */ }
    }

    /** Preferred id if it exists in the live rule list, else the first item. */
    function preferredRuleId(items, key) {
      const preferred = loadDefaultSelection(key)
      if (preferred && (items || []).some((item) => item.id === preferred)) return preferred
      return (items || [])[0]?.id || ""
    }

    function loadModelSettings() {
      const empty = { score: [], optimize: null, writer: null, narrative: null, assets: null, shots: null, redraw: null, learn: null, decompose: null, constraint: null, crew: {} }
      try {
        const raw = localStorage.getItem(MODEL_STORAGE_KEY)
        if (!raw) return empty
        const parsed = JSON.parse(raw)
        if (!parsed || typeof parsed !== "object") return empty
        const valid = (item) => item && typeof item.provider === "string" && typeof item.model === "string"
        return {
          score: Array.isArray(parsed.score) ? parsed.score.filter(valid) : [],
          optimize: valid(parsed.optimize) ? parsed.optimize : null,
          writer: valid(parsed.writer) ? parsed.writer : null,
          narrative: valid(parsed.narrative) ? parsed.narrative : null,
          crew: parsed.crew && typeof parsed.crew === "object" && !Array.isArray(parsed.crew) ? parsed.crew : {},
          assets: valid(parsed.assets) ? parsed.assets : null,
          shots: valid(parsed.shots) ? parsed.shots : null,
          redraw: valid(parsed.redraw) ? parsed.redraw : null,
          learn: valid(parsed.learn) ? parsed.learn : null,
          decompose: valid(parsed.decompose) ? parsed.decompose : null,
          constraint: valid(parsed.constraint) ? parsed.constraint : null,
        }
      } catch {
        return empty
      }
    }

    function saveModelSettings(settings) {
      try { localStorage.setItem(MODEL_STORAGE_KEY, JSON.stringify(settings)) } catch { /* private mode */ }
    }

    function selectionKey(selection) {
      return selection && selection.provider && selection.model ? `${selection.provider}/${selection.model}` : ""
    }

    function allModelOptions(catalog) {
      const providers = catalog && Array.isArray(catalog.providers) ? catalog.providers : []
      const options = []
      for (const provider of providers) {
        for (const model of provider.models || []) {
          options.push({
            key: `${provider.id}/${model.id}`,
            label: `${provider.name || provider.id} · ${model.name || model.id}`,
            selection: { provider: provider.id, model: model.id },
          })
        }
      }
      return options
    }

    /**
     * Stream one local file into the project's ingest directory. The Host
     * forwards the body to the gateway, so the browser never needs the token.
     */
    async function uploadFile(projectId, kind, file) {
      const query = new URLSearchParams({ project_id: projectId, kind, filename: file.name })
      const response = await fetch(`/film-studio/upload?${query.toString()}`, {
        method: "POST",
        headers: { "content-type": file.type || "application/octet-stream" },
        body: file,
      })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || `upload failed (${response.status})`)
        error.code = envelope?.error?.code || "UPLOAD_FAILED"
        throw error
      }
      return envelope.result
    }

    // ------------------------------------------------------------- utilities ---
    return {
      readEnvelope,
      apiCall,
      apiState,
      apiCreateUpdatePlan,
      apiUpdatePlugin,
      apiAiModels,
      apiMigration,
      startAiJob,
      getAiJob,
      loadAiJobRecord,
      saveAiJobRecord,
      clearAiJobRecord,
      loadWriterJobRecord,
      saveWriterJobRecord,
      clearWriterJobRecord,
      loadDecomposeJobRecord,
      saveDecomposeJobRecord,
      clearDecomposeJobRecord,
      apiStoryboardBootstrap,
      apiCrewState,
      apiCrewRun,
      streamStoryboard,
      postStoryboard,
      parseStageInput,
      promptProfile,
      storyboardPatches,
      auditProductionArtifact,
      decideProductionAudit,
      loadProductionAudits,
      getStoryboard,
      downloadText,
      loadWorkbenchMeta,
      saveWorkbenchMeta,
      loadDefaultSelection,
      saveDefaultSelection,
      preferredRuleId,
      loadModelSettings,
      saveModelSettings,
      selectionKey,
      allModelOptions,
      uploadFile,
      DEFAULT_GENRE_KEY,
      DEFAULT_STYLE_KEY,
    }
}

    const {
      readEnvelope,
      apiCall,
      apiState,
      apiCreateUpdatePlan,
      apiUpdatePlugin,
      apiAiModels,
      apiMigration,
      startAiJob,
      getAiJob,
      loadAiJobRecord,
      saveAiJobRecord,
      clearAiJobRecord,
      loadWriterJobRecord,
      saveWriterJobRecord,
      clearWriterJobRecord,
      loadDecomposeJobRecord,
      saveDecomposeJobRecord,
      clearDecomposeJobRecord,
      apiStoryboardBootstrap,
      apiCrewState,
      apiCrewRun,
      streamStoryboard,
      postStoryboard,
      parseStageInput,
      promptProfile,
      storyboardPatches,
      auditProductionArtifact,
      decideProductionAudit,
      loadProductionAudits,
      getStoryboard,
      downloadText,
      loadWorkbenchMeta,
      saveWorkbenchMeta,
      loadDefaultSelection,
      saveDefaultSelection,
      preferredRuleId,
      loadModelSettings,
      saveModelSettings,
      selectionKey,
      allModelOptions,
      uploadFile,
      DEFAULT_GENRE_KEY,
      DEFAULT_STYLE_KEY,
    } = createClientTransport({
      fetchImpl: typeof fetch === "function" ? fetch : undefined,
      storage: typeof localStorage === "undefined" ? undefined : localStorage,
      namespace: NS,
      storageKey: STORAGE_KEY,
      desktop: DESKTOP,
    })

    function cx(...names) {
      return names.filter(Boolean).join(" ")
    }

    /** Last path segment of a POSIX or Windows path. */
    function baseName(path) {
      const parts = String(path || "").split(/[\\/]/)
      return parts[parts.length - 1] || String(path || "")
    }

    function formatTime(value) {
      if (!value) return "—"
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      return date.toLocaleString()
    }

    function formatBytes(value) {
      const bytes = Number(value)
      if (!Number.isFinite(bytes) || bytes <= 0) return "—"
      const units = ["B", "KB", "MB", "GB", "TB"]
      let index = 0
      let size = bytes
      while (size >= 1024 && index < units.length - 1) {
        size /= 1024
        index += 1
      }
      return `${size.toFixed(index === 0 ? 0 : 1)} ${units[index]}`
    }

    function clip(text, length) {
      const value = String(text || "")
      return value.length > length ? `${value.slice(0, length - 1)}…` : value
    }

    function isMediaImage(name) {
      return /\.(png|jpe?g|webp|gif|avif)$/i.test(String(name || ""))
    }

    function isMediaVideo(name) {
      return /\.(mp4|webm|mov|m4v)$/i.test(String(name || ""))
    }

    function viewUrl(file) {
      const query = new URLSearchParams({
        filename: file.filename || file.name || "",
        subfolder: file.subfolder || "",
        type: file.type || "output",
      })
      return `/film-studio/view?${query.toString()}`
    }

    function toneForStatus(value) {
      const status = String(value || "").toLowerCase()
      if (["completed", "approved", "idle", "done", "exported"].includes(status)) return "ok"
      if (["failed", "error", "rejected", "recovery_required", "cancelled"].includes(status)) return "error"
      if (["queued", "pending", "running", "generating", "pending_review", "needs_review"].includes(status)) return "warn"
      return "neutral"
    }

    /** The newest screenplay version of a project, or null. */
    function latestScreenplay(project) {
      const list = project && Array.isArray(project.screenplays) ? project.screenplays : []
      return list.length > 0 ? list[list.length - 1] : null
    }

    /** Pull the 故事梗概 section out of a structured screenplay body. */
    function extractSynopsisFromScreenplay(body) {
      const text = String(body || "")
      const match = text.match(/(?:^|\n)\s*#*\s*(?:[一二三四五六七八九十]+、)?\s*(?:故事梗概|内容梗概|剧情梗概)\s*[:：]?\s*\n+([\s\S]*?)(?=\n\s*#+\s*(?:[一二三四五六七八九十]+、)?\s*(?:人物设定|故事大纲|场次正文)|\n\s*(?:[一二三四五六七八九十]+、)?\s*(?:人物设定|故事大纲|场次正文)|$)/)
      return match ? match[1].replace(/\n{3,}/g, "\n\n").trim() : ""
    }

    function bioText(rows,t) {
      const keys=["background","portrait","inner","relationships","choice","behavior","evidence"]
      return (Array.isArray(rows)?rows:[]).map(row=>[row.name+" · "+row.tier,...keys.filter(k=>row[k]).map(k=>t(`bio.${k}`)+"  "+row[k])].join("\n")).join("\n\n")
    }
    /** Project story: saved brief first, then the latest screenplay's synopsis. */
    function projectStory(project) {
      if (!project) return ""
      if (project.brief && String(project.brief).trim()) return String(project.brief).trim()
      const latest = latestScreenplay(project)
      return latest ? extractSynopsisFromScreenplay(latest.body) : ""
    }

    /** Whether the latest screenplay has passed review (or review was explicitly skipped). */
    function isScreenplayApproved(project, screenplay) {
      const latest = screenplay || latestScreenplay(project)
      if (latest && ["approved", "locked"].includes(latest.status)) return true
      const skipped = project && Array.isArray(project.skipped_stages) ? project.skipped_stages : []
      return skipped.some((entry) => ["screenplay_review", "review"].includes(String(entry && entry.stage)))
    }

    /** The newest report that carries a screenplay breakdown. */
    function latestBreakdownReport(project) {
      const reports = project && Array.isArray(project.analysis_reports) ? project.analysis_reports : []
      for (let index = reports.length - 1; index >= 0; index -= 1) {
        const report = reports[index]
        if (!report || typeof report !== "object") continue
        const hasShots = Array.isArray(report.shots) && report.shots.length > 0
        const hasDialogues = Array.isArray(report.dialogues) && report.dialogues.length > 0
        if (report.decomposition || hasShots || hasDialogues) return report
      }
      return null
    }

    /** Project shots that came from a screenplay/video breakdown, in order. */
    function decompositionShots(project) {
      const shots = project && Array.isArray(project.shots) ? project.shots : []
      const marked = shots.filter((shot) => shot && shot.source === "decomposition")
      const report = latestBreakdownReport(project)
      const reportShots = report && Array.isArray(report.shots) ? report.shots : []
      if (marked.length > 0) {
        // The project shot row can be a lean copy of the director's breakdown.
        // Pull the 04 fields (purpose/blocking/size/editing/audio) back from the
        // report so the plan keeps the director's intent.
        const byId = new Map(reportShots.map((shot) => [String(shot.shot_id ?? shot.id ?? shot.name), shot]))
        const keep = ["narrative_purpose", "blocking_summary", "shot_size_intent", "editing_transition", "audio_mood", "tone", "speech_rate"]
        return marked.map((shot) => {
          const extra = byId.get(String(shot.shot_id ?? shot.id ?? shot.name))
          if (!extra) return shot
          const merged = { ...extra, ...shot }
          for (const key of keep) {
            if (!merged[key] && extra[key] !== undefined) merged[key] = extra[key]
          }
          return merged
        })
      }
      return reportShots
    }

    /** `mm:ss` / `hh:mm:ss` to seconds, or null. */
    function secondsFromRange(value) {
      const times = String(value || "").split(/[-–—~至]/).map(stamp => {
        const parts = stamp.trim().split(":")
        if (parts.some(part => !/^\d+(?:\.\d+)?$/.test(part))) return NaN
        return parts.reduce((total, part) => total * 60 + Number(part), 0)
      })
      return times.length === 2 ? times[1] - times[0] : times[0]
    }

    function parseDurationInteger(value) {
      if (typeof value === "number") return Number.isFinite(value) ? Math.round(value) : NaN
      if (typeof value === "string") {
        const cleaned = value.trim().replace(/(秒|sec|seconds|s)$/i, "").trim()
        if (!cleaned) return NaN
        const num = Number(cleaned)
        return Number.isFinite(num) ? Math.round(num) : NaN
      }
      return NaN
    }

    /** Project/report shot -> the plan shape the Storyboard lab engine consumes. */
    function planShotFrom(shot, index) {
      const attributes = (shot && shot.attributes) || {}
      const timeRange = String((shot && (shot.time_range || shot.timeRange)) || attributes["时间"] || "")
      const explicitDuration = parseDurationInteger(shot && (shot.duration_sec ?? shot.duration_seconds))
      const duration = Number.isFinite(explicitDuration) && explicitDuration > 0
        ? explicitDuration
        : Math.round(secondsFromRange(timeRange))
      const id = String(shot?.shot_id ?? shot?.id ?? `plan_${index + 1}`)
      const { parameters, versions, prompts, compiled_prompts, compilation_reports, prompt_rewrite, ...fields } = shot
      return {
        ...fields,
        id: shot.id ?? id,
        shot_id: id,
        name: String((shot && shot.name) || `镜头 ${index + 1}`),
        time_range: timeRange,
        duration_sec: duration > 0 ? duration : undefined,
        camera: String(shot.camera || shot.camera_movement || attributes["运镜"] || ""),
        action: String((shot && (shot.action || shot.description)) || attributes["动作"] || ""),
        dialogue: shot.dialogue?.line ?? shot.dialogue?.text ?? shot.dialogue ?? attributes["对白"] ?? "",
        dialogue_speaker: shot.dialogue_speaker || shot.dialogue?.speaker || shot.speaker || undefined,
        dialogue_mode: shot.dialogue_mode || shot.dialogue?.mode || undefined,
        scene: String((shot && shot.scene) || ""),
        scene_id: String((shot && (shot.scene_id || shot.scene)) || attributes["场景ID"] || ""),
        shot_size: String((shot && (shot.shot_size || shot.shot_size_intent)) || attributes["景别"] || ""),
        angle: String((shot && (shot.angle || shot.camera_angle)) || attributes["角度"] || ""),
        composition: String((shot && shot.composition) || attributes["构图"] || ""),
        image_description: String((shot && shot.image_description) || attributes["画面描述"] || ""),
        expression: String((shot && shot.expression) || attributes["表情"] || ""),
        emotion: String((shot && shot.emotion) || attributes["情绪"] || ""),
        language_reason: String((shot && shot.language_reason) || attributes["镜头理由"] || ""),
        source_text: String((shot && (shot.script_anchor || shot.source_text)) || attributes["剧本原文"] || ""),
        script_anchor: String((shot && (shot.script_anchor || shot.source_text)) || attributes["剧本原文"] || ""),
        beat_type: String((shot && shot.beat_type) || "剧本节拍"),
        sfx: String((shot && shot.sfx) || attributes["音效"] || ""),
        lighting: String((shot && shot.lighting) || attributes["光影"] || ""),
        transition: (shot && (shot.transition || shot.editing_transition)) || attributes["转场"] || "",
        ai_mode: String((shot && (shot.ai_mode || shot.pipeline_mode)) || attributes["AI方式"] || ""),
        connect_prev: shot.connect_prev === true || shot.connect_prev === "true" || shot.connect_prev === 1,
        narrative_purpose: String((shot && shot.narrative_purpose) || attributes["叙事目的"] || ""),
        blocking_summary: String((shot && shot.blocking_summary) || ""),
        shot_size_intent: String((shot && shot.shot_size_intent) || ""),
        prop_counts: shot?.prop_counts, prop_states: shot?.prop_states, quantity_errors: shot?.quantity_errors,
        editing_transition: (shot && shot.editing_transition) || null,
        audio_mood: (shot && shot.audio_mood) || null,
        tone: String((shot && shot.tone) || ""),
        speech_rate: String((shot && shot.speech_rate) || ""),
      }
    }

    /** Everything the Storyboard lab needs from a film project, in one object. */
    function workbenchSeedFromProject(project) {
      const screenplay = latestScreenplay(project)
      const report = latestBreakdownReport(project)
      const dedupe = (items) => {
        const seen = new Set()
        return (items || []).filter((item) => {
          const name = String((item && item.name) || "").trim()
          if (!name || seen.has(name)) return false
          seen.add(name)
          return true
        })
      }
      const descriptionOf = (item) => String((item && (item.description || item.prompt || item.role)) || "").trim()
      const worldDefaults = projectWorld(project)
      const mapCharacter = (item) => ({
        id:item.character_id || item.char_id || item.id,
        name: item.name,
        description: descriptionOf(item),
        ethnicity: String(item?.ethnicity || "").trim(),
        cultural_style: String(item?.cultural_style || "").trim(),
      })
      const characters = dedupe([
        ...((project && project.characters) || []).map(mapCharacter),
        ...((report && report.characters) || []).map(mapCharacter),
      ])
      const scenes = dedupe([
        ...((project && project.locations) || []).map((item) => ({ id:item.scene_id || item.id, name: item.name, description: descriptionOf(item) })),
        ...((report && report.scenes) || []).map((item) => ({ id:item.scene_id || item.id, name: item.name, description: descriptionOf(item) })),
      ])
      const props = dedupe([
        ...((report && (report.items || report.props)) || []).map((item) => ({ id:item.prop_id || item.asset_id || item.id, name: item.name, quantity:item.quantity, name_en:item.name_en, description: descriptionOf(item) })),
      ])
      const shots = decompositionShots(project).map(planShotFrom)
      return {
        title: String((screenplay && screenplay.title) || (project && project.name) || ""),
        script: String((screenplay && screenplay.body) || (report && report.screenplay && report.screenplay.body) || ""),
        knownAssets: { characters, scenes, props },
        planShots: shots,
        world_defaults: worldDefaults,
        report,
      }
    }

    /** Pipeline state derived from project data and the Storyboard lab summaries. */
    function pipelineState(project, storyboardProjects) {
      const latest = latestScreenplay(project)
      const approved = isScreenplayApproved(project, latest)
      const report = latestBreakdownReport(project)
      const extracted = Boolean(report) && (
        Boolean(report.decomposition)
        || (Array.isArray(report.shots) && report.shots.length > 0)
        || (Array.isArray(report.dialogues) && report.dialogues.length > 0)
      )
      const linked = (storyboardProjects || []).find((item) => item.filmProjectId && item.filmProjectId === project.project_id)
      const hasPrompts = Boolean(linked && Number(linked.shots) > 0)
      return {
        latest,
        approved,
        report,
        extracted,
        linked,
        hasPrompts,
        screenplayDone: Boolean(latest),
      }
    }

    // ------------------------------------------------------------- atoms ------
    function Btn({ children, onClick, variant, disabled, title, type, className }) {
      return h("button", {
        type: type || "button",
        className: cx("fs-btn", variant, className),
        onClick,
        disabled: Boolean(disabled),
        title,
      }, children)
    }

    function Badge({ tone, children }) {
      return h("span", { className: "fs-badge", "data-tone": tone || "neutral" }, children)
    }

    function Field({ label, hint, children }) {
      return h("label", { className: "fs-label" },
        h("span", null, label),
        children,
        hint ? h("span", { className: "fs-hint" }, hint) : null)
    }

    function Notice({ notice, onClose, t }) {
      if (!notice) return null
      return h("div", { className: "fs-notice", "data-kind": notice.kind, role: notice.kind === "error" ? "alert" : "status" },
        h("span", { className: "fs-notice-text" }, notice.text),
        notice.reload && t
          ? h(Btn, {
            className: "sm primary",
            onClick: () => { if (typeof window !== "undefined" && window.location && typeof window.location.reload === "function") window.location.reload() },
          }, t("update.reloadNow"))
          : null,
        h("button", { type: "button", className: "fs-notice-close", onClick: onClose, "aria-label": "Dismiss" }, "×"))
    }

    function Empty({ children }) {
      return h("div", { className: "fs-empty" }, children)
    }

    function Spinner() {
      return h("span", { className: "fs-spinner", "aria-hidden": true })
    }

    function Pre({ value }) {
      const text = typeof value === "string" ? value : JSON.stringify(value, null, 2)
      return h("pre", { className: "fs-pre" }, text)
    }

    function JsonToggle({ labelShow, labelHide, value }) {
      const [open, setOpen] = useState(false)
      return h("div", { className: "fs-col" },
        h(Btn, { className: "fs-btn sm", onClick: () => setOpen((v) => !v) }, open ? labelHide : labelShow),
        open ? h(Pre, { value }) : null)
    }

    function Card({ title, subtitle, actions, children }) {
      return h("section", { className: "fs-card" },
        title || actions
          ? h("div", { className: "fs-card-head" },
            h("h2", { className: "fs-card-title" }, title),
            actions ? h("div", { className: "fs-row" }, actions) : null)
          : null,
        subtitle ? h("p", { className: "fs-card-sub" }, subtitle) : null,
        children)
    }

    function Stat({ label, value }) {
      return h("div", { className: "fs-stat" },
        h("span", { className: "fs-stat-value" }, value),
        h("span", { className: "fs-stat-label" }, label))
    }

    // ------------------------------------------------------- collection editor ---
    function CollectionEditor({ studio, label, items, onSave, busyKey, savedText }) {
      const { t, request, busy } = studio
      const [raw, setRaw] = useState("")
      const [error, setError] = useState("")
      const [editing, setEditing] = useState(false)
      const rows = Array.isArray(items) ? items : []
      const save = async () => {
        let parsed
        try {
          parsed = JSON.parse(raw)
        } catch (cause) {
          setError(`${t("analysis.invalidJson")}: ${cause.message}`)
          return
        }
        if (!Array.isArray(parsed)) {
          setError(t("cast.listRequired"))
          return
        }
        setError("")
        const result = await request(busyKey, onSave.tool, { project_id: studio.project.project_id }, { items: parsed }, savedText)
        if (result.ok) {
          setEditing(false)
          await studio.refresh({ silent: true })
        }
      }
      return h("div", { className: "fs-col" },
        rows.length === 0
          ? h(Empty, null, t("cast.empty"))
          : h("div", { className: "fs-grid" }, rows.map((item, index) => h("article", { key: item.id || index, className: "fs-item" },
            h("div", { className: "fs-row fs-row-between" },
              h("strong", null, item.name || item.id || `${label} ${index + 1}`),
              h("span", { className: "fs-mono" }, item.id || "")),
            item.description ? h("p", { className: "fs-item-text" }, clip(item.description, 180)) : null,
            item.role ? h("p", { className: "fs-item-text" }, clip(item.role, 120)) : null))),
        h("div", { className: "fs-row" },
          h(Btn, {
            className: "fs-btn sm",
            onClick: () => {
              setError("")
              setRaw(JSON.stringify(rows, null, 2))
              setEditing((value) => !value)
            },
          }, editing ? t("cancel") : t("cast.edit"))),
        editing
          ? h("div", { className: "fs-col" },
            error ? h("p", { className: "fs-error" }, error) : null,
            h("textarea", {
              className: "fs-textarea fs-code",
              value: raw,
              spellCheck: false,
              rows: 12,
              onChange: (event) => setRaw(event.target.value),
            }),
            h("div", { className: "fs-row" },
              h(Btn, { variant: "primary", disabled: busy === busyKey, onClick: save },
                busy === busyKey ? t("saving") : savedText)))
          : null)
    }

    /**
     * Build a ready-to-send revision instruction for the DSH agent.
     *
     * The page cannot call a model itself, so it hands the user a precise
     * request naming the project and the tools the agent should use; the agent
     * then edits through the same Host bridge the page uses.
     */
    function AssistBox({ studio, scope }) {
      const { t, project } = studio
      const [requirement, setRequirement] = useState("")
      const [copied, setCopied] = useState(false)
      if (!project) return null
      const instruction = t("aiAssist.template", {
        project: project.project_id,
        name: project.name,
        target: t(`aiAssist.target.${scope}`),
        requirement: requirement.trim() || t("aiAssist.requirementHint"),
      })
      const copy = async () => {
        try {
          if (typeof navigator === "undefined" || !navigator.clipboard || !navigator.clipboard.writeText) {
            throw new Error("clipboard unavailable")
          }
          await navigator.clipboard.writeText(instruction)
          setCopied(true)
          window.setTimeout(() => setCopied(false), 2000)
        } catch {
          studio.notify("error", t("aiAssist.copyFailed"))
        }
      }
      return h(Card, { title: t("aiAssist.title"), subtitle: t("aiAssist.hint") },
        h("div", { className: "fs-col" },
          h("textarea", {
            className: "fs-textarea",
            rows: 3,
            value: requirement,
            placeholder: t("aiAssist.placeholder"),
            onChange: (event) => setRequirement(event.target.value),
          }),
          h("div", { className: "fs-row" },
            h(Btn, { variant: "primary", disabled: !requirement.trim(), onClick: copy },
              copied ? t("aiAssist.copied") : t("aiAssist.copy"))),
          h("textarea", {
            className: "fs-textarea fs-code",
            rows: 4,
            readOnly: true,
            value: instruction,
            onFocus: (event) => event.target.select(),
          })))
    }

    // ----------------------------------------------------------- sections -----
    /**
     * Start at any step: create a project (or reuse the current one) and write
     * the first screenplay version in one action.
     */
    function QuickStartCard({ studio, onDone, projectFixed }) {
      const { t, project, notify, refresh, chooseProject, goTab } = studio
      const [name, setName] = useState("")
      const [title, setTitle] = useState("")
      const [body, setBody] = useState("")
      const [saving, setSaving] = useState(false)
      const create = async () => {
        const projectName = (project ? (project.name || "") : name).trim()
        if (!projectName) {
          notify("error", t("quick.needName"))
          return
        }
        if (!body.trim()) {
          notify("error", t("quick.needBody"))
          return
        }
        setSaving(true)
        try {
          let id = project ? project.project_id : ""
          if (!id) {
            const created = await apiCall("film_create_project", {}, { name: projectName, brief: "" })
            id = created && created.project_id
            if (!id) throw new Error(t("quick.created"))
          }
          await apiCall("film_update_screenplay", { project_id: id }, {
            title: title.trim() || projectName,
            body,
            author: "quickstart",
          })
          notify("ok", t("quick.created"))
          if (!project) chooseProject(id)
          await refresh({ silent: true })
          if (onDone) goTab(onDone)
        } catch (error) {
          notify("error", error.message)
        } finally {
          setSaving(false)
        }
      }
      return h(Card, { title: t("quick.title"), subtitle: t("quick.hint") },
        h("div", { className: "fs-col" },
          project
            ? h("p", { className: "fs-muted" }, t("quick.startInProject"))
            : h(Field, { label: t("quick.projectName") },
              h("input", {
                className: "fs-input",
                value: name,
                placeholder: t("quick.projectPlaceholder"),
                onChange: (event) => setName(event.target.value),
              })),
          h(Field, { label: t("quick.screenplayTitle") },
            h("input", {
              className: "fs-input",
              value: title,
              placeholder: project ? project.name || "" : t("quick.screenplayTitle"),
              onChange: (event) => setTitle(event.target.value),
            })),
          h(Field, { label: t("quick.screenplayBody") },
            h("textarea", {
              className: "fs-textarea fs-code",
              rows: 10,
              value: body,
              placeholder: t("quick.screenplayPlaceholder"),
              onChange: (event) => setBody(event.target.value),
            })),
          h("div", { className: "fs-row" },
            h(Btn, { variant: "primary", disabled: saving || !body.trim(), onClick: create },
              saving ? t("quick.creating") : t("quick.create")))))
    }

    /** The four-step ribbon that keeps every tab aware of the current stage. */
    function PipelineBar({ studio }) {
      const { t, project, storyboardProjects } = studio
      if (!project) return null
      const state = pipelineState(project, storyboardProjects)
      const steps = [
        { id: "screenplay", label: t("pipeline.screenplay"), done: state.screenplayDone },
        { id: "review", label: t("pipeline.review"), done: state.approved },
        { id: "extract", label: t("pipeline.extract"), done: state.extracted },
        { id: "workbench", label: t("pipeline.workbench"), done: state.hasPrompts },
      ]
      const firstOpen = steps.findIndex((step) => !step.done)
      const currentIndex = firstOpen === -1 ? steps.length - 1 : firstOpen
      return h(Card, {
        title: t("pipeline.title"),
        subtitle: t("pipeline.hint"),
        actions: h("span", { className: "fs-mono" }, project.project_id),
      },
      h("div", { className: "fs-pipeline" }, steps.map((step, index) => h("div", {
        key: step.id,
        className: "fs-pipeline-step",
        "data-state": step.done ? "done" : index === currentIndex ? "current" : "todo",
      },
      h("span", { className: "fs-pipeline-index" }, String(index + 1)),
      h("span", { className: "fs-pipeline-label" }, step.label),
      h("span", { className: "fs-pipeline-state" }, step.done ? t("pipeline.done") : index === currentIndex ? t("pipeline.current") : t("pipeline.todo"))))),
      h("p", { className: "fs-muted" }, t("pipeline.roles")))
    }

    /** One recommended route plus a plain-language boundary for the other entry points. */
    function WorkflowGuide({ studio }) {
      const { t, goTab } = studio
      const shortcuts = [
        ["screenplay", "pipeline.screenplay"],
        ["ai", "pipeline.review"],
        ["extract", "pipeline.extract"],
        ["wb-assets", "tab.wbAssets"],
        ["wb-shots", "tab.wbShots"],
        ["wb-continuity", "tab.wbContinuity"],
      ]
      return h(Card, { title: t("workflow.title"), subtitle: t("workflow.subtitle") },
        h("div", { className: "fs-col" },
          h("p", { className: "fs-item-text" }, t("workflow.primary")),
          h("p", { className: "fs-muted" }, t("workflow.start")),
          h("div", { className: "fs-row" }, shortcuts.map(([tab, label]) => h(Btn, {
            key: tab,
            onClick: () => goTab(tab),
          }, t(label)))),
          h("p", { className: "fs-muted" }, t("workflow.end")),
          h("details", { className: "fs-details" },
            h("summary", null, t("workflow.otherTitle")),
            h("p", { className: "fs-muted" }, t("workflow.standalone")),
            h("p", { className: "fs-muted" }, t("workflow.planning")),
            h("p", { className: "fs-muted" }, t("workflow.unattended")))))
    }

    /** Compact text-only flow line shown under the tab bar on non-home tabs. */
    function FlowStrip({ studio, activeTab }) {
      const { t, project, storyboardProjects } = studio
      if (!project) return null
      const state = pipelineState(project, storyboardProjects)
      const tabStep = {
        projects: t("tab.projects"),
        screenplay: t("pipeline.screenplay"),
        review: t("pipeline.review"),
        ai: t("pipeline.review"),
        extract: t("pipeline.extract"),
        "wb-assets": t("tab.wbAssets"),
        "wb-shots": t("tab.wbShots"),
        "wb-continuity": t("tab.wbContinuity"),
      }[activeTab]
      const steps = [
        [t("tab.projects"), true],
        [t("pipeline.screenplay"), state.screenplayDone],
        [t("pipeline.review"), state.approved],
        [t("pipeline.extract"), state.extracted],
        [t("tab.wbAssets"), false],
        [t("tab.wbShots"), state.hasPrompts],
        [t("tab.wbContinuity"), false],
        [t("workflow.externalVideo"), false],
      ]
      const optional = [t("workflow.optionalScore"), t("workflow.optionalAnalysis"), t("tab.dialogue"), t("tab.cast"), t("tab.storyboard")]
      return h("div", { className: "fs-flowstrip" },
        h("strong", null, t("pipeline.main")),
        steps.map(([label, done]) => h("span", {
          key: label,
          className: "fs-flowstep",
          "data-done": Boolean(done),
          "data-current": tabStep === label,
        }, `${done ? "✓ " : ""}${label}`)),
        h("span", { className: "fs-flowstrip-sep" }, "·"),
        h("strong", null, t("pipeline.optional")),
        optional.map((label) => h("span", { key: label, className: "fs-flowstep", "data-optional": true }, label)))
    }

    const WORLD_FIELDS = ["exact_era", "country", "region", "culture", "technology", "architecture", "transport", "props", "costume", "lighting", "tone_style", "forbidden_items", "ethnicity", "cultural_style"]
    function cleanWorld(value) {
      return Object.fromEntries(WORLD_FIELDS.map(key => [key, typeof value?.[key] === "string" ? value[key].trim() : ""]))
    }
    function projectWorld(project) {
      const lock = project?.story_development?.bible?.era_env_lock
      const world = cleanWorld(project?.world_defaults)
      if (lock && project.story_development.status === "COMPLETED") {
        world.exact_era ||= lock.exact_era || ""
        world.region ||= lock.region_and_climate || ""
        world.culture ||= lock.social_class_env || ""
        world.tone_style ||= lock.visual_tone || ""
        world.technology ||= lock.era_tech_rules?.allowed_tech?.join?.("、") || ""
        world.forbidden_items ||= lock.era_tech_rules?.anachronism_blacklist?.join?.("、") || ""
      }
      return cleanWorld(world)
    }
    function WorldEditor({ t, value, onChange, disabled, scope }) {
      const [reviewed, setReviewed] = useState("")
      const values = cleanWorld(value)
      const fingerprint = JSON.stringify([scope, values])
      const label = key => t(`world.${key === 'cultural_style' ? 'culturalStyle' : key}`)
      const pending = WORLD_FIELDS.filter(key => !values[key] && key !== "ethnicity" && key !== "cultural_style")
      return h("details", { className: "fs-details" },
        h("summary", null, [t("world.title"), values.exact_era, values.region || values.country, reviewed === fingerprint ? t("world.checked") : pending.length ? `${t("world.pending")} ${pending.length}` : ""].filter(Boolean).join(" · ")),
        h("p", { className: "fs-muted" }, t("world.hint")),
        h("div", { className: "fs-form-grid" }, WORLD_FIELDS.map(key => h(Field, { key, label: label(key) },
          h("input", { className: "fs-input", "aria-label": label(key), disabled, value: value?.[key] || "",
            list: key === "ethnicity" ? "fs-ethnicity-presets" : key === "cultural_style" ? "fs-cultural-style-presets" : undefined,
            placeholder: key === "ethnicity" ? t("world.ethnicityPlaceholder") : key === "cultural_style" ? t("world.culturalStylePlaceholder") : undefined,
            onChange: e => { setReviewed(""); onChange({ ...value, [key]: e.target.value }) },
          })))),
        pending.length ? h("p", { className: "fs-muted" }, `${t("world.pending")}：${pending.map(label).join(" / ")}`) : null,
        h(Btn, { disabled: disabled || reviewed === fingerprint, onClick: () => { onChange(values); setReviewed(fingerprint) } }, reviewed === fingerprint ? t("world.checked") : t("world.check")))
    }
    function WorldPresetDatalists({ rules }) {
      const ethList = (rules?.ethnicities || []).map((item) => item.zh).filter(Boolean)
      const culList = (rules?.culturalStyles || []).map((item) => item.zh).filter(Boolean)
      const ethnicities = ethList.length ? ethList : DEFAULT_ETHNICITY_PRESETS
      const culturalStyles = culList.length ? culList : DEFAULT_CULTURAL_STYLE_PRESETS
      return h(React.Fragment, null,
        h("datalist", { id: "fs-ethnicity-presets" }, ethnicities.map((value) => h("option", { key: value, value }))),
        h("datalist", { id: "fs-cultural-style-presets" }, culturalStyles.map((value) => h("option", { key: value, value }))))
    }

    /**
     * The AI screenwriter's front door: a synopsis becomes an approvable first
     * episode. The job is persisted so switching tabs does not lose the draft.
     */
    function AiWriterCard({ studio, onDone }) {
      const { t, project, busy, modelCatalog, modelSettings, updateModelSettings, chooseProject, refresh, notify, request, goTab } = studio
      const options = allModelOptions(modelCatalog)
      const writerSelection = modelSettings.writer || (options[0] ? options[0].selection : null)
      const narrativeSelection = modelSettings.narrative || writerSelection
      const [name, setName] = useState("")
      const [title, setTitle] = useState("")
      const [synopsis, setSynopsis] = useState("")
      const [readableBody,setReadableBody] = useState("")
      const [storyDraft,setStoryDraft]=useState(null)
      const [storyMode, setStoryMode] = useState("use")
      const [storyBusy, setStoryBusy] = useState(false)
      const [audience,setAudience] = useState("")
      const [platform,setPlatform] = useState("")
      const [contentType,setContentType] = useState("")
      const [storyDevelopment, setStoryDevelopment] = useState(null)
      const [storyDevelopmentBusy, setStoryDevelopmentBusy] = useState(false)
      const [storyStage, setStoryStage] = useState("")
      const [genre, setGenre] = useState(() => loadDefaultSelection(DEFAULT_GENRE_KEY))
      const [rules, setRules] = useState(null)
      const [episodeCount, setEpisodeCount] = useState("1")
      const [duration, setDuration] = useState("90-120 秒")
      const [writerWorld, setWriterWorld] = useState(() => projectWorld(project))
      const [requirement, setRequirement] = useState("")
      const [generating, setGenerating] = useState(false)
      const [creating, setCreating] = useState(false)
      const [savingStory, setSavingStory] = useState(false)
      const [job, setJob] = useState(null)
      const [result, setResult] = useState(null)
      const [autoSaved, setAutoSaved] = useState(false)
      const [narrative, setNarrative] = useState(null)
      const [narrativeBusy, setNarrativeBusy] = useState(false)
      const [narrativeError, setNarrativeError] = useState("")
      const [error, setError] = useState("")
      const projectId = project ? project.project_id : ""
      const loadedBriefFor = useRef("")
      const autoSavedRef = useRef("")

      useEffect(() => {
        setAutoSaved(false)
        setResult(null)
        setJob(null)
        setGenerating(false)
        autoSavedRef.current = ""
      }, [projectId])

      useEffect(() => {
        // A selected project's story is the working synopsis. Filling it after
        // creation is how a project started empty gets its first screenplay.
        const saved=project?.story_development
        const preview=saved?.status==="STORY_DRAFT" && (saved.input?.logline_idea??saved.bible?.body)===project?.brief?.trim()?saved.bible:null
        setStoryDraft(preview)
        setReadableBody(preview?.body||"")
        setAudience(project?.story_development?.input?.target_audience || "")
        setPlatform(project?.story_development?.input?.target_platform || "")
        setContentType(project?.story_development?.input?.content_type || "")
        if (!projectId) {
          setStoryDevelopment(null)
          loadedBriefFor.current = ""
          setName("")
          setTitle("")
          setSynopsis("")
          setStoryMode("use")
          setGenre(loadDefaultSelection(DEFAULT_GENRE_KEY))
          setWriterWorld({})
          setRequirement("")
          setNarrative(null)
          return
        }
        if (loadedBriefFor.current === projectId) return
        loadedBriefFor.current = projectId
        setTitle("")
        const savedGenre=project?.story_development?.input?.genre_keywords?.[0]
        setGenre(rules?.genres?.find(item=>item.zh===savedGenre)?.id || savedGenre || loadDefaultSelection(DEFAULT_GENRE_KEY))
        setWriterWorld(projectWorld(project))
        setRequirement(project?.story_development?.input?.requirement || "")
        setDuration(project?.story_development?.input?.duration || "90-120 秒")
        setEpisodeCount(String(project?.story_development?.input?.episode_count || 1))
        setNarrative(project?.narrative_design || null)
        setStoryDevelopment(preview?null:project?.story_development || null)
        setSynopsis(preview?.body||projectStory(project))
        setStoryMode("use")
      }, [projectId])

      useEffect(() => {
        let cancelled = false
        apiStoryboardBootstrap().then((payload) => {
          if (cancelled) return
          const nextRules = payload && payload.rules ? payload.rules : null
          setRules(nextRules)
          setGenre((current) => {
            const existing=(nextRules?.genres || []).find(item=>item.id===current || item.zh===current)
            if(existing)return existing.id
            return preferredRuleId(nextRules?.genres, DEFAULT_GENRE_KEY)
          })
        }).catch(() => { if (!cancelled) setRules(null) })
        return () => { cancelled = true }
      }, [])

      useEffect(() => {
        const record = loadWriterJobRecord()
        if (!record || !projectId || record.projectId !== projectId) return undefined
        let cancelled = false
        ;(async () => {
          try {
            const state = await getAiJob(record.id)
            if (cancelled) return
            if (state.status === "running") {
              setGenerating(true)
              setJob(record.id)
            } else if (state.status === "done") {
              setResult({...state.result,ownerProject:record.projectId})
              setGenerating(false)
            } else {
              setError(state.error?.message || t("ai.failed"))
              clearWriterJobRecord()
            }
          } catch {
            clearWriterJobRecord()
          }
        })()
        return () => { cancelled = true }
      }, [projectId])

      useEffect(() => {
        if (!job) return undefined
        let cancelled = false
        let timer = null
        const tick = async () => {
          try {
            const state = await getAiJob(job)
            if (cancelled) return
            if (state.status === "running") {
              timer = setTimeout(tick, 1500)
              return
            }
            if (state.status === "done") {
              setResult({...state.result,ownerProject:state.projectId||state.project_id||projectId})
            } else {
              setError(state.error?.message || t("ai.failed"))
              clearWriterJobRecord()
            }
            setGenerating(false)
            setJob(null)
          } catch (failure) {
            if (cancelled) return
            setError(failure.message)
            setGenerating(false)
            setJob(null)
            clearWriterJobRecord()
          }
        }
        tick()
        return () => {
          cancelled = true
          if (timer) clearTimeout(timer)
        }
      }, [job])

      const designNarrative = async () => {
        if (!synopsis.trim()) {
          setNarrativeError(t("ai.synopsisRequired"))
          return
        }
        setNarrativeBusy(true)
        setNarrativeError("")
        try {
          const genreLabel = (rules?.genres || []).find((item) => item.id === genre)?.zh || genre.trim()
          const started = await startAiJob("narrative", {
            world_defaults: cleanWorld(writerWorld),
            title: title.trim() || name.trim() || (project && project.name) || "未命名短剧",
            synopsis: synopsis.trim(),
            genre: genreLabel,
            target_audience:audience.trim(), target_platform:platform.trim(), content_type:contentType.trim(),
            episodeCount: Number(episodeCount) || undefined,
            duration: duration.trim(),
            requirement: requirement.trim(),
            model: narrativeSelection,
          })
          let state = null
          for (let attempt = 0; attempt < 240; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 1200))
            state = await getAiJob(started.job_id)
            if (state.status !== "running") break
          }
          if (!state || state.status !== "done") {
            throw new Error(state?.error?.message || t("ai.failed"))
          }
          setNarrative(state.result)
          if (projectId) {
            await apiCall("film_update_project", { project_id: projectId }, { narrative: state.result })
            await refresh({ silent: true })
          }
          notify("ok", t("narrative.saved"))
        } catch (failure) {
          setNarrativeError(failure.message)
        } finally {
          setNarrativeBusy(false)
        }
      }

      // Persist only job ids. A refresh may reconnect, never launch another paid job.
      const storyOwner=useRef(null)
      const storyJobKey="film-studio:story-job:"+(projectId||"new")
      const forgetStory=()=>{
        try{localStorage.removeItem(storyJobKey)}catch{}
      }
      const canonical=value=>JSON.stringify(value,(_,v)=>v && typeof v==="object" && !Array.isArray(v)
        ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
      const verifyDevelopment=async(id,development,brief)=>{
        const saved=await apiCall("film_get_project",{project_id:id})
        const read=saved?.story_development
        if(read?.status!=="COMPLETED" || !read.handoff?.screenwriter || read.input?.logline_idea!==brief ||
          canonical(read.input)!==canonical(development.input) ||
          canonical(read.handoff.screenwriter)!==canonical(development.handoff?.screenwriter) ||
          canonical(read.bible)!==canonical(development.bible) || canonical(read.structure)!==canonical(development.structure))
          throw new Error("故事交接版本回读不一致，已停止编剧。")
        return read
      }
      const saveDevelopment=async(id,development,brief)=>{
        await apiCall("film_update_project",{project_id:id},{brief,story_development:development})
        return verifyDevelopment(id,development,brief)
      }
      const genreLabelForStory=(rules?.genres || []).find(item=>item.id===genre)?.zh || genre.trim()
      const currentDevelopment=storyDevelopment || (project?.story_development?.status==="STORY_DRAFT"?null:project?.story_development)
      const linkedStory=storyDraft?.body===synopsis.trim() && storyDraft?.bio_version?storyDraft:undefined
      const draftRecord=()=>!currentDevelopment && linkedStory?{story_development:{status:"STORY_DRAFT",bible:linkedStory}}:{}
      const saveDraftPair=async id=>{
        await apiCall("film_update_project",{project_id:id},{brief:linkedStory.body,...draftRecord()})
        const saved=await apiCall("film_get_project",{project_id:id})
        if(saved?.brief!==linkedStory.body || canonical(saved?.story_development)!==canonical(draftRecord().story_development))
          throw new Error("故事正文与人物小传保存后回读不一致，已停止编剧。")
      }
      const initial=currentDevelopment?.input
      const developed=currentDevelopment?.bible
      const authoredBody=developed?.story_body || ["act_1_setup","act_2_escalation","act_3_twist","act_4_climax","act_5_resolution"]
        .map(k=>developed?.five_act_narrative?.[k]||"").join("\n").trim()
      const priorDraft=linkedStory || (currentDevelopment?.status==="COMPLETED" && developed?.bio_version &&
        initial?.logline_idea===synopsis.trim() && authoredBody?{body:authoredBody,character_bios:developed.character_bios,bio_version:developed.bio_version}:undefined)
      const outdated=Boolean(currentDevelopment && (currentDevelopment.status!=="COMPLETED" || !initial ||
        (linkedStory && linkedStory.bio_version!==developed?.bio_version) ||
        initial.logline_idea!==synopsis.trim() || (initial.requirement||"")!==requirement.trim() ||
        initial.duration!==duration.trim() || initial.episode_count!==(Number(episodeCount)||1) ||
        (initial.target_audience||"短剧观众")!==(audience.trim()||"短剧观众") ||
        (initial.target_platform||"")!==platform.trim() || (initial.content_type||"")!==contentType.trim() ||
        (initial.genre_keywords?.length && !initial.genre_keywords.includes(genreLabelForStory))))
      const followStory=async(record,owner=storyOwner.current,restoring=false)=>{
        const writing=record.kind==="synopsis"
        const busy=writing?setStoryBusy:setStoryDevelopmentBusy
        busy(true)
        try{
          let state
          while(owner===storyOwner.current){
            state=await getAiJob(record.id)
            if(owner!==storyOwner.current)return
            setStoryStage(state.progress?.stage || "")
            if(state.status!=="running")break
            await new Promise(resolve=>setTimeout(resolve,1500))
          }
          if(owner!==storyOwner.current)return
          if(state?.status!=="done"){
            try{localStorage.removeItem(storyJobKey)}catch{}
            throw new Error(state?.error?.message||t("ai.failed"))
          }
          const next=state.result
          if((state.projectId||state.project_id||"")!==projectId || state.kind!==record.kind){
            forgetStory()
            throw new Error("故事任务与当前项目不一致，请重新选择项目。")
          }
          if(restoring){
            const input=writing?next.creation_input:next.input
            if(input){
              setRequirement(input.requirement || "")
              setAudience(input.target_audience || input.audience || "")
              setPlatform(input.target_platform || input.platform || "")
              setContentType(input.content_type || "")
              setEpisodeCount(String(input.episode_count || input.episodes || 1))
              setDuration(input.duration || "90-120 秒")
              const storedGenre=input.genre_keywords?.[0] || input.genre || ""
              setGenre(rules?.genres?.find(item=>item.zh===storedGenre)?.id || storedGenre)
              setWriterWorld(input.world_defaults || input.world || {})
            }
          }
          if(writing){
            setStoryDraft(next.bio_version?{body:next.body,character_bios:next.character_bios,bio_version:next.bio_version}:null)
            setReadableBody(next.body || "")
            setSynopsis(next.synopsis)
            setStoryDevelopment(null)
            if(next.title)setTitle(next.title)
            notify("ok",t("ai.storyReady"))
          }else{
            if(restoring && next.input?.logline_idea)setSynopsis(next.input.logline_idea)
            setStoryDevelopment(next)
            if(next.status==="COMPLETED"){
              setWriterWorld(current=>projectWorld({world_defaults:current,story_development:next}))
              if(projectId){
                await saveDevelopment(projectId,next,next.input.logline_idea)
                if(owner!==storyOwner.current)return
                await refresh({silent:true})
                if(owner!==storyOwner.current)return
              }
            }
            notify(next.status==="COMPLETED"?"ok":"error",next.status==="COMPLETED"?t("storyDev.locked"):t("storyDev.aborted"))
          }
          if(owner===storyOwner.current && !writing && projectId && next.status==="COMPLETED")forgetStory()
        }catch(failure){
          if(owner===storyOwner.current)setError(failure.message)
        }finally{
          if(owner===storyOwner.current){busy(false);setStoryStage("")}
        }
      }
      useEffect(()=>{
        const owner={}
        storyOwner.current=owner
        setStoryBusy(false);setStoryDevelopmentBusy(false)
        try{
          const record=JSON.parse(localStorage.getItem(storyJobKey))
          if(record?.id && ["synopsis","story_development"].includes(record.kind))void followStory(record,owner,true)
        }catch{}
        return ()=>{storyOwner.current=null}
      },[storyJobKey])
      const trackStory=async(kind,payload)=>{
        const owner=storyOwner.current
        const job=await startAiJob(kind,payload)
        const record={kind,id:job.job_id}
        try{localStorage.setItem(storyJobKey,JSON.stringify(record))}catch{}
        if(owner===storyOwner.current)await followStory(record,owner)
      }

      const remixStory = async () => {
        const seed = synopsis.trim()
        if (!seed) {
          notify("error", t("ai.storySeedRequired"))
          return
        }
        if (!writerSelection) {
          notify("error", t("ai.writerNoModel"))
          return
        }
        setStoryBusy(true)
        setError("")
        try {
          const genreLabel = (rules?.genres || []).find((item) => item.id === genre)?.zh || genre.trim()
          await trackStory("synopsis", {
            readableStory:true,project_id:projectId,
            world_defaults: cleanWorld(writerWorld),
            mode: storyMode,
            seed:storyMode!=="use" && priorDraft?priorDraft.body:seed,story:storyMode!=="use"?priorDraft:linkedStory,
            genre: genreLabel,
            target_audience:audience.trim(), target_platform:platform.trim(), content_type:contentType.trim(),
            episodeCount: Number(episodeCount) || undefined,
            duration: duration.trim(),
            requirement: requirement.trim(),
            model: writerSelection,
          })
        } catch (failure) {
          setError(failure.message)
        } finally {
          setStoryBusy(false)
        }
      }

      const developCurrentStory = async (seed = synopsis.trim()) => {
        if (!seed || !writerSelection) return
        setStoryDevelopmentBusy(true)
        setError("")
        try {
          const genreLabel = (rules?.genres || []).find((item) => item.id === genre)?.zh || genre.trim()
          await trackStory("story_development", {
            requirement:requirement.trim(),
            world_defaults: cleanWorld(writerWorld),
            project_id: projectId,
            logline_idea: seed,story:linkedStory,
            genre: genreLabel,
            target_audience:audience.trim(), target_platform:platform.trim(), content_type:contentType.trim(),
            episode_count: Number(episodeCount) || 1,
            duration: duration.trim(),
            model: writerSelection,
          })
        } catch (failure) {
          setError(failure.message)
        } finally {
          setStoryDevelopmentBusy(false)
          setStoryStage("")
        }
      }

      const generate = async () => {
        if (!synopsis.trim()) {
          notify("error", t("ai.synopsisRequired"))
          return
        }
        if (!writerSelection) {
          notify("error", t("ai.writerNoModel"))
          return
        }
        if (!project && !name.trim()) {
          notify("error", t("quick.needName"))
          return
        }
        setGenerating(true)
        setError("")
        setResult(null)
        setAutoSaved(false)
        autoSavedRef.current = ""
        try {
          const worldDefaults = cleanWorld(writerWorld)
          const development=currentDevelopment
          if(outdated)
            throw new Error("创作条件已变化或故事尚未完成，请先更新故事开发。")
          let id = projectId
          if (!id) {
            const created = await apiCall("film_create_project", {}, {
              name: name.trim(),
              brief: synopsis.trim(),
              world_defaults: worldDefaults,
            })
            id = created && created.project_id
            if (!id) throw new Error(t("projects.created"))
          } else {
            const previous = cleanWorld(project?.world_defaults)
            const patch = {}
            if (synopsis.trim() && synopsis.trim() !== (project?.brief || "") &&
                (!linkedStory || project?.story_development?.bible?.bio_version!==linkedStory.bio_version)) patch.brief = synopsis.trim()
            if (WORLD_FIELDS.some(key => worldDefaults[key] !== previous[key])) patch.world_defaults = worldDefaults
            if (Object.keys(patch).length > 0) {
              await apiCall("film_update_project", { project_id: id }, patch)
            }
          }
          if (narrative) {
            await apiCall("film_update_project", { project_id: id }, { narrative })
          }
          const genreLabel = (rules?.genres || []).find((item) => item.id === genre)?.zh || genre.trim()
          const confirmed=development && await (projectId?verifyDevelopment:saveDevelopment)(id,development,synopsis.trim())
          if(!confirmed && linkedStory && readableBody===synopsis.trim() &&
             project?.story_development?.bible?.bio_version!==linkedStory.bio_version)await saveDraftPair(id)
          if(!projectId)chooseProject(id)
          const started = await startAiJob("writer", {
            mode: "create",
            project_id: id,
            require_asset_bible: true,
            preserve_story: Boolean(readableBody && readableBody===synopsis.trim()),
            story: !confirmed && readableBody===synopsis.trim()?linkedStory:undefined,
            title: (title.trim() || name.trim() || (project && project.name) || "未命名剧本"),
            synopsis: synopsis.trim(),
            genre: genreLabel,
            target_audience:audience.trim(), target_platform:platform.trim(), content_type:contentType.trim(),
            episodeCount: Number(episodeCount) || undefined,
            duration: duration.trim(),
            requirement: requirement.trim(),
            world_defaults: worldDefaults,
            narrative: narrative || project?.narrative_design || null,
            story_development: confirmed || null,
            model: writerSelection,
          })
          forgetStory()
          saveWriterJobRecord({ id: started.job_id, projectId: id })
          setJob(started.job_id)
        } catch (failure) {
          setGenerating(false)
          setError(failure.message)
        }
      }

      const createOnly = async () => {
        if (!name.trim()) {
          notify("error", t("quick.needName"))
          return
        }
        setCreating(true)
        setError("")
        try {
          const created = await apiCall("film_create_project", {}, {
            name: name.trim(),
            brief: synopsis.trim(),
            world_defaults: cleanWorld(writerWorld),
          })
          const id = created && created.project_id
          if (!id) throw new Error(t("projects.created"))
          if(storyDevelopment?.status==="COMPLETED" && !outdated)
            await saveDevelopment(id,storyDevelopment,synopsis.trim())
          else if(!currentDevelopment && linkedStory)await saveDraftPair(id)
          forgetStory()
          chooseProject(id)
          notify("ok", t("projects.created"))
        } catch (failure) {
          setError(failure.message)
        } finally {
          setCreating(false)
        }
      }

      const saveStory = async () => {
        if (!project) return
        setSavingStory(true)
        try {
          await apiCall("film_update_project", { project_id: projectId }, {
            brief: synopsis,...draftRecord(),
            world_defaults: cleanWorld(writerWorld),
          })
          await refresh({ silent: true })
          forgetStory()
          notify("ok", t("projects.storySaved"))
        } catch (failure) {
          notify("error", failure.message)
        } finally {
          setSavingStory(false)
        }
      }

      const saveDraft = async (auto = false) => {
        if (!result || result.delivery_blocked || result.ownerProject!==projectId) return
        const record = loadWriterJobRecord()
        if(record && record.projectId!==projectId)return
        const id=projectId
        if (!id || (result.synopsis && result.synopsis.trim()!==synopsis.trim() && result.story_preview?.body!==synopsis.trim())) {
          notify("error","项目或故事已变化，未自动保存旧版剧本。")
          return
        }
        // The quick path can create the story inside the writer job. Preserve
        // the user's brief and save the exact cast before saving the script.
        if(result.story_preview){
          try{
            const pair=result.story_preview
            let current=await apiCall("film_get_project",{project_id:id})
            if(!current?.story_development && current?.brief?.trim()===result.synopsis){
              const draft={status:"STORY_DRAFT",input:{logline_idea:result.synopsis},bible:pair}
              await apiCall("film_update_project",{project_id:id},{expected_revision:current.revision,story_development:draft})
              current=await apiCall("film_get_project",{project_id:id})
            }
            const stored=current?.story_development
            if(stored?.status!=="STORY_DRAFT" || canonical(stored.bible)!==canonical(pair) ||
              (stored.input?.logline_idea??pair.body)!==current.brief?.trim())throw new Error("项目故事版本已变化，未保存旧版剧本。")
            setStoryDraft(pair)
            setReadableBody(pair.body)
            setSynopsis(pair.body)
          }catch(failure){
            setError(failure.message)
            return
          }
        }
        const approved = isScreenplayApproved(project, latestScreenplay(project))
        const saved = await request("save-ai-writer-init", "film_update_screenplay",
          { project_id: id },
          {
            title: result.title || title.trim() || "未命名剧本",
            body: result.body,
            asset_bible: result.asset_bible,
            author: `AI编剧 (${result.provider}/${result.model})`,
            revision_request: approved,
          },
          t("ai.writerSaved"))
        if (saved.ok) {
          clearWriterJobRecord()
          await refresh({ silent: true })
          if (auto) {
            setAutoSaved(true)
          } else {
            setResult(null)
            goTab(onDone || "screenplay")
          }
        }
      }

      // A generated draft should not live only in component state: save it as
      // the first screenplay version immediately so the 剧本 tab always sees it.
      useEffect(() => {
        if (!result || !result.body || result.delivery_blocked || result.ownerProject!==projectId) return
        const fingerprint = JSON.stringify([projectId,result.title,result.body])
        if (autoSavedRef.current === fingerprint) return
        autoSavedRef.current = fingerprint
        void saveDraft(true)
      }, [result])

      return h(Card, {
        title: project ? t("projects.continueTitle") : t("projects.newTitle"),
        subtitle: t("ai.writerCreateHint"),
        actions: h(Badge, { tone: "neutral" }, "01 首席编剧"),
      },
        h("div", { className: "fs-col" },
          project
            ? h("p", { className: "fs-muted" }, `${t("projects.selected")}: ${project.name}`)
            : h(Field, { label: t("ai.writerProjectName") },
              h("input", {
                className: "fs-input",
                value: name,
                placeholder: t("projects.namePlaceholder"),
                onChange: (event) => setName(event.target.value),
              })),
          h("div", { className: "fs-form-grid" },
            h(Field, { label: t("ai.writerGenre") },
              h("select", {
                className: "fs-select",
                value: genre,
                onChange: (event) => setGenre(event.target.value),
              }, h("option", { value: "" }, t("ai.genreUnset")),
              (rules?.genres || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh)))),
            h(Field, { label: t("ai.duration") },
              h("select", {
                className: "fs-select",
                value: duration,
                onChange: (event) => setDuration(event.target.value),
              }, ["30-60 秒", "60-90 秒", "90-120 秒", "2-3 分钟", "3-5 分钟", "5-10 分钟"]
                .map((value) => h("option", { key: value, value }, value)))),
            h(Field, {
              label: t("ai.episodeCount"),
              hint: String(episodeCount).trim() === "1" ? t("ai.singleEpisodeHint") : null,
            },
            h("input", {
              className: "fs-input",
              value: episodeCount,
              placeholder: "1",
              onChange: (event) => setEpisodeCount(event.target.value),
            }))),
          h(WorldPresetDatalists, { rules }),
          h(WorldEditor, { t, scope: projectId, value: writerWorld, onChange: setWriterWorld, disabled: generating || creating || savingStory }),
          h(Field, {
            label: t("ai.synopsis"),
            hint: project ? t("projects.storyHint") : t("ai.synopsisAllHint"),
          },
          h("textarea", {
            className: "fs-textarea",
            rows: 5,
            value: synopsis, disabled:generating || storyBusy || storyDevelopmentBusy,
            placeholder: project ? t("projects.storyPlaceholder") : t("ai.synopsisPlaceholder"),
            onChange: (event) => {forgetStory();if(readableBody)setReadableBody(event.target.value.trim());setSynopsis(event.target.value)},
          })),
          h("div", { className: "fs-row" },
            ["use", "change", "rewrite"].map((mode) => h("button", {
              key: mode,
              type: "button",
              className: "fs-choice",
              "data-active": storyMode === mode,
              "aria-pressed": storyMode === mode,
              onClick: () => setStoryMode(mode),
            }, t(mode === "use" ? "ai.storyUse" : mode === "change" ? "ai.storyChange" : "ai.storyRewrite"))),
            h(Btn, { disabled: generating || storyBusy || storyDevelopmentBusy || !synopsis.trim() || !writerSelection, onClick: remixStory }, storyBusy ? t("ai.storyWorking") : t("ai.storyGenerate"))),
          synopsis.trim() && !currentDevelopment && !linkedStory ? h("label",{className:"fs-row"},
            h("input",{type:"checkbox",checked:readableBody===synopsis.trim(),disabled:storyBusy || storyDevelopmentBusy || generating,
              onChange:e=>setReadableBody(e.target.checked?synopsis.trim():"")}),t("prepare.preserveStory")) : null,
          (linkedStory || !outdated && currentDevelopment?.bible?.character_bios) &&
            h("details",{className:"fs-details"},h("summary",null,t("storyDev.bios")),h(Pre,{value:bioText((!outdated && currentDevelopment?.bible?.character_bios)||linkedStory?.character_bios,t)})),
          storyMode !== "use"
            ? h("p", { className: "fs-muted" }, storyMode === "change" ? t("ai.storyChangeHint") : t("ai.storyRewriteHint"))
            : null,
          h("div", { className: "fs-narrative" },
            h("div", { className: "fs-row fs-row-between" },
              h("div", { className: "fs-row" },
                h(Badge, { tone: "neutral" }, t("storyDev.developer")),
                h(Badge, { tone: "neutral" }, t("storyDev.reviewer")),
                !outdated && currentDevelopment?.status === "COMPLETED" ? h(Badge, { tone: "ok" }, t("storyDev.locked")) : h(Badge, { tone: "warn" }, t("storyDev.pending"))),
              h(Btn, { disabled: generating || storyBusy || storyDevelopmentBusy || !synopsis.trim() || !writerSelection, onClick: () => developCurrentStory() }, storyDevelopmentBusy ? `${t("storyDev.working")}${storyStage ? ` · ${storyStage}` : ""}` : t("storyDev.run"))),
            h("p", { className: "fs-muted" }, outdated?"创作条件已变化或故事开发未通过，请先更新故事开发。":
              readableBody && readableBody===synopsis.trim()?t("storyDev.paired"):t("storyDev.hint")),
            h("div",{className:"fs-row"},...[["内容类型",contentType,setContentType],["目标平台",platform,setPlatform],["目标受众",audience,setAudience]].map(([label,value,set])=>
              h(Field,{key:label,label},h("input",{className:"fs-input",value,maxLength:100,onChange:e=>set(e.target.value)})))) ,
            storyDevelopment?.bible
              ? h("details", { className: "fs-details" }, h("summary", null, storyDevelopment.bible.project_setup?.title || t("storyDev.bible")), h(Pre, { value: JSON.stringify({ status: storyDevelopment.status, review: storyDevelopment.review, bible: storyDevelopment.bible, structure: storyDevelopment.structure }, null, 2) }))
              : null),
          h("div", { className: "fs-narrative" },
            h("div", { className: "fs-row fs-row-between" },
              h("div", { className: "fs-row" },
                h(Badge, { tone: "neutral" }, t("narrative.agent")),
                narrative ? h(Badge, { tone: "ok" }, t("narrative.ready")) : h(Badge, { tone: "warn" }, t("narrative.pending"))),
              h(Btn, {
                disabled: narrativeBusy || !synopsis.trim(),
                onClick: designNarrative,
              }, narrativeBusy ? t("narrative.working") : narrative ? t("narrative.redesign") : t("narrative.design"))),
            h("p", { className: "fs-muted" }, t("narrative.hint")),
            narrative
              ? h("div", { className: "fs-col" },
                h("p", { className: "fs-item-text" }, `${t("narrative.structure")}：${narrative.narrative_structure || "—"}`),
                h("div", { className: "fs-row" },
                  (narrative.narrative_strategy || []).map((item) => h(Badge, { key: `s-${item}`, tone: "neutral" }, item)),
                  (narrative.narrative_techniques || []).map((item) => h(Badge, { key: `t-${item}`, tone: "neutral" }, item))),
                (narrative.constraints || []).length
                  ? h("div", { className: "fs-col" },
                    h("span", { className: "fs-section-label" }, t("narrative.constraints")),
                    h("ul", { className: "fs-list" }, narrative.constraints.map((item) => h("li", { key: item }, item))))
                  : null,
                h("details", { className: "fs-details" },
                  h("summary", null, t("narrative.view")),
                  h(Pre, { value: JSON.stringify({
                    information_strategy: narrative.information_strategy,
                    emotional_strategy: narrative.emotional_strategy,
                    conflict_strategy: narrative.conflict_strategy,
                    pacing_strategy: narrative.pacing_strategy,
                    twist_strategy: narrative.twist_strategy,
                    suspense_strategy: narrative.suspense_strategy,
                    episode_hooks: narrative.episode_hooks,
                    audience_expectation: narrative.audience_expectation,
                  }, null, 2) })))
              : h("p", { className: "fs-muted" }, t("narrative.empty")),
            h(Field, { label: t("narrative.model") },
              h("select", {
                className: "fs-select",
                value: narrativeSelection ? selectionKey(narrativeSelection) : "",
                onChange: (event) => {
                  const option = options.find((item) => item.key === event.target.value)
                  updateModelSettings({ narrative: option ? option.selection : null })
                },
              }, options.length === 0
                ? h("option", { value: "" }, t("ai.noModels"))
                : options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
            narrativeError ? h("p", { className: "fs-error" }, narrativeError) : null),
          h("details", { className: "fs-details" },
            h("summary", null, t("ai.moreSettings")),
            h("div", { className: "fs-col" },
              h("div", { className: "fs-form-grid" },
                h(Field, { label: t("ai.writerTitle") },
                  h("input", {
                    className: "fs-input",
                    value: title,
                    placeholder: project ? project.name || "" : t("ai.writerTitle"),
                    onChange: (event) => setTitle(event.target.value),
                  }))),
              h(Field, { label: t("ai.writerRequirement") },
                h("textarea", {
                  className: "fs-textarea",
                  rows: 2,
                  value: requirement,
                  placeholder: t("ai.writerPlaceholder"),
                  onChange: (event) => setRequirement(event.target.value),
                })))),
          h(Field, { label: t("ai.step.writer") },
            h("select", {
              className: "fs-select",
              value: writerSelection ? selectionKey(writerSelection) : "",
              onChange: (event) => {
                const option = options.find((item) => item.key === event.target.value)
                updateModelSettings({ writer: option ? option.selection : null })
              },
            }, options.length === 0
              ? h("option", { value: "" }, t("ai.noModels"))
              : options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
          h("div", { className: "fs-row" },
            !project
              ? h(Btn, {
                disabled: creating || generating || storyBusy || storyDevelopmentBusy || !name.trim(),
                onClick: createOnly,
              }, creating ? t("projects.creating") : t("projects.createOnly"))
              : h(Btn, {
                disabled: savingStory || generating || storyBusy || storyDevelopmentBusy,
                onClick: saveStory,
              }, savingStory ? t("saving") : t("projects.saveStory")),
            h(Btn, {
              variant: "primary",
              disabled: outdated || generating || storyBusy || storyDevelopmentBusy || !writerSelection || !synopsis.trim() || (!project && !name.trim()),
              onClick: generate,
            }, generating ? t("ai.generating") : t("ai.generate"))),
          error ? h("p", { className: "fs-error" }, error) : null,
          result
            ? h("div", { className: "fs-col" },
              h("div", { className: "fs-row fs-row-between" },
                h("strong", null, `${t("ai.writerPreview")} · ${result.title}`),
                autoSaved
                  ? h("div", { className: "fs-row" },
                    h(Badge, { tone: "ok" }, t("ai.autoSaved")),
                    h(Btn, { variant: "primary", onClick: () => goTab(onDone || "screenplay") }, t("ai.openScreenplay")))
                  : h(Btn, {
                    variant: "primary",
                    disabled: result.delivery_blocked || busy === "save-ai-writer-init",
                    onClick: () => saveDraft(false),
                  }, t("ai.saveDraft"))),
              result.delivery_blocked ? h("p",{className:"fs-error",role:"alert"},
                ["此剧本未通过，请按检查结果修订。",...result.speech_errors||[],...result.visual_errors||[],
                 ...result.world_errors||[],...result.quantity_errors||[],...result.constraint_audit?.errors||[],
                 ...(result.constraint_audit?.findings||[]).filter(x=>["blocker","review"].includes(x.severity)).map(x=>x.claim)].join(" ")) : null,
              result.structure_check && result.structure_check.length
                ? h("div", { className: "fs-col" },
                  h("span", { className: "fs-section-label" }, t("ai.structure")),
                  h("div", { className: "fs-row" }, result.structure_check.map((entry) => h(Badge, {
                    key: entry.module,
                    tone: entry.present ? "ok" : entry.required ? "error" : "warn",
                  }, `${entry.module} ${entry.present ? t("ai.modulePresent") : t("ai.moduleMissing")}`))),
                  result.missing_modules && result.missing_modules.length
                    ? h("p", { className: "fs-error" }, t("ai.missingModules", { modules: result.missing_modules.join("、") }))
                    : null)
                : null,
              h(Pre, { value: result.body }))
            : null))
    }

    function inspectImageHeader(file) {
      const fail=()=>{throw new Error("图片格式无效；请使用未损坏的 PNG、JPEG 或 WebP 图片")}
      const cap=40*1024*1024
      if (!file || file.size<32 || file.size>20*1024*1024) throw new Error("请选择 20 MiB 以内的有效图片")
      return file.slice(0,Math.min(file.size,512*1024)).arrayBuffer().then(buffer=>{
        const b=new Uint8Array(buffer),u24=(i)=>b[i]|(b[i+1]<<8)|(b[i+2]<<16)
        let format="",width=0,height=0
        if (b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10) {
          format="png"
          const v=new DataView(buffer)
          width=v.getUint32(16);height=v.getUint32(20)
        } else if (b[0]===255&&b[1]===216) {
          format="jpeg"
          let i=2
          while (i+4<b.length) {
            if (b[i]!==255) {i++;continue}
            while (b[i]===255) i++
            const marker=b[i++]
            if (marker===0xda||marker===0xd9) break
            if ([0xd8,0x01,0xd0,0xd1,0xd2,0xd3,0xd4,0xd5,0xd6,0xd7].includes(marker)) continue
            const length=(b[i]<<8)|b[i+1]
            if (length<2||i+length>b.length) break
            if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
              height=(b[i+3]<<8)|b[i+4];width=(b[i+5]<<8)|b[i+6];break
            }
            i+=length
          }
        } else if (String.fromCharCode(...b.slice(0,4))==="RIFF"&&String.fromCharCode(...b.slice(8,12))==="WEBP") {
          format="webp"
          const kind=String.fromCharCode(...b.slice(12,16))
          if (kind==="VP8X"&&b.length>=30) {width=1+u24(24);height=1+u24(27)}
          else if (kind==="VP8 "&&b.length>=30&&b[23]===0x9d&&b[24]===0x01&&b[25]===0x2a) {
            width=((b[27]&0x3f)<<8)|b[26];height=((b[29]&0x3f)<<8)|b[28]
          } else if (kind==="VP8L"&&b.length>=25&&b[20]===0x2f) {
            width=1+(((b[22]&0x3f)<<8)|b[21]);height=1+(((b[24]&0x0f)<<10)|(b[23]<<2)|((b[22]&0xc0)>>6))
          }
        }
        const mime={png:"image/png",jpeg:"image/jpeg",webp:"image/webp"}[format]
        if (!format||!width||!height||(file.type&&file.type!==mime)) fail()
        if (width<16||height<16||width>16384||height>16384||width*height>cap) throw new Error("原图尺寸超过 40 MP 安全上限")
        return {format,width,height}
      })
    }

    function ReferencePicker({projectId,shotKey,reference,onSaved}) {
      const [image,setImage]=useState(null)
      const [sourceImage,setSourceImage]=useState(null)
      const [crop,setCrop]=useState(0)
      const [view,setView]=useState(reference.view || "")
      const [preview,setPreview]=useState("")
      const [error,setError]=useState("")
      const [busy,setBusy]=useState(false)
      const [confirmed,setConfirmed]=useState(false)
      const [faces,setFaces]=useState(null)
      useEffect(()=>{
        let active=true
        setConfirmed(false)
        setFaces(null)
        setPreview("")
        if (!image) return
        const canvas=document.createElement("canvas")
        const bitmap=image.bitmap
        const width=crop?Math.floor(bitmap.width/5):bitmap.width
        const scale=Math.min(1,1800/Math.max(width,bitmap.height))
        canvas.width=Math.round(width*scale)
        canvas.height=Math.round(bitmap.height*scale)
        canvas.getContext("2d").drawImage(bitmap,crop?(crop-1)*width:0,0,width,bitmap.height,0,0,canvas.width,canvas.height)
        const inspect=async()=>{
          let count=null
          try { if (typeof FaceDetector!=="undefined") count=(await new FaceDetector({maxDetectedFaces:5}).detect(canvas)).length } catch {}
          const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"))
          if (!blob||blob.size>8*1024*1024) throw new Error("转码后的 PNG 超过 8 MiB 限制")
          const bytes=new Uint8Array(await blob.arrayBuffer())
          const dimensions=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
          const valid=bytes.length>=24&&bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71
          const outWidth=valid?dimensions.getUint32(16):0,outHeight=valid?dimensions.getUint32(20):0
          if (!valid||outWidth<16||outHeight<16||outWidth>8192||outHeight>8192||outWidth*outHeight>8000000) throw new Error("JPEG/WebP 转为 PNG 后尺寸或格式不符合检查要求")
          const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||""));reader.onerror=()=>reject(new Error("读取转码图片失败"));reader.readAsDataURL(blob)})
          if (active) { setFaces(count);setPreview(dataUrl) }
        }
        void inspect().catch(err=>{if(active){setPreview("");setError(err.message)}})
        return ()=>{active=false}
      },[image,crop])
      useEffect(()=>()=>image?.bitmap?.close?.(),[image])
      const choose=async e=>{
        const file=e.target.files?.[0]
        if (!file) return
        setError("")
        setImage(null)
        setConfirmed(false)
        setPreview("")
        try {
          const info=await inspectImageHeader(file)
          const next=await createImageBitmap(file)
          if (next.width<16||next.height<16||next.width*next.height>40*1024*1024) {next.close?.();throw new Error("解码后的图片尺寸超过安全上限")}
          setCrop(0)
          setSourceImage(info)
          setImage({bitmap:next,source:info})
        } catch (err) {setError(err.message)}
      }
      const save=async()=>{
        setBusy(true)
        setError("")
        try {
          const result=await postStoryboard("/keyframes/reference",{project_id:projectId,shot_id:shotKey,
            asset_id:reference.assetId,version:reference.version,view,confirmed,face_count:faces,review_scene:view==="scene",
            source_image:sourceImage?{format:sourceImage.format,width:sourceImage.width,height:sourceImage.height}:null,
            png:preview.split(",")[1]})
          setImage(null)
          onSaved(result)
        } catch(err){setError(err.message)} finally {setBusy(false)}
      }
      return h("div",{className:"fs-col"},
        h("label",null,reference.version?"替换已确认参考图 v"+reference.version:"补充参考图",
          h("input",{type:"file",accept:"image/png,image/jpeg,image/webp",disabled:busy || !projectId,onChange:choose})),
        image && h("div",{className:"fs-col"},
          h("select",{className:"fs-select",value:crop,onChange:e=>{setConfirmed(false);setPreview("");setCrop(Number(e.target.value))}},
            ["整张单图","横排五视图 · 第 1 格","第 2 格","第 3 格","第 4 格","第 5 格"].map((s,i)=>h("option",{key:i,value:i},s))),
          h("select",{className:"fs-select",value:view,onChange:e=>{setView(e.target.value);setConfirmed(false)}},
            Object.entries({"":"选择用途",front:"正面",side:"侧面",back:"背面",outfit:"服装",scene:"空场景",prop:"单件道具"}).map(([k,v])=>h("option",{key:k,value:k},v))),
          preview && h("img",{src:preview,alt:"待确认裁切结果",style:{width:"100%",maxHeight:"300px",objectFit:"contain"}}),
          h("small",null,`${sourceImage?.format?.toUpperCase()||"图片"} 已转为 PNG 并通过尺寸检查；${faces===null?"未检测人脸数量，请人工核验":"检测到 "+faces+" 张人脸"}`),
          h("label",null,h("input",{type:"checkbox",checked:confirmed,onChange:e=>setConfirmed(e.target.checked)}),
            view==="scene"?"已核对无人空景，同意交给当前 DSH 模型核对家具和格位。换图后同场旧提示词和首尾帧需重新生成。":"已核对用途和画面，非拼图或剧照。人物为单人、单角度、干净背景，全身或半身。"),
          h(Btn,{disabled:busy || !view || !preview || !confirmed,onClick:save},"确认并写回这张图")),
        error && h("p",{className:"fs-error"},error))
    }

    function CrewActivity({ state, selectRole }) {
      const events=Array.isArray(state.recent_events) ? state.recent_events.filter(Boolean).slice(0,50) : []
      const progress=Array.isArray(state.role_progress) ? state.role_progress.filter(Boolean) : []
      const kinds={generation:'生成',audit:'复审',delivery:'交付',decision:'人工决定'}
      const statuses={NOT_RUN:'未运行',NO_OUTPUT:'未交付',DRAFT:'草稿',REVIEW:'待审核',APPROVED:'已批准',LOCKED:'已锁定',REVISION_REQUIRED:'需返工',PARSE_ERROR:'解析失败',returned:'模型已返回',failed:'调用失败',invalid_json:'格式错误',aborted:'已中止',approve:'人工批准',lock:'人工锁定',reject:'人工拒绝',rework:'退回返工'}
      return h('details',{className:'fs-details'},
        h('summary',null,`正式项目 · 岗位进度与近期记录（${events.length}）`),
        h('p',{className:'fs-muted'},'记录来自此项目的真实调用与决定，按最近时间倒序，最多显示 50 条。模型已返回不等于交付或人工批准；旧交付可能没有历史日志。'),
        ...progress.map(r=>h('div',{key:r.role_id,className:'fs-item'},
          h('div',{className:'fs-row'},h(Btn,{className:'sm',onClick:()=>selectRole(r.role_id)},`${r.role_id} ${r.role_name}`),
            h(Badge,{tone:r.current?'ok':'neutral'},statuses[r.status] || r.status || '未核实'),
            r.version!=null && `v${r.version} · ${r.current?'当前有效':'非当前有效交付'}`,
            r.logged ? `生成 ${r.call_count} 次 · 复审 ${r.audit_call_count} 次` : r.version!=null ? '历史交付未记调用' : '无调用记录'),
          r.missing_upstream?.length>0 && h('small',null,'缺少有效上游：'+r.missing_upstream.join('、')),
          r.coverage_issues?.length>0 && h('p',{className:'fs-warn'},r.coverage_issues.join('；')))),
        !events.length && h('p',{className:'fs-muted'},'暂无近期记录。'),
        ...events.map((event,index)=>h('details',{className:'fs-details',key:`event-${event.id ?? index}`},
          h('summary',null,[event.at && formatTime(event.at),event.role_id,kinds[event.kind] || event.kind,statuses[event.status] || event.status,event.version!=null?`v${event.version}`:''].filter(Boolean).join(' · ')),
          event.reason && h('p',null,`依据 / 返工原因：${event.reason}`),
          ...(Array.isArray(event.findings)?event.findings:[]).filter(Boolean).map((issue,i)=>h('p',{className:'fs-warn',key:i},[issue.shot_id,issue.responsible_agent,issue.field,issue.message].filter(Boolean).join(' · '))),
          h(Pre,{value:JSON.stringify({run_id:event.run_id,model:event.model,from_version:event.from_version,field:event.field,batch:event.batch,attempt:event.attempt,source_key:event.source_key,dependencies:event.dependencies,input_hash:event.input_hash,output_hash:event.output_hash,elapsed_ms:event.elapsed_ms,code:event.code},null,2)}))))
    }

    function DeliveryCenter({ studio }) {
      const projectId = studio.project.project_id
      const [state,setState] = useState({roles:[],outputs:{}})
      const [role,setRole] = useState("01")
      const [field,setField] = useState("")
      const [note,setNote] = useState("")
      const [catalog,setCatalog] = useState({cases:[],vendors:[],dimensions:{}})
      const [vendor,setVendor] = useState(studio.project.storyboard_meta?.vendors?.[0] || "")
      const [mode,setMode] = useState(studio.project.storyboard_meta?.modalities?.[0] || "")
      const deliveryKind = "prompt_text"
      const [offset,setOffset] = useState(0)
      const [detail,setDetail] = useState(null)
      const [values,setValues] = useState({})
      const [report,setReport] = useState({})
      const [result,setResult] = useState(null)
      const [busy,setBusy] = useState("")
      const [error,setError] = useState("")
      const out = state.outputs[role]
      const progress=state.role_progress?.find(r=>r.role_id===role)
      const maySubmit=out?.mode==='formal' && ['REVIEW','APPROVED'].includes(out.status) && !out.coverage_issues?.length && !progress?.missing_upstream?.length
      const pickRole=id=>{setRole(id);setField('');setNote('')}
      const profile = catalog.vendors.find(p => p.id === vendor)
      const names = {identity:"人物身份",action:"动作准确性",physics:"动作物理",camera:"镜头语言",performance:"表演情绪",environment:"场景道具",timeline:"时间轴",sound:"声音对白",vendor:"厂商与素材"}
      const call = (action,body={}) => apiCrewRun({project_id:projectId,...body},action)
      const refresh = async (start=offset) => {
        const [roles,records] = await Promise.all([apiCrewState(projectId),call("cases",{offset:start})])
        if (!Array.isArray(roles?.roles) || !roles.outputs) throw new Error("当前服务不支持岗位审批")
        setState(roles)
        if (!Array.isArray(records?.vendors) || !Array.isArray(records?.cases)) throw new Error("当前服务不支持交付评测，请更新 Host 插件")
        setCatalog(records)
        setOffset(start)
      }
      const run = async (label,task) => {
        setBusy(label)
        setError("")
        try { await task() } catch (e) { setError(e.message) } finally { setBusy("") }
      }
      useEffect(() => { run("加载",()=>refresh(0)) },[projectId])
      const decide = action => run("审批",async () => {
        await call("decide",{role_id:role,version:out.version,field,action,reason:note})
        setField("")
        setNote("")
        await refresh()
      })
      const openCase = async id => {
        const data = await call("cases",{case_id:id})
        setDetail(data.cases[0])
        setReport({})
        setValues({})
      }
      const exportPack = review => run(review ? "逐镜复审及导出" : "导出草稿",async () => {
        const saved = await apiCall("film_export_project",{project_id:projectId},{vendor,...(mode ? {modality:mode} : {}),delivery_kind:deliveryKind,review_intent:review})
        setResult(saved)
        await refresh(0)
      })
      const row = (...items) => h("div",{className:"fs-row"},...items)
      const button = (title,fn,disabled=false) => h(Btn,{disabled:Boolean(busy)||disabled,onClick:fn},title)
      const select = (label,value,items,change) => h(Field,{label},h("select",{className:"fs-select",value,disabled:Boolean(busy),onChange:e=>change(e.target.value)},
        items.map(([id,title])=>h("option",{key:id,value:id},title))))
      const input = (key,label) => h(Field,{label},h("textarea",{rows:2,className:"fs-textarea",value:report[key] || "",onChange:e=>setReport({...report,[key]:e.target.value})}))
      const roleOption = r => {
        const record = state.outputs[r.id]
        return [r.id,r.id+" "+r.name+" · "+(record?.status || "未生成")+(record && !record.current && ["APPROVED","LOCKED"].includes(record.status) ? "（已失效）":"")]
      }
      return h(Card,{title:"生产审批与提示词交付",subtitle:"按岗位顺序审核，版本变化后重新确认下游。逐镜复审会调用当前模型，素材不会自动外传。"},
        h(CrewActivity,{state,selectRole:pickRole}),
        row(select("剧组岗位",role,state.roles.map(roleOption),pickRole),
          button("刷新状态",()=>run("刷新",()=>refresh()))),
        h(CrewRoleInline,{key:role+"-"+(out?.version || 0),studio,roleId:role,onSaved:()=>run("刷新",()=>refresh())}),
        out && h("div",{className:"fs-col"},
          h("strong",null,"版本 "+out.version+" · "+(out.mode === "formal" ? "正式流程":"草稿")+" · 审核 "+out.audit_status),
          out.skip_upstream_reason && h("p",null,out.skip_upstream_reason),
          out.data?.production_constraint_audit?.findings?.length>0 && h(Pre,{value:JSON.stringify(out.data.production_constraint_audit.findings,null,2)}),
          (out.coverage_issues || []).map((msg,i)=>h("p",{key:i,className:"fs-warn"},msg)),
          select("审批范围",field,[["","整个岗位产物"],...(out.review_fields || []).map(f=>[f,f+" "+(out.field_decisions?.[f]?.action || "")])],setField),
          field && h(Pre,{value:JSON.stringify(field.split(".").reduce((obj,key)=>obj?.[key],out.data),null,2)}),
          h('p',{className:'fs-muted'},maySubmit?'请核对本版本及上游证据，填写依据并手动批准。字段批准不代表整个岗位通过，最终权限由服务端复核。':'草稿、缺少上游或非待审版本不可批准。请查看岗位进度，必要时退回返工。'),
          out.human_decision && h('p',null,['上次决定',out.human_decision.action,out.human_decision.at && formatTime(out.human_decision.at),out.human_decision.reason].filter(Boolean).join(' · ')),
          h("textarea",{className:"fs-textarea",rows:2,disabled:Boolean(busy),placeholder:"人工核对依据、退回原因或字段修订要求",value:note,onChange:e=>setNote(e.target.value)}),
          row(button("批准",()=>decide("approve"),!maySubmit || !note.trim()),button("锁定",()=>decide("lock"),!maySubmit || !note.trim() || (!field && out.status!=='APPROVED')),button("拒绝",()=>decide("reject"),!note.trim()),
            button("退回返工",()=>decide("rework"),!note.trim()))),
        h("hr"),
        row(select("模型渠道",vendor,[["","按镜头能力推荐"],...catalog.vendors.map(p=>[p.id,`${p.zh || p.en || p.id} · ${p.id}`])],id=>{setVendor(id);setMode("");setResult(null)}),
          select("生成模式",mode,[["","请选择模式或使用镜头已有模式"],...(profile?.modes || []).map(id=>[id,id])],setMode),
          h(Badge,null,"仅提示词文本")),
        profile && h("p",{className:"fs-muted"},[profile.evidence?.documentation,profile.evidence?.verified_at,"模板设计，未做真实生成验证"].filter(Boolean).join(" · ")),
        row(button("导出草稿",()=>exportPack(false)),button("逐镜复审并导出",()=>exportPack(true)),
          button('从岗位记录补导核对包',()=>run('补导',async()=>{
            const preview=await call('preview',{vendor,modality:mode})
            if(!preview?.markdown || !downloadText('crew-review.DRAFT.md',preview.markdown,'text/markdown;charset=utf-8')) throw new Error('核对包下载失败')
          }),!state.outputs['11'])),
        h('p',{className:'fs-muted'},'补导仅取当前项目各岗最新保存记录，列明缺项，不调用模型、不改变审批；不合并其他项目。'),
        busy && h("p",null,busy+"中…"),
        error && h("p",{className:"fs-error"},error),
        result && h("div",{className:"fs-col"},
          h("strong",null,result.status === "raw_export" ? "远程网关仅保存项目快照；请在独立生产或分镜工作台导出提示词包" : result.status === "completed" ? "已导出正式制作包" : "已导出草稿，请处理以下问题"),
          h("p",null,result.files?.prompt_pack_markdown || result.path),h(Pre,{value:JSON.stringify(result.gate,null,2)})),
        h("h3",null,"提示词交付能力评测中心"),
        h("p",{className:"fs-muted"},"生成前记录提示词设计评分。生成后仅记录你提供的真实结果，复测会追加一条记录。"),
        ...catalog.cases.map(item=>h("div",{key:item.case_id,className:"fs-item"},
          row(h("span",null,item.shot_id+" · "+item.vendor+" · "+formatTime(item.created_at)+" · 设计 "+(item.pre_generation?.total ?? "未评")+" · 实测 "+(item.latest_score ?? (item.failure_type ? "失败 · "+(names[item.failure_type] || item.failure_type) : "未评"))),
            button("查看与评分",()=>run("读取",()=>openCase(item.case_id)))))),
        row(button("上一页",()=>run("读取",()=>refresh(offset-40)),offset===0),button("下一页",()=>run("读取",()=>refresh(offset+40)),catalog.cases.length<40)),
        detail && h("div",{className:"fs-col"},
          h("strong",null,detail.shot_id+" · "+detail.vendor),
          h(Pre,{value:detail.prompt || "本镜未通过编译"}),
          ...(detail.rework || []).map((task,i)=>h("div",{key:i,className:"fs-item"},
            row(h("span",null,task.field+" · "+task.reason),button("定位岗位 "+task.responsible_role,()=>{
              setRole(task.responsible_role)
              setField("")
              setNote(task.shot_id+" "+task.field+" "+task.reason)
            })))),
          h("details",null,h("summary",null,"原始分镜、参数、素材、审核和复测记录"),h(Pre,{value:JSON.stringify(detail,null,2)})),
          detail.review==="needs_review" && h("div",{className:"fs-col"},
            input("reason","核实上方待确认项后填写依据"),
            button("确认本镜并保留依据",()=>run("确认",async()=>{
              await call("confirm",{case_id:detail.case_id,reason:report.reason})
              setDetail(null)
              setResult({gate:"已记录。重新逐镜复审并导出时，仅对同一版本生效。"})
            }),!report.reason?.trim())),
          select("实测结果",report.failure_type || "",[["","已生成视频"],["submission","提交失败"],...Object.entries(names).map(([key,title])=>[key,title+"问题"]),["other","其他失败"]],value=>setReport({...report,failure_type:value})),
          input("result","实际视频文件名或平台任务 ID"),input("defects","观察到的缺陷"),input("revised_prompt","本次复测使用的修改版提示词"),
          row(...Object.entries(catalog.dimensions).map(([key,weight])=>h(Field,{key,label:names[key]+" "+weight+"%"},
            h("input",{type:"number",min:0,max:100,className:"fs-input",value:values[key] ?? "",onChange:e=>setValues({...values,[key]:e.target.value})})))),
          button("保存生成后评分",()=>run("保存",async ()=>{
            await call("result",{case_id:detail.case_id,...report,generation_success:!report.failure_type,scores:report.failure_type?{}:Object.fromEntries(Object.entries(values).map(([k,v])=>[k,Number(v)]))})
            await openCase(detail.case_id)
            await refresh()
          }),!detail.prompt || !report.result?.trim() || !report.failure_type && Object.keys(catalog.dimensions).some(key=>!values[key]?.trim()))))
    }

    function ProjectsSection({ studio }) {
      const { t, projects, selectedId, chooseProject } = studio
      const history = h(Card, {
        title: t("projects.history"),
        subtitle: t("projects.historyHint"),
        actions: h(Btn, { variant: "primary", onClick: () => chooseProject(null) }, t("projects.new")),
      },
      projects.length === 0
        ? h(Empty, null, t("projects.empty"))
        : h("div", { className: "fs-col" }, projects.map((item) => h("div", { key: item.project_id, className: "fs-item" },
          h("div", { className: "fs-row fs-row-between" },
            h("strong", null, item.name || item.project_id),
            h(Btn, {
              className: "sm",
              variant: item.project_id === selectedId ? "primary" : undefined,
              onClick: () => chooseProject(item.project_id),
            }, item.project_id === selectedId ? t("projects.current") : t("projects.open"))),
          item.brief ? h("p", { className: "fs-item-text" }, clip(item.brief, 120)) : null,
          h("span", { className: "fs-muted" }, `${t("updatedAt")}: ${formatTime(item.updated_at)}`)))))
      return h("div", { className: "fs-wrap" },
        h(WorkflowGuide, { studio }),
        h(AiWriterCard, { studio, onDone: "screenplay" }),
        studio.project ? h('section',{ref:studio.crewAnchor,tabIndex:-1,'aria-label':t('tab.crew')},h(DeliveryCenter,{studio,key:studio.project.project_id})) : null,
        history)
    }

    function LegacyProjectsSection({ studio }) {
      const { t, project, projects, selectedId, chooseProject, request, busy, refresh } = studio
      const [name, setName] = useState("")
      const [brief, setBrief] = useState("")
      const [skipStage, setSkipStage] = useState("")
      const [skipReason, setSkipReason] = useState("")
      const [kind, setKind] = useState("video")
      const [uploading, setUploading] = useState(false)
      const [showSkip, setShowSkip] = useState(false)
      const fileRef = useRef(null)
      const [revisions, setRevisions] = useState([])
      const [revisionLoading, setRevisionLoading] = useState(false)
      const [confirmRevision, setConfirmRevision] = useState(null)
      const [migrationPreview, setMigrationPreview] = useState(null)
      const [migrationJson, setMigrationJson] = useState("")
      const [migrationBusy, setMigrationBusy] = useState(false)
      const projectId = project ? project.project_id : ""
      useEffect(() => {
        setMigrationPreview(null)
        setMigrationJson("")
      }, [projectId])
      useEffect(() => {
        let cancelled = false
        if (!projectId) {
          setRevisions([])
          return undefined
        }
        setRevisionLoading(true)
        apiCall("film_list_revisions", { project_id: projectId })
          .then((result) => {
            if (!cancelled) setRevisions(Array.isArray(result && result.revisions) ? result.revisions : [])
          })
          .catch(() => {
            if (!cancelled) setRevisions([])
          })
          .finally(() => {
            if (!cancelled) setRevisionLoading(false)
          })
        return () => { cancelled = true }
      }, [projectId])

      const createProject = async () => {
        if (!name.trim()) return
        const result = await request("create-project", "film_create_project", {}, { name: name.trim(), brief: brief.trim() }, t("projects.created"))
        if (!result.ok) return
        setName("")
        setBrief("")
        if (result.result && result.result.project_id) chooseProject(result.result.project_id)
        else await refresh({ silent: true })
      }

      const upload = async () => {
        const file = fileRef.current && fileRef.current.files ? fileRef.current.files[0] : null
        if (!file || !project) return
        setUploading(true)
        try {
          await uploadFile(project.project_id, kind, file)
          studio.notify("ok", t("projects.uploaded"))
          if (fileRef.current) fileRef.current.value = ""
          await refresh({ silent: true })
        } catch (error) {
          studio.notify("error", error.message)
        } finally {
          setUploading(false)
        }
      }

      const exportProject = async () => {
        const result = await request("export-project", "film_export_project", { project_id: project.project_id }, {}, t("projects.exported"))
        if (result.ok) await refresh({ silent: true })
      }

      const skip = async () => {
        if (!skipStage.trim() || !skipReason.trim()) return
        const result = await request("skip-stage", "film_skip_stage", { project_id: project.project_id }, { stage: skipStage.trim(), reason: skipReason.trim() }, t("projects.skippedDone"))
        if (result.ok) {
          setSkipStage("")
          setSkipReason("")
          setShowSkip(false)
          await refresh({ silent: true })
        }
      }

      const restoreRevision = async (item) => {
        if (confirmRevision !== item.revision) {
          setConfirmRevision(item.revision)
          return
        }
        const result = await request("restore-revision", "film_restore_revision",
          { project_id: project.project_id, revision: item.revision }, {}, t("revisions.restored"))
        if (result.ok) {
          setConfirmRevision(null)
          await refresh({ silent: true })
        }
      }

      const previewLegacyMigration = async () => {
        if (!projectId) return
        setMigrationBusy(true)
        try {
          const result = await apiMigration({ action: "preview", project_id: projectId })
          setMigrationPreview(result)
          setMigrationJson(JSON.stringify(result.preview || {}, null, 2))
          if (result.preview?.complete) studio.notify("ok", "该项目已完成结构化迁移。")
        } catch (error) {
          studio.notify("error", error.message)
        } finally {
          setMigrationBusy(false)
        }
      }

      const applyLegacyMigration = async () => {
        if (!projectId || !migrationPreview) return
        let review
        try { review = JSON.parse(migrationJson) } catch { studio.notify("error", "迁移 JSON 格式无效，请修正后再确认。"); return }
        setMigrationBusy(true)
        try {
          const result = await apiMigration({ action: "apply", project_id: projectId,
            revision: migrationPreview.revision, review })
          studio.notify("ok", result?.migration?.pending ? "迁移草稿已保存，仍需核对并再次确认。" : "旧项目迁移已完成。")
          setMigrationPreview(null)
          setMigrationJson("")
          await refresh({ silent: true })
        } catch (error) {
          studio.notify("error", error.message)
          if (["REVISION_CONFLICT", "revision_conflict"].includes(error.code)) setMigrationPreview(null)
        } finally {
          setMigrationBusy(false)
        }
      }

      const stageOrder = ["created", "analysis_imported", "screenplay", "storyboard", "exported"]
      const currentStage = project ? String(project.stage || "created") : ""
      const stageIndex = Math.max(0, stageOrder.indexOf(currentStage))
      const counts = project
        ? {
          reports: (project.analysis_reports || []).length,
          screenplays: (project.screenplays || []).length,
          storyboards: (project.storyboards || []).length,
          shots: (project.shots || []).length,
          characters: (project.characters || []).length,
          locations: (project.locations || []).length,
        }
        : null

      const stageChips = stageOrder.map((stage, index) => h("span", {
        key: stage,
        className: "fs-stage",
        "data-state": index < stageIndex ? "done" : index === stageIndex ? "current" : "todo",
      }, stage))

      const countsRow = counts
        ? [
          h(Stat, { key: "reports", label: t("projects.reports"), value: counts.reports }),
          h(Stat, { key: "screenplays", label: t("projects.screenplays"), value: counts.screenplays }),
          h(Stat, { key: "storyboards", label: t("projects.storyboards"), value: counts.storyboards }),
          h(Stat, { key: "shots", label: t("projects.shots"), value: counts.shots }),
          h(Stat, { key: "characters", label: t("projects.characters"), value: counts.characters }),
          h(Stat, { key: "locations", label: t("projects.locations"), value: counts.locations }),
        ]
        : []

      const newProjectCard = h(Card, {
        title: t("projects.new"),
        actions: h(Btn, {
          variant: "primary",
          disabled: busy === "create-project" || !name.trim(),
          onClick: createProject,
        }, busy === "create-project" ? t("projects.creating") : t("projects.create")),
      },
      h("div", { className: "fs-form-grid" },
        h(Field, { label: t("name") },
          h("input", {
            className: "fs-input",
            value: name,
            placeholder: t("projects.namePlaceholder"),
            onChange: (event) => setName(event.target.value),
          })),
        h(Field, { label: t("description") },
          h("input", {
            className: "fs-input",
            value: brief,
            placeholder: t("projects.briefPlaceholder"),
            onChange: (event) => setBrief(event.target.value),
          }))))

      const projectsCard = h(Card, {
        title: t("projects"),
        subtitle: projects.length ? null : t("projects.empty"),
      },
      h("div", { className: "fs-grid" }, projects.map((item) => h("button", {
        key: item.project_id,
        type: "button",
        className: "fs-proj",
        "data-active": item.project_id === selectedId,
        onClick: () => chooseProject(item.project_id),
      },
      h("strong", null, item.name || item.project_id),
      h("span", { className: "fs-mono" }, item.project_id),
      h("span", { className: "fs-row" },
        h(Badge, { tone: "neutral" }, item.stage || "created"),
        item.brief ? h("span", { className: "fs-item-text" }, clip(item.brief, 60)) : null)))))

      const summaryCard = project
        ? h(Card, {
          title: t("projects.selected"),
          actions: h("div", { className: "fs-row" },
            h(Btn, { disabled: busy === "export-project", onClick: exportProject },
              busy === "export-project" ? t("saving") : t("projects.export")),
            h(Btn, { onClick: () => setShowSkip((value) => !value) }, t("projects.skip")),
            h(Btn, { onClick: () => refresh() }, t("refresh"))),
        },
        h("div", { className: "fs-col" },
          h("div", { className: "fs-row fs-row-between" },
            h("h3", { className: "fs-project-name" }, project.name),
            h("span", { className: "fs-mono" }, project.project_id)),
          project.brief ? h("p", { className: "fs-item-text" }, project.brief) : null,
          h("span", { className: "fs-muted" }, `${t("updatedAt")}: ${formatTime(project.updated_at)}`),
          h("span", { className: "fs-section-label" }, t("projects.stageLine")),
          h("div", { className: "fs-stages" }, stageChips),
          h("div", { className: "fs-stats" }, countsRow)))
        : null

      const migrationCard = project
        ? h(Card, { title: "旧项目结构化迁移", subtitle: "将旧版起落状态、资产引用和剧情事件整理为可审核草稿。请核对 JSON 后确认；迁移不会自动批准推测内容。",
          actions: h(Btn, { disabled: migrationBusy, onClick: previewLegacyMigration }, migrationBusy ? "处理中…" : "预览迁移") },
          migrationPreview ? h("div", { className: "fs-col" },
            h("p", { className: "fs-muted" }, migrationPreview.preview?.complete ? "该项目已有完成记录。" : `基于项目修订 ${migrationPreview.revision} 生成预览。资产 ${migrationPreview.preview?.assets?.length || 0} 项，状态 ${migrationPreview.preview?.states?.length || 0} 镜，事件 ${migrationPreview.preview?.visual_events?.length || 0} 项。${migrationPreview.preview?.pending ? "上次迁移仍有待补信息，请继续完善。" : ""}`),
            !migrationPreview.preview?.complete ? h("textarea", { className: "fs-textarea", rows: 16, value: migrationJson,
              "aria-label": "迁移预览 JSON", onChange: event => setMigrationJson(event.target.value) }) : null,
            !migrationPreview.preview?.complete ? h("div", { className: "fs-row fs-row-end" },
              h(Btn, { disabled: migrationBusy, onClick: previewLegacyMigration }, "重新预览"),
              h(Btn, { variant: "primary", disabled: migrationBusy || !migrationJson.trim(), onClick: applyLegacyMigration }, migrationBusy ? "保存中…" : "确认迁移")) : null)
            : h("p", { className: "fs-muted" }, "迁移前先生成预览，确认所有解析出的状态和资产。"))
        : null

      const skipCard = project && showSkip
        ? h(Card, { title: t("projects.skip") },
          h("div", { className: "fs-form-grid" },
            h(Field, { label: t("projects.skipStage") },
              h("input", { className: "fs-input", value: skipStage, onChange: (event) => setSkipStage(event.target.value) })),
            h(Field, { label: t("projects.skipReason") },
              h("input", { className: "fs-input", value: skipReason, onChange: (event) => setSkipReason(event.target.value) })),
            h("div", { className: "fs-row fs-row-end" },
              h(Btn, {
                variant: "primary",
                disabled: busy === "skip-stage" || !skipReason.trim(),
                onClick: skip,
              }, t("projects.skipDo")))))
        : null

      const assetRows = project ? project.assets || [] : []
      const assetsCard = project
        ? h(Card, {
          title: t("projects.assets"),
          subtitle: t("projects.uploadHint"),
          actions: h(Btn, { variant: "primary", disabled: uploading, onClick: upload },
            uploading ? t("projects.uploading") : t("projects.uploadDo")),
        },
        h("div", { className: "fs-form-grid" },
          h(Field, { label: t("projects.uploadKind") },
            h("select", { className: "fs-select", value: kind, onChange: (event) => setKind(event.target.value) },
              ["image", "audio", "document"].map((value) => h("option", { key: value, value }, value)))),
          h(Field, { label: t("projects.uploadChoose") },
            h("input", { className: "fs-input", type: "file", ref: fileRef }))),
        assetRows.length === 0
          ? h(Empty, null, t("projects.assetsEmpty"))
          : h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
            h("thead", null, h("tr", null,
              h("th", null, t("kind")),
              h("th", null, t("path")),
              h("th", null, t("size")),
              h("th", null, t("created")),
              h("th", null, t("actions")))),
            h("tbody", null, assetRows.map((asset) => h("tr", { key: asset.asset_id },
              h("td", null, h(Badge, { tone: "neutral" }, asset.kind)),
              h("td", { className: "fs-path" }, asset.path),
              h("td", null, formatBytes(asset.bytes)),
              h("td", null, formatTime(asset.created_at)),
              h("td", null, null)))))))
        : null

      const skippedList = project && (project.skipped_stages || []).length
        ? h("div", { className: "fs-col" },
          h("span", { className: "fs-section-label" }, t("projects.skipped")),
          h("ul", { className: "fs-list" }, project.skipped_stages.map((entry, index) => h("li", { key: index },
            h("code", { className: "fs-code-inline" }, entry.stage),
            ` ${entry.reason}`))))
        : null

      const exportList = project && (project.exports || []).length
        ? h("div", { className: "fs-col" },
          h("span", { className: "fs-section-label" }, t("projects.exports")),
          h("ul", { className: "fs-list" }, project.exports.map((entry) => h("li", { key: entry.export_id },
            h("span", { className: "fs-path" }, entry.path),
            ` · ${entry.status}`))))
        : null

      const eventList = project && (project.events || []).length
        ? h("div", { className: "fs-col" },
          h("span", { className: "fs-section-label" }, t("projects.events")),
          h("ul", { className: "fs-list" }, project.events.slice(-8).reverse().map((event, index) => h("li", { key: index },
            h("span", { className: "fs-mono" }, formatTime(event.at)),
            " ",
            h("code", { className: "fs-code-inline" }, event.event)))))
        : null

      const metricsCard = project
        ? h(Card, { title: t("projects.metrics") },
          h("div", { className: "fs-stats" }, countsRow.slice(0, 4)),
          skippedList,
          exportList,
          eventList)
        : null

      const revisionsCard = project
        ? h(Card, { title: t("revisions.title"), subtitle: t("revisions.hint") },
          revisionLoading
            ? h("p", { className: "fs-muted" }, t("revisions.loading"))
            : revisions.length === 0
              ? h(Empty, null, t("revisions.empty"))
              : h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
                h("thead", null, h("tr", null,
                  h("th", null, t("revisions.revision")),
                  h("th", null, t("revisions.event")),
                  h("th", null, t("revisions.at")),
                  h("th", null, t("revisions.counts")),
                  h("th", null, t("actions")))),
                h("tbody", null, revisions.slice().reverse().map((item) => {
                  const counts = item.counts || {}
                  return h("tr", { key: item.revision },
                    h("td", null, item.revision),
                    h("td", null, h("code", { className: "fs-code-inline" }, item.event)),
                    h("td", null, formatTime(item.at)),
                    h("td", null, `${t("projects.assets")} ${counts.assets || 0} · ${t("projects.shots")} ${counts.shots || 0} · ${t("projects.screenplays")} ${counts.screenplays || 0} · ${t("projects.reports")} ${counts.reports || 0}`),
                    h("td", null, h(Btn, {
                      className: "fs-btn sm",
                      disabled: busy === "restore-revision",
                      onClick: () => { void restoreRevision(item) },
                    }, confirmRevision === item.revision ? t("revisions.confirm") : t("revisions.restore"))))
                })))))
        : null

      return h("div", { className: "fs-wrap" },
        h(AiWriterCard, { studio, onDone: "screenplay" }),
        h(QuickStartCard, { studio, onDone: "ai" }),
        newProjectCard,
        projectsCard,
        summaryCard,
        migrationCard,
        skipCard,
        assetsCard,
        revisionsCard,
        metricsCard)
    }

    /**
     * The review-gated screenplay decomposition. It is the single place that
     * starts the breakdown, resumes a Host job and writes the result back.
     */
    function DecomposePanel({ studio, onSaved }) {
      const { t, project, request, busy, modelSettings, modelCatalog, updateModelSettings, notify, goTab } = studio
      const latest = latestScreenplay(project)
      const approved = isScreenplayApproved(project, latest)
      const existing = latestBreakdownReport(project)
      const decompModel = modelSettings.decompose || modelSettings.optimize || null
      const decomposeOptions = allModelOptions(modelCatalog)
      const [decompScript, setDecompScript] = useState(latest ? latest.body || "" : "")
      const [decompJob, setDecompJob] = useState(null)
      const [decompRunning, setDecompRunning] = useState(false)
      const [decompProgress, setDecompProgress] = useState(null)
      const [decompError, setDecompError] = useState("")
      const [decompResult, setDecompResult] = useState(null)
      const [decompRechecking, setDecompRechecking] = useState(false)
      const [decompSaved, setDecompSaved] = useState(false)
      const autoDecompRef = useRef("")
      const [decompRules, setDecompRules] = useState(null)
      const [decompGenre, setDecompGenre] = useState("")
      const [decompStyle, setDecompStyle] = useState("")
      const [decompShotDuration, setDecompShotDuration] = useState("auto")
      const [decompAspect, setDecompAspect] = useState("16:9")
      const [decompAudio, setDecompAudio] = useState("native_sync")
      const [decompVendor, setDecompVendor] = useState("")
      const [decompModality, setDecompModality] = useState("ref_video")
      const decompTarget = promptProfile(decompRules, decompVendor, decompModality)
      const projectId = project ? project.project_id : ""
      const loadedKey = useRef("")

      useEffect(() => {
        let cancelled = false
        apiStoryboardBootstrap().then((payload) => {
          if (cancelled) return
          const nextRules = payload && payload.rules ? payload.rules : null
          setDecompRules(nextRules)
          const stored = loadWorkbenchMeta()
          setDecompGenre((current) => current || preferredRuleId(nextRules?.genres, DEFAULT_GENRE_KEY))
          setDecompStyle((current) => current || preferredRuleId(nextRules?.styles, DEFAULT_STYLE_KEY))
          setDecompShotDuration((current) => current !== "auto" ? current : (stored.duration_budget || "auto"))
          setDecompAspect((current) => stored.aspect_ratio || current)
          setDecompAudio((current) => stored.audio_mode || current)
          const target = promptProfile(nextRules, stored.vendors?.[0], stored.modalities?.[0])
          setDecompVendor(target.profile?.id || "")
          setDecompModality(target.modality)
        }).catch(() => { if (!cancelled) setDecompRules(null) })
        return () => { cancelled = true }
      }, [])

      useEffect(() => {
        if (!decompRules) return
        saveWorkbenchMeta({
          settingsProjectId: projectId,
          genres: decompGenre ? [decompGenre] : [],
          style: decompStyle,
          duration_budget: decompShotDuration,
          duration_max: null,
          delivery_kind: "prompt_text",
          aspect_ratio: decompAspect,
          audio_mode: decompAudio,
          vendors: decompVendor ? [decompVendor] : [],
          modalities: decompModality ? [decompModality] : [],
        })
      }, [projectId, decompRules, decompGenre, decompStyle, decompShotDuration, decompAspect, decompAudio, decompVendor, decompModality])

      // Prefill from the latest version; the approved body is the canonical input.
      useEffect(() => {
        const key = `${projectId}:${latest ? `${latest.screenplay_id}:${latest.version}` : ""}`
        if (loadedKey.current === key) return
        loadedKey.current = key
        if (latest) setDecompScript(latest.body || "")
      }, [projectId, latest && latest.screenplay_id, latest && latest.version])

      // A background job belongs to one project; switching projects must not
      // leave the previous project's spinner or result on screen.
      useEffect(() => {
        setDecompJob(null)
        setDecompRunning(false)
        setDecompProgress(null)
        setDecompError("")
        setDecompResult(null)
        setDecompSaved(false)
        autoDecompRef.current = ""
      }, [projectId])

      useEffect(() => {
        const record = loadDecomposeJobRecord()
        if (!record || !projectId || record.projectId !== projectId) return undefined
        let cancelled = false
        ;(async () => {
          try {
            const state = await getAiJob(record.id)
            if (cancelled) return
            if (state.status === "running") {
              setDecompRunning(true)
              setDecompProgress(state.progress || null)
              setDecompJob(record.id)
            } else if (state.status === "done") {
              setDecompResult(state.result)
              setDecompRunning(false)
              setDecompProgress(null)
            } else {
              setDecompError(state.error?.message || t("ai.failed"))
              clearDecomposeJobRecord()
            }
          } catch {
            setDecompError(t("extract.jobInterrupted"))
            setDecompRunning(false)
            setDecompProgress(null)
            clearDecomposeJobRecord()
          }
        })()
        return () => { cancelled = true }
      }, [projectId])

      useEffect(() => {
        if (!decompJob) return undefined
        let cancelled = false
        let timer = null
        const tick = async () => {
          try {
            const state = await getAiJob(decompJob)
            if (cancelled) return
            if (state.status === "running") {
              setDecompProgress(state.progress || null)
              timer = setTimeout(tick, 1500)
              return
            }
            if (state.status === "done") {
              setDecompResult(state.result)
              setDecompSaved(false)
              setDecompProgress(null)
            } else {
              setDecompError(state.error?.message || t("ai.failed"))
              setDecompProgress(null)
              clearDecomposeJobRecord()
            }
            setDecompRunning(false)
            setDecompJob(null)
          } catch (error) {
            if (cancelled) return
            setDecompError(/not found|JOB_NOT_FOUND/i.test(String(error.message)) ? t("extract.jobInterrupted") : error.message)
            setDecompProgress(null)
            setDecompRunning(false)
            setDecompJob(null)
            clearDecomposeJobRecord()
          }
        }
        tick()
        return () => {
          cancelled = true
          if (timer) clearTimeout(timer)
        }
      }, [decompJob])

      const startDecompose = async () => {
        if (!approved) {
          notify("error", t("extract.gate"))
          return
        }
        const body = (decompScript.trim() || (latest && latest.body) || "").trim()
        if (!body) {
          notify("error", t("extract.needScreenplay"))
          return
        }
        if (!decompModel) {
          notify("error", t("analysis.noModel"))
          return
        }
        setDecompRunning(true)
        setDecompProgress(null)
        setDecompError("")
        setDecompResult(null)
        setDecompSaved(false)
        autoDecompRef.current = ""
        try {
          const started = await startAiJob("decompose", {
            title: (latest && latest.title) || (project && project.name) || "",
            body,
            genres: decompGenre ? [decompGenre] : [],
            style: decompStyle || "",
            duration_budget: decompShotDuration || "auto",
            vendors: decompVendor ? [decompVendor] : [],
            modalities: decompModality ? [decompModality] : [],
            aspect_ratio: decompAspect,
            audio_mode: decompAudio,
            delivery_kind: "prompt_text",
            world_defaults: projectWorld(project),
            costumes: project?.costumes || [],
            model: decompModel,
            projectId,
            resume: true,
          })
          saveDecomposeJobRecord({ id: started.job_id, projectId })
          setDecompJob(started.job_id)
        } catch (error) {
          setDecompRunning(false)
          setDecompError(error.message)
        }
      }

      const recheckCoverage = async () => {
        if (!decompResult) return
        setDecompRechecking(true)
        try {
          const response = await fetch("/film-studio/ai/coverage", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ document: decompResult }),
          })
          const envelope = await readEnvelope(response)
          if (!response.ok || !envelope || envelope.ok !== true) {
            throw new Error(envelope?.error?.message || t("ai.failed"))
          }
          setDecompResult(envelope.result.document)
          notify("ok", t("extract.coverageRechecked"))
        } catch (failure) {
          notify("error", failure.message)
        } finally {
          setDecompRechecking(false)
        }
      }

      const persistDecomposition = async (payload, auto = false) => {
        if (!payload) return false
        if (payload.coverage && payload.coverage.ok === false) {
          if (!auto) notify("error", t("extract.coverageBlocked"))
          return false
        }
        const version = latest ? latest.version : undefined
        const analysisVersion = (project?.analysis_reports?.length || 0) + 1
        const source = { ...(payload.source || {}), kind: "screenplay", screenplay_version: version }
        const result = await request(auto ? "auto-import-decomposition" : "import-decomposition", "film_import_analysis",
          { project_id: projectId },
          {
            ...payload,
            project_id: projectId,
            screenplay_version: version,
            analysis_version: analysisVersion,
            status: "draft",
            source,
          },
          auto ? t("extract.autosaved") : t("extract.written"))
        if (!result.ok) return false
        clearDecomposeJobRecord()
        setDecompSaved(true)
        await studio.refresh({ silent: true })
        if (onSaved) onSaved()
        return true
      }

      const writeDecomposition = async () => {
        if (!decompResult) return
        await persistDecomposition(decompResult, false)
      }

      // A finished breakdown is a project asset, not component state. Save it
      // immediately (draft version) so leaving the studio cannot lose it.
      useEffect(() => {
        if (!decompResult || !projectId) return
        const key = `${decompResult.analysis?.model || ""}:${decompResult.shots?.length || 0}:${decompResult.dialogues?.length || 0}:${decompResult.coverage?.ok}`
        if (autoDecompRef.current === key) return
        autoDecompRef.current = key
        void persistDecomposition(decompResult, true)
      }, [decompResult, projectId])

      // A saved breakdown is shown as text on re-entry; a fresh job result
      // takes precedence until the page is remounted.
      const shown = decompResult || existing || null
      const shownSaved = decompSaved || (!decompResult && Boolean(existing))
      const resultShots = shown && Array.isArray(shown.shots) ? shown.shots : []
      const resultDialogues = shown && Array.isArray(shown.dialogues) ? shown.dialogues : []
      const resultCharacters = shown && Array.isArray(shown.characters) ? shown.characters : []
      const resultItems = shown && Array.isArray(shown.items || shown.props) ? (shown.items || shown.props) : []
      const resultScenes = shown && Array.isArray(shown.scenes) ? shown.scenes : []
      const resultScript = shown && shown.screenplay && typeof shown.screenplay.body === "string" ? shown.screenplay.body : ""
      const coverage = shown && shown.coverage && typeof shown.coverage === "object" ? shown.coverage : null
      const hasText = Boolean(resultScript || resultDialogues.length || resultCharacters.length || resultItems.length || resultScenes.length || resultShots.length)
      const blocked = !latest || !approved
      const selectedGenreLabel = (decompRules?.genres || []).find((item) => item.id === decompGenre)?.zh || "—"
      const selectedStyleLabel = (decompRules?.styles || []).find((item) => item.id === decompStyle)?.zh || "—"
      const selectedDurationLabel = (decompRules?.durations || []).find((item) => item.id === decompShotDuration)?.zh || "按需自动"
      const decompPercent = decompProgress && decompProgress.total
        ? Math.max(0, Math.min(100, Math.round((decompProgress.index || 0) / decompProgress.total * 100)))
        : 0
      const listSection = (title, items, descriptionKey = "description") => items.length === 0
        ? null
        : h("div", { className: "fs-col" },
          h("span", { className: "fs-section-label" }, `${title} · ${items.length}`),
          h("div", { className: "fs-grid" }, items.map((item, index) => h("article", {
            key: item.id || `${title}-${index}`,
            className: "fs-item",
          },
          h("strong", null, item.name || item.id || `${title} ${index + 1}`),
          (item.ethnicity || item.cultural_style)
            ? h("div", { className: "fs-row" },
              item.ethnicity ? h(Badge, { tone: "neutral" }, `${t("cast.ethnicity")}: ${item.ethnicity}`) : null,
              item.cultural_style ? h(Badge, { tone: "neutral" }, `${t("cast.culturalStyle")}: ${item.cultural_style}`) : null)
            : null,
          item[descriptionKey] ? h("p", { className: "fs-item-text" }, item[descriptionKey]) : null))))

      return h(Card, {
        title: t("extract.title"),
        subtitle: t("extract.hint"),
        actions: h("div", { className: "fs-row" },
          latest
            ? h(Badge, { tone: approved ? "ok" : "warn" }, approved ? t("extract.approved") : t("review.waiting"))
            : null,
          approved
            ? h(Btn, {
              variant: "primary",
              disabled: decompRunning || !decompModel,
              onClick: startDecompose,
            }, decompRunning
              ? t("extract.running")
              : (existing || shown) ? t("extract.rerun") : t("extract.run"))
            : null),
      },
      h("div", { className: "fs-col" },
        h("span", { className: "fs-muted" }, latest
          ? `${t("screenplay.version", { version: latest.version })} · ${latest.title}`
          : t("extract.needScreenplay")),
        blocked ? h("p", { className: "fs-error" }, t("extract.gate")) : null,
        h("p", { className: "fs-muted" }, t("extract.selectionSummary", {
          duration: selectedDurationLabel,
          genre: selectedGenreLabel,
          style: selectedStyleLabel,
        })),
        h(Field, { label: t("ai.step.decompose") },
          h("select", {
            className: "fs-select",
            value: modelSettings.decompose ? selectionKey(modelSettings.decompose) : (decomposeOptions[0] ? decomposeOptions[0].key : ""),
            onChange: (event) => {
              const option = decomposeOptions.find((item) => item.key === event.target.value)
              updateModelSettings({ decompose: option ? option.selection : null })
            },
          }, decomposeOptions.length === 0
            ? h("option", { value: "" }, t("ai.noModels"))
            : decomposeOptions.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
        h("div", { className: "fs-form-grid" },
          h(Field, { label: t("extract.shotDuration"), hint: t("extract.shotDurationHint") },
            h("select", {
              className: "fs-select",
              value: decompShotDuration,
              onChange: (event) => setDecompShotDuration(event.target.value),
            }, (decompRules?.durations || [
              { id: "auto", zh: "按需自动" },
              { id: "2-3s", zh: "2-3 秒" },
              { id: "3-5s", zh: "3-5 秒" },
              { id: "6-8s", zh: "6-8 秒" },
              { id: "8-10s+", zh: "8-10 秒+" },
            ]).map((item) => h("option", { key: item.id, value: item.id }, item.zh)))),
          h(Field, { label: t("extract.genre") },
            h("select", {
              className: "fs-select",
              value: decompGenre,
              onChange: (event) => setDecompGenre(event.target.value),
            }, (decompRules?.genres || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh)))),
          h(Field, { label: t("extract.style") },
            h("select", {
              className: "fs-select",
              value: decompStyle,
              onChange: (event) => setDecompStyle(event.target.value),
            }, (decompRules?.styles || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh)))),
          h(Field, { label: t("workbench.aspect") },
            h("select", {
              className: "fs-select",
              value: decompAspect,
              onChange: (event) => setDecompAspect(event.target.value),
            }, (decompRules?.aspects || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh || item.id)))),
          h(Field, { label: t("workbench.audio"), hint: decompTarget.profile?.supports_audio === false ? "此模型不支持原生语音；有台词请换模型或明确选后配。" : "" },
            h("select", {
              className: "fs-select",
              value: decompAudio,
              onChange: (event) => setDecompAudio(event.target.value),
            }, (decompRules?.audioModes || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh || item.id)))),
          h(Field, { label: t("workbench.vendors"), hint: decompTarget.seconds ? `${decompTarget.seconds} s` : "" },
            h("select", {
              className: "fs-select",
              value: decompVendor,
              onChange: (event) => {
                const target = promptProfile(decompRules, event.target.value, decompModality)
                setDecompVendor(event.target.value)
                setDecompModality(target.modality)
              },
            }, (decompRules?.vendors || []).map((item) => h("option", { key: item.id, value: item.id }, `${item.zh || item.en} · ${item.id}`)))),
          h(Field, { label: t("workbench.modalities") },
            h("select", {
              className: "fs-select",
              value: decompModality,
              onChange: (event) => setDecompModality(event.target.value),
            }, decompTarget.modes.map((item) => h("option", { key: item.id, value: item.id }, item.zh || item.id))))),
        latest
          ? h(Field, { label: t("analysis.decompScript"), hint: approved ? t("extract.readonly") : null },
            h("textarea", {
              className: "fs-textarea fs-code",
              rows: 8,
              value: decompScript,
              readOnly: approved,
              onChange: (event) => setDecompScript(event.target.value),
            }))
          : null,
        decompRunning
          ? h("div", { className: "fs-col" },
            h("p", { className: "fs-muted" }, decompProgress?.message || t("extract.chunkHint")),
            decompProgress
              ? h("div", { className: "fs-progress", role: "progressbar", "aria-valuenow": decompPercent, "aria-valuemin": 0, "aria-valuemax": 100 },
                h("span", { style: { width: `${decompPercent}%` } }))
              : null)
          : null,
        decompError ? h("p", { className: "fs-error" }, decompError) : null,
        shown
          ? h("div", { className: "fs-col" },
            h("span", { className: "fs-section-label" }, t("extract.result")),
            shown.analysis && shown.analysis.summary
              ? h("p", { className: "fs-item-text" }, shown.analysis.summary)
              : null,
            h("div", { className: "fs-stats" },
              h(Stat, { label: t("extract.dialogues"), value: resultDialogues.length }),
              h(Stat, { label: t("projects.characters"), value: resultCharacters.length }),
              coverage
                ? h(Stat, {
                  label: t("extract.coverage"),
                  value: coverage.ok ? `${coverage.dialogue_covered}/${coverage.dialogue_total}` : `! ${coverage.dialogue_covered}/${coverage.dialogue_total}`,
                })
                : null,
              h(Stat, { label: t("extract.items"), value: resultItems.length }),
              h(Stat, { label: t("extract.scenes"), value: resultScenes.length }),
              h(Stat, { label: t("extract.shots"), value: resultShots.length })),
            coverage
              ? h("div", { className: "fs-col" },
                h("p", { className: coverage.ok ? "fs-muted" : "fs-error" },
                  coverage.ok ? t("extract.coverageOk") : t("extract.coverageFail")),
                h("p", { className: "fs-muted" }, t("extract.coverageDetail", {
                  anchored: coverage.anchored_shots,
                  shots: coverage.shots_total,
                  visual: coverage.visual_fill_count,
                })),
                coverage.missing_dialogue && coverage.missing_dialogue.length
                  ? h("p", { className: "fs-error" }, `${t("extract.missingDialogue")}: ${coverage.missing_dialogue.slice(0, 8).join(" / ")}`)
                  : null,
                coverage.repaired_count > 0
                  ? h("p", { className: "fs-warn" }, t("extract.coverageRepaired", { count: coverage.repaired_count }))
                  : null,
                coverage.unanchored_shots && coverage.unanchored_shots.length
                  ? h("p", { className: "fs-error" }, `${t("extract.unanchoredShots")}: ${coverage.unanchored_shots.join("、")}`)
                  : null,
                coverage.scenes_missing_anchor && coverage.scenes_missing_anchor.length
                  ? h("p", { className: "fs-error" }, `${t("extract.openingAnchorMissing")}: ${coverage.scenes_missing_anchor.join("、")}`)
                  : null,
                !coverage.ok
                  ? h("div", { className: "fs-row" },
                    h(Btn, {
                      disabled: decompRechecking,
                      onClick: recheckCoverage,
                    }, decompRechecking ? t("extract.coverageRechecking") : t("extract.coverageRecheck")))
                  : null)
              : null,
            hasText ? null : h("p", { className: "fs-error" }, t("extract.noText")),
            resultScript
              ? h("div", { className: "fs-col" },
                h("span", { className: "fs-section-label" }, t("extract.script")),
                h(Pre, { value: resultScript }))
              : null,
            resultDialogues.length
              ? h("div", { className: "fs-col" },
                h("span", { className: "fs-section-label" }, `${t("extract.dialogueList")} · ${resultDialogues.length}`),
                h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
                  h("thead", null, h("tr", null,
                    h("th", null, t("dialogue.time")),
                    h("th", null, t("dialogue.speaker")),
                    h("th", null, t("dialogue.text")))),
                  h("tbody", null, resultDialogues.map((item, index) => h("tr", { key: `${item.at || ""}-${index}` },
                    h("td", { className: "fs-mono" }, item.at || "—"),
                    h("td", null, item.speaker || "—"),
                    h("td", { className: "fs-cell-text" }, item.text || "")))))))
              : null,
            listSection(t("extract.characterList"), resultCharacters),
            listSection(t("extract.itemList"), resultItems),
            listSection(t("extract.sceneList"), resultScenes),
            resultShots.length
              ? h("div", { className: "fs-col" },
                h("span", { className: "fs-section-label" }, `${t("extract.shotList")} · ${resultShots.length}`),
                h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
                  h("thead", null, h("tr", null,
                    h("th", null, t("analysis.shotName")),
                    h("th", null, t("analysis.shotTime")),
                    h("th", null, t("analysis.shotSize")),
                    h("th", null, t("analysis.dialogue")),
                    h("th", null, t("analysis.connectPrev")))),
                  h("tbody", null, resultShots.map((shot, index) => h("tr", { key: shot.id || index },
                    h("td", null, shot.name || `${index + 1}`),
                    h("td", null, shot.time_range || ""),
                    h("td", null, shot.camera || ""),
                    h("td", { className: "fs-cell-text" }, h("span", { title: shot.action || "" }, clip(shot.action || "", 160))),
                    h("td", null, shot.connect_prev ? "✓" : "")))))))
              : null,
            h(JsonToggle, { labelShow: t("viewRaw"), labelHide: t("hideRaw"), value: shown }),
            blocked || decompRunning
              ? null
              : shownSaved
                ? h(Btn, { variant: "primary", onClick: () => goTab("wb-assets") }, t("extract.nextWorkbench"))
                : h(Btn, {
                  variant: "primary",
                  disabled: busy === "import-decomposition" || Boolean(coverage && coverage.ok === false),
                  onClick: writeDecomposition,
                }, coverage && coverage.ok === false ? t("extract.coverageBlocked") : t("extract.writeProject")))
          : null))
    }

    /** Review-gated breakdown tab: start here when the screenplay is already reviewed. */
    function ExtractSection({ studio }) {
      const { t, project } = studio
      if (!project) {
        return h("div", { className: "fs-wrap" },
          h(QuickStartCard, { studio, onDone: "ai" }),
          h(Card, { title: t("extract.needProject"), subtitle: t("extract.hint") }))
      }
      if (!latestScreenplay(project)) {
        return h("div", { className: "fs-wrap" },
          h(QuickStartCard, { studio, onDone: "ai" }),
          h(Card, { title: t("extract.needScreenplay"), subtitle: t("extract.hint") }))
      }
      return h("div", { className: "fs-wrap" },
        h(DecomposePanel, { studio }))
    }

    function DialogueSection({ studio }) {
      const { t, project } = studio
      if (!project) return h(Empty, null, t("selectProjectFirst"))
      const reports = project.analysis_reports || []
      const latest = latestBreakdownReport(project) || (reports.length ? reports[reports.length - 1] : null)
      const stored = latest && Array.isArray(latest.dialogues) ? latest.dialogues : []
      const fallback = []
      if (stored.length === 0) {
        for (const shot of project.shots || []) {
          const text = String(shot.dialogue || "").trim()
          if (!text) continue
          for (const piece of text.split(" / ")) {
            if (!piece.trim()) continue
            fallback.push({
              speaker: "",
              at: shot.start_seconds === null || shot.start_seconds === undefined ? "" : `${shot.start_seconds}s`,
              text: piece.trim(),
            })
          }
        }
      }
      const rows = stored.length ? stored : fallback
      return h("div", { className: "fs-wrap" },
        h(Card, { title: t("dialogue.title"), subtitle: t("dialogue.hint") },
          rows.length === 0
            ? h(Empty, null, t("dialogue.empty"))
            : h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
              h("thead", null, h("tr", null,
                h("th", null, t("dialogue.time")),
                h("th", null, t("dialogue.speaker")),
                h("th", null, t("dialogue.text")))),
              h("tbody", null, rows.map((item, index) => h("tr", { key: `${item.at || ""}-${index}` },
                h("td", { className: "fs-mono" }, item.at || "—"),
                h("td", null, item.speaker || "—"),
                h("td", { className: "fs-cell-text" }, item.text || ""))))))))
    }

    function ScreenplaySection({ studio }) {
      const { t, project, request, busy, goTab } = studio
      const screenplays = project ? project.screenplays || [] : []
      const latest = screenplays.length ? screenplays[screenplays.length - 1] : null
      const approved = project ? isScreenplayApproved(project, latest) : false
      const [title, setTitle] = useState("")
      const [body, setBody] = useState("")
      const loadedRef = useRef("")
      useEffect(() => {
        const key = `${project ? project.project_id : ""}:${screenplays.length}`
        if (loadedRef.current === key) return
        loadedRef.current = key
        setTitle(latest ? latest.title : (project ? project.name : ""))
        setBody(latest ? latest.body : "")
      }, [project, screenplays.length, latest])
      if (!project) {
        return h("div", { className: "fs-wrap" },
          h(QuickStartCard, { studio, onDone: "screenplay" }))
      }
      const dirty = latest ? title !== latest.title || body !== latest.body : Boolean(title || body)

      const save = async () => {
        const result = await request("save-screenplay", "film_update_screenplay",
          { project_id: project.project_id },
          { title: title.trim() || project.name, body, author: "user", revision_request: approved },
          t("screenplay.saved"))
        if (result.ok) await studio.refresh({ silent: true })
      }

      const restoreVersion = async (item) => {
        const result = await request("restore-screenplay", "film_update_screenplay",
          { project_id: project.project_id },
          { title: item.title, body: item.body, author: `restore v${item.version}`, revision_request: approved },
          t("screenplay.restored"))
        if (result.ok) {
          setTitle(item.title)
          setBody(item.body)
          await studio.refresh({ silent: true })
        }
      }

      return h("div", { className: "fs-wrap" },
        h(AssistBox, { studio, scope: "screenplay" }),
        h(Card, {
          title: t("screenplay.newVersion"),
          subtitle: approved ? t("screenplay.revisionRequest") : t("screenplay.locked"),
          actions: h("div", { className: "fs-row" },
            h(Btn, { onClick: () => goTab("ai") }, t("ai.open")),
            h(Btn, { variant: "primary", disabled: busy === "save-screenplay" || !body.trim(), onClick: save },
              busy === "save-screenplay" ? t("saving") : t("screenplay.save"))),
        },
        h("div", { className: "fs-col" },
          h(Field, { label: t("screenplay.titleField") },
            h("input", { className: "fs-input", value: title, onChange: (event) => setTitle(event.target.value) })),
          h(Field, { label: t("screenplay.bodyField") },
            h("textarea", {
              className: "fs-textarea fs-code",
              rows: 14,
              value: body,
              placeholder: t("screenplay.bodyPlaceholder"),
              onChange: (event) => setBody(event.target.value),
            })),
          dirty ? h("p", { className: "fs-muted" }, "*") : null)),

        h(Card, { title: t("screenplay.current") },
          latest
            ? h("div", { className: "fs-col" },
              h("div", { className: "fs-row fs-row-between" },
                h("strong", null, latest.title),
                h("div", { className: "fs-row" },
                  h(Badge, { tone: toneForStatus(latest.status) }, latest.status),
                  h(Badge, { tone: approved ? "ok" : "warn" }, approved ? t("review.approvedScript") : t("review.waiting")),
                  h("span", { className: "fs-muted" }, t("screenplay.version", { version: latest.version })))),
              h(Pre, { value: latest.body }))
            : h(Empty, null, project.brief ? t("screenplay.storyOnly") : t("screenplay.empty"))),

        h(Card, { title: t("screenplay.history") },
          screenplays.length === 0
            ? h(Empty, null, t("screenplay.empty"))
            : h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
              h("thead", null, h("tr", null,
                h("th", null, t("screenplay.version")),
                h("th", null, t("screenplay.titleField")),
                h("th", null, t("status")),
                h("th", null, t("screenplay.author")),
                h("th", null, t("created")),
                h("th", null, t("actions")))),
              h("tbody", null, screenplays.slice().reverse().map((item) => h("tr", { key: item.screenplay_id },
                h("td", null, item.version),
                h("td", null, item.title),
                h("td", null, h(Badge, { tone: toneForStatus(item.status) }, item.status)),
                h("td", null, item.author),
                h("td", null, formatTime(item.created_at)),
                h("td", null, h("div", { className: "fs-row" },
                  h(Btn, {
                    className: "fs-btn sm",
                    onClick: () => {
                      setTitle(item.title)
                      setBody(item.body)
                    },
                  }, t("screenplay.load")),
                  h(Btn, {
                    className: "fs-btn sm",
                    disabled: busy === "restore-screenplay",
                    onClick: () => { void restoreVersion(item) },
                  }, t("screenplay.restore")))))))))))

    }

    /**
     * One crew role embedded in an existing stage (03 after script approval,
     * 05/06/09 before storyboard prompts, 12 after generation). It is not a
     * separate page: the role output becomes upstream context for the stage.
     */
    function CrewRoleInline({ studio, roleId, onSaved, onGoto }) {
      const { t, project, modelCatalog, modelSettings, updateModelSettings, notify, goTab } = studio
      const options = allModelOptions(modelCatalog)
      const projectId = project ? project.project_id : ""
      const [role, setRole] = useState(null)
      const [output, setOutput] = useState(null)
      const [input, setInput] = useState("")
      const controller = useRef(null)
      useEffect(() => () => controller.current?.abort(), [projectId,roleId])
      const [running, setRunning] = useState(false)
      const [error, setError] = useState("")
      const selection = (modelSettings.crew && modelSettings.crew[roleId])
        || modelSettings.optimize
        || (options[0] ? options[0].selection : null)

      useEffect(() => {
        if (!projectId) {
          setOutput(null)
          return undefined
        }
        let cancelled = false
        apiCrewState(projectId).then((payload) => {
          if (cancelled) return
          const found = (payload.roles || []).find((item) => item.id === roleId)
          setRole(found || null)
          setOutput(payload.outputs ? payload.outputs[roleId] || null : null)
        }).catch((failure) => { if (!cancelled) setError(failure.message) })
        return () => { cancelled = true }
      }, [projectId, roleId])

      const run = async (extra = "", draft = false) => {
        if (!project) {
          notify("error", t("crew.needProject"))
          return
        }
        if (!selection) {
          notify("error", t("workbench.noModel"))
          return
        }
        setRunning(true)
        setError("")
        try {
          controller.current = new AbortController()
          const result = await apiCrewRun({
            project_id: projectId,
            role_id: roleId,
            model: selection,
            input: [input, typeof extra === "string" ? extra : ""].filter(Boolean).join("\n"),
            skip_upstream_reason:draft ? input.trim() : "",
          },"run",controller.current.signal)
          setOutput(result.output)
          notify("ok", t("crew.runDone"))
          if (onSaved) onSaved(result)
        } catch (failure) {
          setError(`${t("crew.runFailed")}：${failure.message}`)
        } finally {
          setRunning(false)
        }
      }

      const tone = output && (output.status === "PARSE_ERROR" || output.status === "REVISION_REQUIRED")
        ? "error"
        : output && ["LOCKED", "APPROVED"].includes(output.status) ? "ok" : "neutral"
      const data = output && output.data && typeof output.data === "object" && !Array.isArray(output.data) ? output.data : null
      const rawFindings = data && (data.issues || data.rework_tasks || data.findings || data.problems)
      const findings = Array.isArray(rawFindings) ? rawFindings : []
      const relationIds = roleId === "03" && data
        ? new Set((data.characters || []).map((item) => item.character_id).filter(Boolean))
        : new Set()
      const brokenRelations = relationIds.size > 0
        ? (data.relations || []).filter((relation) => (
          !relationIds.has(relation.source_character) || !relationIds.has(relation.target_character)
        ))
        : []
      const STATUS_HELP = {
        REVISION_REQUIRED: t("crew.statusRevision"),
        APPROVED: t("crew.statusApproved"),
        LOCKED: t("crew.statusLocked"),
        REVIEW: t("crew.statusReview"),
        DRAFT: t("crew.statusDraft"),
        PARSE_ERROR: t("crew.statusParse"),
      }
      const severityLabel = (value) => {
        const key = String(value || "").toUpperCase()
        if (key === "A") return t("crew.severityA")
        if (key === "B") return t("crew.severityB")
        if (key === "C") return t("crew.severityC")
        if (key === "D") return t("crew.severityD")
        return value || t("crew.severityUnknown")
      }
      const goto = (target) => {
        if (onGoto) {
          onGoto(target)
        } else if (goTab) {
          goTab(target === "assets" ? "wb-assets" : target === "shots" ? "wb-shots" : target)
        }
      }
      const issueText = (issue, keys) => keys.map((key) => issue && issue[key]).find((value) => value !== undefined && value !== null && value !== "")
      const statusHelp = output ? (STATUS_HELP[output.status] || t("crew.statusOther")) : ""
      return h("div", { className: "fs-crew-card" },
        h("div", { className: "fs-crew-head" },
          h("strong", null, role ? `${role.id} ${role.name}` : roleId),
          output ? h(Badge, { tone }, output.status) : h(Badge, { tone: "neutral" }, t("crew.noOutput"))),
        role ? h("span", { className: "fs-crew-dept" }, `${role.dept} · ${role.output}`) : null,
        h(Field, { label: t("crew.model") },
          h("select", {
            className: "fs-select",
            value: selection ? selectionKey(selection) : "",
            onChange: (event) => {
              const option = options.find((item) => item.key === event.target.value)
              updateModelSettings({
                crew: { ...(modelSettings.crew || {}), [roleId]: option ? option.selection : null },
              })
            },
          }, options.length === 0
            ? h("option", { value: "" }, t("ai.noModels"))
            : options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
        h(Field, { label: t("crew.input") },
          h("textarea", {
            className: "fs-textarea",
            rows: 2,
            value: input,
            placeholder: t("crew.inputPlaceholder"),
            onChange: (event) => setInput(event.target.value),
          })),
        h("div", { className: "fs-row" },
          h(Btn, { variant: "primary", disabled: running || !selection, onClick: () => run() },
            running ? t("crew.running") : t("crew.run")),
          h(Btn,{disabled:running || !input.trim() || !selection,onClick:()=>run("",true)},"按输入理由生成草稿"),
          running && h(Btn,{onClick:()=>controller.current?.abort()},"取消生成"),
          output && output.updated_at
            ? h("span", { className: "fs-muted" }, `${t("crew.updated")} ${formatTime(output.updated_at)}`)
            : null),
        error ? h("p", { className: "fs-error" }, error) : null,
        output
          ? h("div", { className: "fs-col" },
            h("p", { className: output.status === "REVISION_REQUIRED" || output.status === "PARSE_ERROR" ? "fs-warn" : "fs-muted" }, statusHelp),
            output.summary ? h("p", { className: "fs-item-text" }, output.summary) : null,
            data && data.scope_note ? h("p", { className: "fs-muted" }, `${t("crew.scope")}：${data.scope_note}`) : null,
            data && Array.isArray(data.source_ids) ? h("p", { className: "fs-muted" }, t("crew.basedOn", { count: data.source_ids.length })) : null,
            brokenRelations.length > 0
              ? h("div", { className: "fs-col" },
                h("p", { className: "fs-error" }, t("crew.brokenRelations", { count: brokenRelations.length })),
                h("ul", { className: "fs-list" }, brokenRelations.map((relation) => h("li", { key: relation.relation_id || `${relation.source_character}-${relation.target_character}` },
                  `${relation.relation_id || "关系"}：${relation.source_character} → ${relation.target_character}（${relation.surface_relation || ""}）`))))
              : null,
            findings.length > 0
              ? h("div", { className: "fs-col" },
                h("span", { className: "fs-section-label" }, t("crew.issueCount", { count: findings.length })),
                findings.map((issue, index) => {
                  const severity = issue && (issue.severity || issue.level)
                  const location = issueText(issue, ["location", "shot_id", "target_shot_id", "field", "asset"])
                  const problem = issueText(issue, ["problem", "description", "issue", "defect_type"])
                  const suggestion = issueText(issue, ["suggestion", "revision_instruction", "recommendation", "fix"])
                  const agent = issueText(issue, ["responsible_agent", "owner", "role"])
                  const agentText = agent ? String(agent) : ""
                  const issueTarget = /(^|[^0-9])(01|02)([^0-9]|$)/.test(agentText) || /剧本|编剧|writer/i.test(agentText)
                    ? "screenplay"
                    : /(^|[^0-9])(07|08|09)([^0-9]|$)/.test(agentText) || /资产|服装|道具|美术|asset|prop|costume|art/i.test(agentText)
                      ? "assets"
                      : "shots"
                  return h("div", { key: issue && (issue.rework_id || issue.issue_id) || index, className: "fs-item" },
                    h("div", { className: "fs-row fs-row-between" },
                      h("strong", null, `${index + 1}. ${severityLabel(severity)}`),
                      location ? h(Badge, { tone: "neutral" }, String(location)) : null),
                    problem ? h("p", { className: "fs-item-text" }, String(problem)) : null,
                    suggestion ? h("p", { className: "fs-muted" }, `${t("crew.suggestion")}：${suggestion}`) : null,
                    h("div", { className: "fs-row fs-row-between" },
                      agent ? h("span", { className: "fs-muted" }, `${t("crew.responsible")}：${agent}`) : h("span"),
                      h(Btn, { className: "sm", onClick: () => goto(issueTarget) }, t("crew.fixThis"))))
                }))
              : output.status === "REVISION_REQUIRED"
                ? h("p", { className: "fs-muted" }, t("crew.noIssues"))
                : null,
            output.status === "REVISION_REQUIRED" || output.status === "PARSE_ERROR"
              ? h("div", { className: "fs-row" },
                h(Btn, { className: "sm", disabled: running, onClick: () => run(t("crew.recheckInstruction")) }, t("crew.aiComplete")),
                findings.length > 0
                  ? null
                  : [
                    h(Btn, { key: "shots", className: "sm", onClick: () => goto("shots") }, t("crew.gotoShots")),
                    h(Btn, { key: "assets", className: "sm", onClick: () => goto("assets") }, t("crew.gotoAssets")),
                    h(Btn, { key: "script", className: "sm", onClick: () => goto("screenplay") }, t("crew.gotoScript")),
                  ])
              : null,
            h("details", { className: "fs-details" },
              h("summary", null, t("crew.raw")),
              h(Pre, { value: output.data ? JSON.stringify(output.data, null, 2) : output.raw || "" })))
          : null)
    }

    const PLAN_STAGES = ['source','confirm','permissions','ledger','master','clips','assets','audit','history']
    const PLAN_LOCKS = ['dialogue','events','identity','appearance','relationships','costume','toneStyle','voice','quantity','revealOrder','shotCount','shotDuration','camera']
    const PLAN_DRAFT_KEY = 'dsh-film-studio:planning:v1'
    const PLAN_BUDGETS = ['auto','2-3s','3-5s','6-8s','8-10s+']
    function planningMode(profile) {
      const modes = profile?.modes || []
      return ['ref_video','multi_ref','t2v','i2v'].find(m=>modes.includes(m)) || modes[0] || 'ref_video'
    }
    function newPlanningDraft() {
      const saved=typeof loadWorkbenchMeta==='function' ? loadWorkbenchMeta() : {}
      const vendor=Array.isArray(saved.vendors) && typeof saved.vendors[0]==='string' && saved.vendors[0] || 'seedance25@vercel-gateway'
      const modality=Array.isArray(saved.modalities) && typeof saved.modalities[0]==='string' && saved.modalities[0] || 'ref_video'
      return { text:'', pack:'', step:'source', edits:{}, selected:[], confirmed:false, options:{
        mode:'faithful', approvalMode:'automatic',vendor, modality, aspect_ratio:['16:9','9:16'].includes(saved.aspect_ratio)?saved.aspect_ratio:'16:9',
        audioMode:['native_sync','silent_for_dubbing'].includes(saved.audio_mode)?saved.audio_mode:'native_sync', musicMode:'post',
        referenceStyle:'manual',durationBudget:PLAN_BUDGETS.includes(saved.duration_budget)?saved.duration_budget:'auto',
        locks:Object.fromEntries(PLAN_LOCKS.map((key,i)=>[key,i<10])),
      }}
    }
    function planningPayload(state, selection, spatial=false) {
      const options = {...state.options}
      // Limits apply to explicit auto starts only, never offline planning or saved settings.
      delete options.maxRequests;delete options.maxRepairPasses
      if(options.approvalMode==='unattended')options.approvalMode='automatic'
      for (const key of ['targetSec','maxSec']) {
        if (!options[key]) delete options[key]
        else options[key] = Number(options[key])
      }
      return {text:state.text, ...(state.projectId && {projectId:state.projectId}), ...(state.pack.trim() && {pack:state.pack}), options, edits:state.edits,
        ...(selection && {[spatial?'spatialIds':'polishIds']:state.selected,selection})}
    }
    function planningHistory() {
      const rows = JSON.parse(localStorage.getItem(PLAN_DRAFT_KEY) || '[]')
      if (!Array.isArray(rows)) throw new Error('Invalid draft history')
      return rows.filter(r=>r && typeof r.text==='string' && typeof r.pack==='string' && r.options?.locks && r.edits && typeof r.stamp==='number')
    }
    const AUTO_IDS_KEY='dsh-film-studio:auto-runs:v1'
    const planningFileTypes='.txt,.md,.markdown,.json,.srt,.vtt,.csv,.tsv,.fountain'
    async function readPlanningFile(file,limit,invalid) {
      const suffix=file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
      if(!planningFileTypes.split(',').includes(suffix) || !file.size || file.size>4*limit)throw new Error(invalid)
      // Treat imported structured files as source text only, never as host settings.
      let text
      try {text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())} catch {throw new Error(invalid)}
      if(!text.trim() || text.length>limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text))throw new Error(invalid)
      return text
    }
    function draftLimits(requests,passes) {
      const max=String(requests??''),rounds=String(passes??4)
      if((max!=='' && (!/^[1-9]\d{0,3}$/.test(max)||Number(max)>1000)) || !/^[0-4]$/.test(rounds))return null
      return {...(max && {maxRequests:Number(max)}),maxRepairPasses:Number(rounds)}
    }
    const validAutoId=id=>typeof id==='string' && /^[a-zA-Z0-9_-]{16,80}$/u.test(id)
    function savedAutoIds(){
      try {
        const ids=JSON.parse(localStorage.getItem(AUTO_IDS_KEY)||'[]')
        return Array.isArray(ids)?ids.filter(validAutoId).slice(0,12):[]
      } catch {return []}
    }
    // Leave project-owned fields for the host's canonical preference resolver.
    // Browser defaults are only sent for missing values or explicit user edits.
    function autoProjectOptions(project,state) {
      const send=planningPayload(state).options, display={...send}
      const fields={vendor:['vendor','vendor_id','vendorId','videoModel','video_model','vendors'],modality:['modality','modalities','videoMode','video_mode','ai_mode'],aspect_ratio:['aspect_ratio','aspectRatio','aspect'],audioMode:['audioMode','audio_mode'],musicMode:['musicMode','music_mode'],referenceStyle:['referenceStyle','reference_style'],durationBudget:['durationBudget','duration_budget'],mode:['mode','adaptationMode','adaptation_mode']}
      const layers=[project?.options,project,project?.production_options,project?.storyboard_settings,project?.storyboard_meta,project?.meta,project?.intent].filter(Boolean)
      for(const [key,aliases] of Object.entries(fields)) {
        if(state.explicit?.[key])continue
        const stored=layers.flatMap(layer=>aliases.map(alias=>layer[alias])).flat().find(x=>typeof x==='string' && x.trim())
        if(stored){display[key]=stored;delete send[key]}
      }
      if(!state.explicit?.locks && layers.some(layer=>layer.locks))delete send.locks
      if(!send.vendor && !state.explicit?.modality && display.vendor!==state.options.vendor && send.modality){delete send.modality;display.modality='auto'}
      return {send,display}
    }
    const methodCatalog={"version":3,"sources":[{"repo":"VanGong1999/skills","revision":"a32b12ec8db23ee34d319754ef6ebd36ca7054d0","license":"未标明"},{"repo":"kylin-feng/seedance-short-drama-director","revision":"580f8f4cb4cb9ae964ad4c5f1dcc433a5ba4e45a","license":"NOASSERTION"},{"repo":"bobosenses/haiyu-story","revision":"fb711c10fbb3da99ffc3eb951ec32265f88d5507","license":"CC0-1.0"},{"repo":"fatedawn/ai-video-prompt-hub","revision":"86d6fa2d141a4fde730b87412951780641cfc267","license":"Apache-2.0"},{"repo":"marsoyang1/awesome-seedance-prompts","revision":"9fa64c4b788d2a8d924984f7d2c3ad9be3ed2098","license":"未标明"},{"repo":"xianyu110/awesome-minimax-h3-prompts","revision":"81cca704fb66808769c252f1401b247d4349a574","license":"MIT"},{"repo":"douxt/aisv-share","revision":"ad83480cd7d792a78bdd58f69068470a00fdfecd","license":"NOASSERTION"},{"repo":"iEdric/chinese-shortscript","revision":"45dabd597fbc3eb13e4005e6cd36b2a2a079bb14","license":"未标明"},{"repo":"FizzEat/seedance-prompts-zh","revision":"86a32b17e99191fff56689c9e29e4b73343231f1","license":"NOASSERTION"},{"repo":"nathanontheearth-spec/ben-cao-zhi-ling","revision":"524f4e97789d7d5d43b0b010eff3a3e2859d02f7","license":"未标明"},{"repo":"HaoXuanAce/seedance-2.5-director","revision":"53e8ee50c86b45fe2b84d36a9bb512d42fdbaffb","license":"MIT"},{"repo":"cclank/lanshu-awesome-ai-video-kit","revision":"f4c1bbd09800a0002a169465d14060e3b6a88f1e","license":"MIT"},{"repo":"apimodels/awesome-seedance2.5-prompts","revision":"f4f7bd3eb9644b9c596c51fd9aac92652b2cca42","license":"MIT 代码，CC BY 4.0 整理部分，原词和媒体另计"},{"repo":"zenstory-ai/drama-skills","revision":"76fc60bb0d5ec99464afea746955993dde8f8843","license":"MIT"},{"repo":"Weeexiao/skills","revision":"476ed4ea0db88dc5ac010b9627e994c2f0f42ebc","license":"未标明"},{"repo":"woyin2024/lengyi-shotlist","revision":"9023f1232c10e9f71cbaca618a7e911a52bb1509","license":"MIT"},{"repo":"kunhai-88/hongguo-shortdrama-screenwriting-course","revision":"2765452d69ae244f26560128ba59426f78516427","license":"混合权利，课程原文归原作者"},{"repo":"eternityspring/shuohao-skills","revision":"6b00bd69f472bc6b89863d390274e2d90424cba0","license":"Apache-2.0"},{"repo":"zhanghao123vip/ai-manju-skills","revision":"77fb32a53a00ca7f455cba6a74ec1b05e1a63fb4","license":"MIT"},{"repo":"lixiaoxiao9888-create/short-drama-factory","revision":"f679435ded588ae4739a05125fb7d36f86ed8bc9","license":"MIT"},{"repo":"lixiaoxiao9888-create/short-drama-teardown","revision":"2da43cfadcddd8c7a1a2fefc91f0f6e6bc2fff7e","license":"未标明"},{"repo":"icemoeee/ai-manju","revision":"ff73541f45a9e29f9b36e893d5e021a9cf59f9f9","license":"CC BY 4.0"},{"repo":"021gink/short-drama-ai-skills","revision":"fa425ae2d17086a333b3184d485c347e2e405ac0","license":"未标明"},{"repo":"someonerow-oss/ai-short-drama-prompts","revision":"67564659316ced085abf5c7264c08745411d1449","license":"CC BY 4.0 文档、模板和提示词"},{"repo":"ofoxai/awesome-ai-video-prompts","revision":"2dde84092283734d21bed71d1c6468c4cc944a2a","license":"CC0-1.0"},{"repo":"LearnPrompt/awesome-seedance","revision":"3d3255dabc385d840bbcae7328b0d659a621e8d6","license":"MIT 代码，CC BY 4.0 策展，原词和媒体另计"},{"repo":"UnderleveledBuilder/awesome-short-drama-skills","revision":"cd638283495b52b02872c8d139fc2277ed1339a5","license":"CC0-1.0"},{"repo":"icooldp/400-duanju-shuangdian","revision":"7807f40bb92363ef98b8cd64d5984cc6410c21f9","license":"GPL-3.0"},{"repo":"YGtemple/video-skills-collection","revision":"06ea11b85506c56e26c513175d97a9f8b3406252","license":"MIT"},{"repo":"0xsline/short-drama","revision":"8979a428c31a865421d661bdb606e24314b683a0","license":"MIT"},{"repo":"AtlasCloudAI/awesome-seedance-2.5-prompts-skills","revision":"7dd56879dffdd6bb0ff9a42a5ccbfb8418b4310e","license":"CC BY 4.0"},{"repo":"geegl/directorskills","revision":"57d2ef52de61b926bdcac13fe27d07c17bc36516","license":"MIT"}],"methods":[{"id":"script-physical-hook","repo":0,"path":"短剧/我在八零年代当后妈》前10.docx","loc":"第1集1-1至1-2","stages":["story","script"],"tags":["开场钩子","动作触发","信息压缩","身份建立","场面调度"],"symptom":"开场先解释背景，观众尚未看到事件发生。","mechanism":"把核心异常变成可见动作，让旁观反应和后续选择在同一小段逐层确认处境。","check":"移除首个动作后若信息与期待不变，钩子可能只是装饰。","evidence":"剧本分析"},{"id":"script-challenge-to-payoff","repo":0,"path":"短剧/我在八零年代当后妈》前10.docx","loc":"第2集2-2至第3集3-1","stages":["read","story","script"],"tags":["动作承诺","反差","当场兑现","喜剧节拍","角色立场"],"symptom":"角色说出挑战后，场面转走或由旁白代替兑现。","mechanism":"让对手提出可执行的挑战，主角立刻按字面回应，再用旁人反应呈现关系变化。","check":"若删掉挑战动作，后续反应仍成立，则因果兑现不足。","evidence":"剧本分析"},{"id":"script-motive-bridge","repo":0,"path":"短剧/我在八零年代当后妈(表格剧情分析).docx","loc":"第4集情节分析行及对应第4集剧本","stages":["read","story","script"],"tags":["人物动机","因果桥","转场","决策依据","故事保真"],"symptom":"人物抵达新场景，却没有足够理由说明为何现在行动。","mechanism":"对照转场前的目标、可用选项和选择理由，保留能解释下一步的动作。","check":"遮住下一场地点后，若无法说清角色为何出发，动机桥仍缺。","evidence":"剧本分析"},{"id":"script-conflict-with-stakes","repo":0,"path":"短剧/我在八零年代当后妈》前10.docx","loc":"第4集4-3至第5集5-1","stages":["story","script"],"tags":["场景目标","阻力","筹码","反转","关系冲突"],"symptom":"冲突只剩互相指责，台词没有改变对方选择。","mechanism":"给双方明确目标和现实筹码，让主角识别阻力方的利益，再用可执行代价改变谈判位置。","check":"若删去筹码后对手仍会做同一决定，冲突未绑定利益。","evidence":"剧本分析"},{"id":"script-care-through-prop","repo":0,"path":"短剧/我在八零年代当后妈》前10.docx","loc":"第6集6-2","stages":["story","script","shot"],"tags":["情感动作","信任建立","道具","角色反应","可拍性"],"symptom":"亲近关系靠角色自述，观众看不到信任如何形成。","mechanism":"寻找已有的照料动作，让对方的试探、接受或回馈呈现情感变化。","check":"若回应角色没有任何可见变化，照料动作可能没有建立关系。","evidence":"剧本分析"},{"id":"script-escalation-by-consequence","repo":0,"path":"短剧/我在八零年代当后妈(表格剧情分析).docx","loc":"第9至10集结构设计与对应剧本","stages":["read","story","script"],"tags":["递进","重复节拍","后果升级","冲突结构","事件链"],"symptom":"同一争执重复出现，但双方处境与代价没有变化。","mechanism":"复用冲突时逐次改变证据、筹码或受影响对象，每次交锋都必须迫使下一步行动。","check":"若调换两次交锋顺序仍不影响结果，递进可能只是重复。","evidence":"剧本分析"},{"id":"script-object-callback","repo":7,"path":"农村短剧剧本/邻里之间.txt","loc":"场2至场9","stages":["read","chronology","story"],"tags":["道具回收","因果链","闪回","解释变化","结尾回声"],"symptom":"结尾重复主题，却没有回到前面建立的物件或疑问。","mechanism":"记录关键物件首次状态、再次出现的变化和最终用途，每次回返都应增加信息或改变解释。","check":"若结尾回收不依赖前文证据，或前文可删而结局不变，回声不成立。","evidence":"剧本分析"},{"id":"script-memory-trigger","repo":7,"path":"农村短剧剧本/邻里之间.txt","loc":"场3至场7","stages":["read","chronology","script"],"tags":["时序","闪回触发","物件线索","情绪反应","信息揭示"],"symptom":"闪回只是补资料，回到现实后角色状态没有变化。","mechanism":"核对触发回忆的线索、回忆解释的问题和返回当下的画面。原作未给切回点时保留留白。","check":"若拿掉闪回后角色仍能作出同一选择，时序段没有因果作用。","evidence":"剧本分析"},{"id":"script-silent-reaction","repo":7,"path":"农村短剧剧本/邻里之间.txt","loc":"场4相框段及相邻场次","stages":["script","shot"],"tags":["表演动作","停顿","眼神","情绪转折","可拍性"],"symptom":"角色直接说出感受，情绪层次和演员可执行动作缺失。","mechanism":"把情绪分成看见线索、停顿判断、触碰或回避、采取小动作四步，留出台词沉默的空间。","check":"若导演无法从文本指出演员何时看、停、做，动作提示仍抽象。","evidence":"剧本分析"},{"id":"script-handoff-state","repo":7,"path":"农村短剧剧本/手心手背.txt","loc":"第1至5场及后续教育选择段","stages":["chronology","story","script"],"tags":["事件交接","意图结果","物件状态","人物选择","时序","物件归属"],"symptom":"事件写了发起动作，却模糊对方是否接收或结果是否完成。","mechanism":"逐拍标记发起者意图、对方回应、物件或关系的实际状态，下一场只承接已经确认的结果。","check":"若把尝试改成已完成会改变后续，必须明确结果证据和交接时点。","evidence":"剧本分析"},{"id":"script-time-jump-cost","repo":7,"path":"农村短剧剧本/手心手背.txt","loc":"第42至48场","stages":["chronology","story","script"],"tags":["时间跳跃","选择代价","连续性","阶段变化","首尾映照"],"symptom":"字幕跳过时间，但人物关系和目标像从未经历时间。","mechanism":"跳时前留下未完成的选择，跳时后用外观、关系或物件状态呈现代价及变化。","check":"若只改字幕年份而不用改行动或关系，时间跳跃没有戏剧后果。","evidence":"剧本分析"},{"id":"script-delayed-family-reveal","repo":7,"path":"农村短剧剧本/非亲兄妹.txt","loc":"场1至场3","stages":["read","chronology","story"],"tags":["信息揭示","场景门槛","对白铺垫","立场反转","关系事实"],"symptom":"背景一次讲完，听者尚无问题，信息也不改变行动。","mechanism":"先由眼前分歧提出待解问题，再让关键人物到场，按反应顺序分段揭示关系事实。","check":"若揭示前后人物的目标和立场完全一致，信息没有驱动故事。","evidence":"剧本分析"},{"id":"script-visible-sacrifice","repo":7,"path":"农村短剧剧本/手心手背.txt","loc":"第42至46场","stages":["story","script","shot"],"tags":["人物选择","可见代价","关系冲突","动作替代","场景收束"],"symptom":"角色声称作出牺牲，但没有放弃什么或承担什么。","mechanism":"把价值冲突落在可执行选择上，并呈现选择放弃的利益、关系代价和他人反应。","check":"若改选另一边不会失去任何东西，选择缺少代价。","evidence":"剧本分析"},{"id":"script-uncertainty-ladder","repo":9,"path":"本草智灵-剧本全稿-v1.md","loc":"第1集85–123行；第4集439–500行","stages":["read","story","script"],"tags":["信息揭示","证据等级","不确定性","人物决策","悬念"],"symptom":"角色猜测被旁白或对话直接升级成确定事实。","mechanism":"区分观察、推断、备选解释和已验证结果，让人物明确缺口，再选择下一步验证动作。","check":"若证据级别改变仍不影响角色行动或风险，认知链可能没有写清。","evidence":"剧本分析"},{"id":"script-choice-in-object","repo":9,"path":"本草智灵-剧本全稿-v1.md","loc":"第5集570–600行","stages":["story","script","shot"],"tags":["道德选择","动作可视化","停顿","决定成本","场面调度"],"symptom":"价值选择靠宣言表达，观众看不到犹豫与转折。","mechanism":"让角色先进入可逆的行动，再停在具体细节上评估代价，最后执行或撤回并展示后果。","check":"若删去停顿与撤回动作，选择强度和观众理解均不变，决定尚未戏剧化。","evidence":"剧本分析"},{"id":"script-ending-object-echo","repo":9,"path":"本草智灵-剧本全稿-v1.md","loc":"第1集76–123行；第6集632行以后及末场","stages":["read","story","script"],"tags":["结尾回收","道具状态","主题回声","首尾映照","人物关系"],"symptom":"结尾主题句先行，前段物件和关系没有被重新解释。","mechanism":"首段建立可辨认物件及缺口，末段让同一物件承载已改变的关系状态，再决定是否需要主题台词。","check":"若末段物件可替换成任意道具而意思不变，首尾映照偏弱。","evidence":"剧本分析"},{"id":"shot-voice-window","repo":10,"path":"references/audio-design.md","loc":"台词时长；声音连续性","stages":["chronology","shot","prompt","script"],"tags":["发声窗口","口型","留白","台词预算","呼吸","反应"],"symptom":"对白压满整镜，人物反应无处安放","mechanism":"先扣除不能开口的反应和收尾时段，逐句估算发声是否放得下，标清可见说话者与画外声源。","check":"按自然语速核对发声窗。若读不完，按授权重排或拆镜，不能删减锁定对白或挤占沉默。","evidence":"工作流样例"},{"id":"shot-action-parallelism","repo":10,"path":"references/motion-physics.md","loc":"动作三态；接触与受力","stages":["chronology","shot"],"tags":["动作先后","并行动作","起态","运动路径","落态","因果"],"symptom":"多个动作挤在短镜里，先后关系含糊","mechanism":"列出动作前状态、运动路径和结果，只有确实同时发生的兼容动作才并行计时。","check":"逐帧复述后若无法判断哪一动作先完成，改排顺序或拆镜。","evidence":"工作流样例"},{"id":"shot-object-handoff","repo":10,"path":"examples/short-drama.md","loc":"起始状态；连续性","stages":["read","chronology","shot"],"tags":["手部交接","物件归属","左右手","画面位置","连续性"],"symptom":"物件换手或落点在切镜后跳变","mechanism":"核对交出者、接收者、手别和物件位置。只有交接完成后才能改变归属，拒绝或悬而未决时延续原作状态。","check":"按镜次追踪物件持有人与位置，任一处无来源跳变即为连续性缺口。","evidence":"工作流样例"},{"id":"shot-precision-action","repo":1,"path":"examples/03-live-action/03-storyboard.md","loc":"S15；对应04-prompts.md S15","stages":["shot","prompt"],"tags":["精细动作","手部特写","单次操作","动作落点","失败降级"],"symptom":"小物件操作在短镜里连续变形或跳步","mechanism":"逐一核对精细操作的先后和手部占用，优先稳定机位，在完成一个可见结果后再拆镜。","check":"回看是否能辨认起始物态、关键操作和完成物态，缺一项就降复杂度。","evidence":"工作流样例"},{"id":"shot-move-motivation","repo":10,"path":"references/camera-language.md","loc":"常用运镜；高级技巧的可执行写法","stages":["shot","prompt"],"tags":["运镜职责","固定机位","跟拍","推近","速度","停止点"],"symptom":"运镜词堆叠，镜头运动没有明确对象","mechanism":"每镜只指定一种主运动，绑定主体或视线，并写清起点、方向、速度和停止点。","check":"画出机位路径仍有歧义，或运动目标未变化时，改为固定机位或重写动机。","evidence":"工作流样例"},{"id":"shot-camera-before-contact","repo":10,"path":"references/motion-physics.md","loc":"接触与受力；相机也受物理约束","stages":["chronology","shot","prompt"],"tags":["稳定机位","接触点","运镜停稳","受力反馈","动作空间"],"symptom":"相机移动与交接或碰撞同时抢画面","mechanism":"让移动镜头先完成构图，到位后停稳，再完整展示接触点、受力结果和动作后的空间关系。","check":"手或物件接触时若主体被裁出、遮挡或镜头仍急移，先缩短运镜段。","evidence":"工作流样例"},{"id":"shot-axis-continuity","repo":10,"path":"examples/short-drama.md","loc":"起始状态；连续性","stages":["read","shot","prompt"],"tags":["轴线","左右站位","视线","反打","运动方向","空间关系"],"symptom":"反打后人物左右或视线方向突然对换","mechanism":"先定摄影机所在轴侧、人物左右和视线，再让反打保持同侧，越轴时插入可见过渡。","check":"逐镜标出站位与视线箭头，若相邻镜无法匹配就调整机位或加过渡镜。","evidence":"工作流样例"},{"id":"shot-reaction-before-reveal","repo":1,"path":"examples/03-live-action/03-storyboard.md","loc":"S19–S20；对应04-prompts.md S19–S20","stages":["chronology","shot","prompt"],"tags":["反应镜","揭示顺序","观众视点","剪辑因果","情绪落点"],"symptom":"揭示物先出现，人物反应失去触发关系","mechanism":"需要观众先读人物反应时先给反应，再切到触发物，若想先制造悬念，则反过来明确意图。","check":"仅凭画面顺序能否说清谁先看见什么，若情绪触发点不明确，重排镜次。","evidence":"工作流样例"},{"id":"shot-internal-cut-contract","repo":1,"path":"examples/01-comic-drama/04-prompts.md","loc":"S01到S02；S04到S05；交付前自检","stages":["chronology","shot","prompt"],"tags":["内切","生成组","子镜号","成片镜头","切点","时长映射"],"symptom":"一次生成包含多个子镜，却被当成单镜核对","mechanism":"列出生成组覆盖的子镜、内部切点和各自职责，成片镜号仍逐条保留。","check":"展开组内镜次后若有无标注切换、缺号或重复职责，就拆组或补映射。","evidence":"工作流样例"},{"id":"shot-one-take-path","repo":10,"path":"examples/one-take.md","loc":"0–30秒五段路径；风险与拆分方案","stages":["chronology","shot","prompt"],"tags":["单镜到底","相机路径","遮挡","空间转换","连续速度","拆分方案"],"symptom":"长镜头跨空间时位置或环境突然跳变","mechanism":"把路径分段并让每段从上段末态继续，利用实际门洞或遮挡过渡，不可实现时拆成可接续片段。","check":"只看上一段尾帧和下一段首帧，若位置、方向或光线无法衔接就改路径。","evidence":"工作流样例"},{"id":"shot-duration-layers","repo":1,"path":"templates/04-prompts.md","loc":"生成时长说明；交付前自检","stages":["chronology","shot","prompt","script"],"tags":["成片时长","生成时长","剪辑余量","短镜头","时间预算","时长对账"],"symptom":"素材总生成秒数被误认为成片总长","mechanism":"分别记录子镜成片时间、生成组请求时间和剪辑余量，再按组映射求和。","check":"逐组比对子镜秒数和与生成秒数，余量有规则且总成片秒数独立对齐目标。","evidence":"工作流样例"},{"id":"shot-duty-per-cut","repo":2,"path":"workflows/script-to-storyboard.md","loc":"从节拍拆镜；镜头表","stages":["script","shot"],"tags":["镜头职责","新信息","动作目标","叙事节拍","可见证据"],"symptom":"一个镜头塞入多个目标，观众不知道看哪里","mechanism":"给每镜指定一个主动作或一项新信息，同时发生的细节仅在服务同一落点时保留。","check":"遮住台词后若无法用一句话说出观众新看到什么，重拆镜头。","evidence":"工作流样例"},{"id":"shot-speech-action-budget","repo":2,"path":"projects/别点那个链接/07-EP01-h3/镜头表.md","loc":"镜04、07、09、14、15、20","stages":["chronology","shot","prompt","script"],"tags":["对白负载","朗读计时","手部动作","并行预算","停顿","拆镜"],"symptom":"长句与复杂手部动作争用同一段时间","mechanism":"分别估对白朗读窗和动作落点，确定能否并行后再给停顿与反应留余量。","check":"带自然语速朗读并复演动作。若结尾抢拍或手部不可读，在授权时长内重排或拆镜，保留原话。","evidence":"工作流样例"},{"id":"shot-audio-source-layer","repo":2,"path":"workflows/h3-ref2va.md","loc":"音频传法；台词在提示词里怎么写","stages":["read","shot","prompt"],"tags":["声源","画内声","画外音","音色参考","声音层","嘴型"],"symptom":"音色素材、画外台词和画内口型职责混在一起","mechanism":"区分音色参考、可复用波形和环境声，逐句标说话者及画内外状态，避免重复台词来源。","check":"试听每句能否定位声源，无可见说话者时检查嘴部是否保持非发声状态。","evidence":"工作流样例"},{"id":"shot-end-state-match","repo":10,"path":"references/motion-physics.md","loc":"动作三态；多人互动","stages":["chronology","shot","prompt"],"tags":["末态","下一镜起态","物件位置","站位","方向","接续"],"symptom":"镜头动作看似完成，下一镜却从不同状态开始","mechanism":"把每镜末态写成下一镜起态的输入，包括人物姿势、物件位置、运动方向和接触结果。","check":"相邻镜首尾状态逐项对照，任一关键项无解释改变就补过渡或修正状态。","evidence":"工作流样例"},{"id":"shot-stable-insert","repo":1,"path":"examples/03-live-action/03-storyboard.md","loc":"S03、S09、S15；关键帧表说明","stages":["shot","prompt"],"tags":["插入镜","局部特写","稳定构图","手部","道具","接触点"],"symptom":"细节镜里脸、手和背景争夺画面，动作难辨","mechanism":"按信息目标选手部或道具局部构图，限制背景干扰，并让关键接触区域完整留在画内。","check":"缩到成片尺寸仍看不清动作结果或物件状态时，改景别或拆出结果镜。","evidence":"工作流样例"},{"id":"prompt-time-beats","repo":6,"path":"01-method/02-提示词方法论.md","loc":"§2 时间轴是核心","stages":["chronology","shot","prompt"],"tags":["时间轴","事件节拍","动作顺序","镜头执行","结尾状态"],"symptom":"中间动作被跳过，结尾来不及落定","mechanism":"按可观察状态变化拆成少量事件，为每拍写触发、动作和收束状态，时间标法随目标模型适配。","check":"逐拍标记成片可见结果，检查漏拍、乱序和未完成动作是否集中在同一段。","evidence":"制作复盘"},{"id":"prompt-one-camera-driver","repo":6,"path":"01-method/01-镜头语法.md","loc":"§2 一镜一运镜","stages":["shot","prompt"],"tags":["运镜","构图","单镜头","摄影机","指令冲突"],"symptom":"镜头路线混成漂移或相机锁死","mechanism":"每镜指定一个主导运镜。需要新的机位时，标明触发动作并按档案拆为独立镜头。","check":"比对指令和画面运动，若出现未写机位或核心运动缺席，先删并行运镜做单变量重试。","evidence":"制作复盘"},{"id":"prompt-space-path-anchor","repo":6,"path":"01-method/01-镜头语法.md","loc":"§4 空间锚定、§5 动作链检查","stages":["shot","prompt"],"tags":["空间锚点","画面坐标","位移路径","起点终点","可视化"],"symptom":"主体位移方向含糊，落点或出画位置不稳定","mechanism":"用画面坐标和可见参照物表达起点、经过路径、终点，离场也写方向及遮挡或出框方式。","check":"逐帧标出主体中心与参照物，若路线无法从画面复原，说明空间描述仍不可执行。","evidence":"制作复盘"},{"id":"prompt-body-occupancy","repo":6,"path":"01-method/01-镜头语法.md","loc":"§5 动作链五项检查","stages":["shot","prompt"],"tags":["身体占用","手部动作","道具","动作链","物理可行"],"symptom":"人物同时执行互相占手的动作","mechanism":"逐拍清点双手、持物和支撑关系，安排动作时保留身体占用释放的先后条件。","check":"按关键帧逐项核对手、道具、支撑点，出现凭空换手或穿插时，重排动作前提再验证。","evidence":"制作复盘"},{"id":"prompt-force-response-pair","repo":6,"path":"01-method/04-失败模式库.md","loc":"§C 动作与物理","stages":["shot","prompt"],"tags":["受力反馈","动作因果","碰撞","惯性","物理结果"],"symptom":"动作发起了，但受力对象没有反馈","mechanism":"把每个接触事件写成双方反应：施力方向、受力位移或形变、余势及最终停留状态。","check":"静音观看接触前后帧，若力的方向或结果看不出来，拆分因果链并减少同时发生的动作。","evidence":"制作复盘"},{"id":"prompt-effect-life-cycle","repo":6,"path":"01-method/01-镜头语法.md","loc":"§6 特效怎么写、§5 特效去向闭环","stages":["chronology","shot","prompt"],"tags":["特效过程","生成路径","空间附着","落点","状态闭环"],"symptom":"特效像静态布景，碎片或能量无故消失","mechanism":"描述效果从何处出现、如何变化、依附或跟随谁，以及结束时落地、回弹或消散的去向。","check":"逐段检查效果起点和终点，暂停在事件后看残留物是否有可解释状态。","evidence":"制作复盘"},{"id":"prompt-diegetic-audio-map","repo":5,"path":"prompts/dialogue/echoes-of-a-midnight-call.md","loc":"Prompt / AUDIO","stages":["shot","prompt"],"tags":["声源","环境底噪","对白","配乐","声画同步"],"symptom":"对白被环境声盖住，声音与画面事件错位","mechanism":"将对白、现场动作声、环境底噪、非现场配乐分栏，按发生顺序标明声源、入点和是否持续。","check":"单独听音轨并对齐画面事件，无法定位声源或持续区间时，补来源描述并分别消融测试。","evidence":"提示词分析"},{"id":"prompt-reference-role-budget","repo":3,"path":"docs/分镜提示词手册.md","loc":"§1.2 角色锚点、§1.3 场景资产","stages":["read","shot","prompt"],"tags":["参考素材","角色锚点","素材职责","身份一致","参考预算"],"symptom":"身份特征串到其他主体，背景或姿态被错误继承","mechanism":"先给每份素材一个唯一控制目标，再写保留项与不继承项，将稳定身份信息集中到固定描述。","check":"逐图遮蔽或替换做对照，若多个属性同时漂移，检查职责重叠或参考信息互相冲突。","evidence":"提示词分析"},{"id":"prompt-frame-state-lockstep","repo":6,"path":"01-method/03-衔接方法论.md","loc":"§2 状态继承、§4 锁帧的三处同步","stages":["shot","prompt"],"tags":["跨帧衔接","状态继承","首帧","动作承接","参考素材"],"symptom":"首帧参考与正文开场要求互相矛盾","mechanism":"同时同步主体定义、上一镜末态和本镜第一拍，按参考图当前姿态写，不按预期姿态补写。","check":"把首帧单独与三处文字逐项对照，有冲突则先修设计或取消锁定，不先反复抽卡。","evidence":"制作复盘"},{"id":"prompt-continuity-three-ledgers","repo":3,"path":"docs/分镜提示词手册.md","loc":"§1.9 连贯性","stages":["story","shot","prompt"],"tags":["连续性","身份状态","道具去向","光线继承","跨镜核对"],"symptom":"人物、服装、道具或光线跨镜重置","mechanism":"维护跨镜不变项和变化项清单，新镜先承接上镜末态，再写明确的改变与离场。","check":"并排核对相邻镜头最后帧和首帧，统计未解释的身份、位置、数量或光线变化。","evidence":"提示词分析"},{"id":"prompt-positive-target-state","repo":6,"path":"01-method/04-失败模式库.md","loc":"§D 提示词语言","stages":["prompt"],"tags":["正向描述","负面词","目标状态","触发词","语言反噬"],"symptom":"越强调不要出现，目标物越容易生成","mechanism":"把局部禁令改写成可见的目标状态和环境条件，保留可验证的对象、方位与边界。","check":"只替换一条约束做对照，若目标状态仍失败，检查提示词其他位置是否重复激活禁用概念。","evidence":"制作复盘"},{"id":"prompt-timeline-integrity","repo":4,"path":"README.md","loc":"精选视频 / 分镜脚本表","stages":["chronology","shot"],"tags":["时间连续","镜头切分","时长预算","事件顺序","结构审查"],"symptom":"时间区间重叠、留白或与事件先后冲突","mechanism":"先列事件依赖，再给连续时间段，将每段终点作为下一段起点，允许按模型能力调整粒度。","check":"自动或手工检查重叠、倒序、无解释空档及总时长，再核实每个动作是否有足够呈现时间。","evidence":"提示词分析"},{"id":"prompt-cut-action-path","repo":5,"path":"prompts/camera/dynamic-urban-parkour-flow.md","loc":"SHOT BREAKDOWN / CAMERA","stages":["chronology","shot"],"tags":["动作路线","景别变化","切镜点","摄影机跟随","落地收势"],"symptom":"连续动作被切成空间不明的跳跃片段","mechanism":"按镜头段写动作目标和摄影机关系，每次切镜服务于状态或角度变化，最后交代落位与收势。","check":"隐藏台词重看动作路径，检查切点前后主体位置、运动方向和支撑状态是否能对接。","evidence":"提示词分析"},{"id":"prompt-dialogue-turn-taking","repo":5,"path":"prompts/dialogue/echoes-of-a-midnight-call.md","loc":"SHOT BREAKDOWN / AUDIO","stages":["read","story","script","shot","prompt"],"tags":["对白轮次","说话者","反应镜头","音频时序","表演节拍"],"symptom":"多方对白重叠，反应镜头像抢话或无人回应","mechanism":"按发声次序安排每句及反应拍，标出当前说话者、聆听者动作和停顿后状态。","check":"逐句对照口型与音轨时点，若同拍多人开口或反应早于触发，调整轮次和停顿。","evidence":"提示词分析"},{"id":"prompt-shot-template-portability","repo":3,"path":"docs/分镜提示词手册.md","loc":"§1 提示词九格框架、§2 按秒 vs 按镜头","stages":["script","shot","prompt"],"tags":["提示词结构","模型适配","分镜字段","模板迁移","平台边界"],"symptom":"照搬模板后字段失效或时间控制不响应","mechanism":"迁移主体、动作、摄影、空间、音频等职能，将平台特定的标签、时间格式和限制单独适配。","check":"先用同一短镜测试字段响应，逐项移除或替换格式，记录哪个字段改变了可观察结果。","evidence":"提示词分析"},{"id":"prompt-failure-classify-before-rewrite","repo":6,"path":"01-method/04-失败模式库.md","loc":"§G 评估与自动化、三个最贵的教训","stages":["prompt","shot"],"tags":["故障反推","系统性失败","提示词返工","设计缺陷","停止规则"],"symptom":"同因失败多轮重复，只有换措辞没有改善","mechanism":"按失败原因聚类，重复出现时暂停抽卡，检查设计前提、素材矛盾和工具能力，再决定是否重写。","check":"做一项针对性对照，若相同失败仍复现或不同措辞无差异，记录为设计或栈问题假设。","evidence":"制作复盘"},{"id":"prompt-checker-counterexamples","repo":6,"path":"01-method/05-提示词检查链.md","loc":"§4 检查器的有牙验证","stages":["script","prompt"],"tags":["结构校验","反例测试","语义门禁","误报","检查器回归"],"symptom":"提示词检查全通过，但生成结果仍明显失效","mechanism":"每项检查同时准备应通过样本与目标故障样本，核对拦截原因是否准确，再把结果纳入回归集。","check":"用已知正反例击穿检查器，若坏例未拦或报错归因不对，缩小规则声明范围。","evidence":"制作复盘"},{"id":"prompt-audio-layer-separation","repo":8,"path":"第一批.md","loc":"手持 Vlog / DV 家庭录像、分秒分镜 / 多镜头叙事目录与示例","stages":["read","shot","prompt"],"tags":["声音设计","现场声","动作声","对白","音乐层次"],"symptom":"声音有描述，但无法判断对应哪个镜头事件","mechanism":"将声音条目绑定到镜头事件，并注明是现场声、动作声、对白还是配乐，避免声音标签脱离时间线。","check":"仅听音轨列出事件时间，再与画面核对，无法映射的声响需标成氛围层或删去。","evidence":"提示词分析"},{"id":"prompt-evidence-boundary","repo":8,"path":"第一批.md","loc":"目录说明 / 复测结论和稳定度分数的来源说明","stages":["read","prompt"],"tags":["证据边界","复测记录","素材来源","归因校验","方法迁移"],"symptom":"把案例库的复测标记误当成当前环境验证","mechanism":"记录提示词来源、复测者、模型和环境，迁移技巧前将他人报告、静态检查与本机复现分开标注。","check":"追问每个质量结论由谁、用什么环境验证，缺少独立证据时只作为待检验假设。","evidence":"提示词分析"},{"id":"collection-anchor-controlled-model-compare","repo":11,"path":"prompts/cross-model/README.md","loc":"同一场景横向对照，JSON 的 core_anchor 与 by_model","stages":["shot","prompt"],"tags":["模型迁移","跨模型对照","素材职责"],"symptom":"换了模型之后连动作落点也变了。","mechanism":"固定主体、场景、事件和结束状态，只为目标模式重写镜头表达和素材槽。","check":"抽掉模型专用标记，两版是否仍描述同一个可见结果？","evidence":"对照矩阵或监控代码","kind":"creative","source_blob":"5f41a40e1d5ff2669b3929d629ef6ded6f38caf4"},{"id":"collection-reconstruction-output-boundary","repo":12,"path":"README.md","loc":"Two kinds of prompt， reconstructed prompt limitations","stages":["read","prompt"],"tags":["反推","来源证据","原文保真"],"symptom":"反推稿被当成原始提示词引用。","mechanism":"分别标出已公开原词、观察到的结果和推测的写法。缺失的对白、参数与输入图保持未知。","check":"检查每个声称来自原作的字段能否回到发布者证据。","evidence":"来源声明及案例元数据","kind":"creative","source_blob":"3543a9b4e93de0e1fcce669922b41c5256cda7d3"},{"id":"chain-15-asset-reference-boundary","repo":13,"path":"examples/creator-first/EP001/分镜.md","loc":"第3行及第18–34行，视觉设定.md第46–50行，视频提示词.md第3行起","stages":["shot","prompt"],"tags":["参考素材","素材职责","后期叠字"],"symptom":"资产索引里的每张图都被挂到视频上。","mechanism":"先列生成首帧用的素材，再列视频真正读取的首帧和身份参考。后期叠字单独交付。","check":"首帧已经承载场景布局时，视频输入能否去掉重复场景图且保留人物身份？","evidence":"单集五文档逐镜对照","kind":"creative","source_blob":"c94c68d88487108524b8476479718f792d294022"},{"id":"chain-16-h3-mode-scope","repo":14,"path":"storyboard/minimax-h3-storyboard-director/SKILL.md","loc":"第55–65行，references/h3-ref2va-format.md「固定结构」与「工作流边界」","stages":["shot","prompt"],"tags":["模式路由","素材职责","声源"],"symptom":"首尾帧和多图任务沿用了全能参考格式。","mechanism":"先核实实际输入模式。多图按切点对齐，全能参考核对主体出场范围，声音明确仅借音色还是复用音轨。","check":"逐项对照当前模式的输入槽，移除无来源的素材声明。","evidence":"工作流说明","kind":"creative","source_blob":"81cbf1ee9cdebbc01dd93000bd8fa4a05d7dc74f"},{"id":"chain-16-human-board-prompt-time","repo":14,"path":"storyboard/minimax-h3-storyboard-director/SKILL.md","loc":"第21行、第51–65行","stages":["shot","prompt"],"tags":["时长对账","执行切点","内切"],"symptom":"供人阅读的分镜省略时码，执行提示词也随之失去切点。","mechanism":"用同一镜号关联阅读稿和执行稿。执行稿按当前模式从子镜累加秒数恢复切点。","check":"调整一镜长度，核对后续切点和参考图对齐时刻能否同时更新。","evidence":"工作流说明","kind":"creative","source_blob":"81cbf1ee9cdebbc01dd93000bd8fa4a05d7dc74f"},{"id":"chain-17-shot-count-duration-trap","repo":15,"path":"SKILL.md","loc":"第36–49行、第67–94行","stages":["shot"],"tags":["时长对账","动作先后","镜头数量"],"symptom":"按模板分完镜数才发现关键操作一闪而过。","mechanism":"先把需要看清的结果和必要反应占时列出，再在剩余时间安排过渡镜。保留快切只承担瞬时信息。","check":"删掉镜数指标后，哪些镜头仍必须存在才能看懂因果？","evidence":"规则容量反例","kind":"creative","source_blob":"e1c634540082dd4218bdae50da5688eb6d94d592"},{"id":"drama-20-course-to-checklist","repo":16,"path":"lessons/lesson-05/article.md","loc":"第71-155行，开篇/中段/结尾节奏与拉片训练","stages":["story","script"],"tags":["叙事节奏","中段推进","开场钩子"],"symptom":"开头抓人，中段却反复解释同一件事。","mechanism":"按事件标出观众新知道了什么、角色因此改变了什么决定，再看下一段是否继续推进。","check":"删去一段后，若后续选择和观众理解都没变，这段承担的功能是什么？","evidence":"公开课程结构","kind":"creative","source_blob":"41e7d11cad61004cc02f82ecaa4ac36039331d1d"},{"id":"chain-21-prompt-projection-ledger","repo":17,"path":"skills/novel-storyboard/references/storyboard-pass.md","loc":"第10–18行","stages":["shot","prompt"],"tags":["参考素材","素材映射","出场镜次"],"symptom":"分镜删掉道具，视频正文和附件仍引用它。","mechanism":"从最终画内人物和道具重新列出附件、主体编号和出场镜次，逐镜核对正文。","check":"删除某镜的一位人物后，其余镜头仍需的引用能否保留？","evidence":"分镜与上游样例对照","kind":"creative","source_blob":"242dc0747822f3682d4ed46a687ec0f4017c656a"},{"id":"drama-23-global-local-packet","repo":18,"path":"skills/moshi-manju/SKILL.md","loc":"第86-123、149-164、250-269行，资产库、导演手册及连续性检查","stages":["script","shot"],"tags":["局部修改","资产连续","物件归属"],"symptom":"逐场重发整本设定，仍然漏掉本场已变化的状态。","mechanism":"本场只取涉及的固定设定、上一场末态和本场变化。局部修改后沿人物与道具引用回查。","check":"本场每项变化能否从上场交接或本场事件得到解释？","evidence":"类型化创作流程","kind":"creative","source_blob":"0dac520aabbde9d737d08e04dff8248cec9312a1"},{"id":"drama-25-review-repair-firewall","repo":19,"path":"references/script-doctor-protocol.md","loc":"§一、§二、§五、§七，评审修复分离与意见核验","stages":["story","script"],"tags":["重复返修","故障反推","故事保真"],"symptom":"修复器照单全改，已经解决的问题重新出现。","mechanism":"对每条意见标明原句、所在版本、目标和保护项。先判是否仍成立，再只修改有证据的部分。","check":"原句已变或与锁定事实冲突时，能否拒绝这条过期意见并说明依据？","evidence":"评审修复协议","kind":"creative","source_blob":"ee15ad6019e65563a17845c390021c52e3723123"},{"id":"drama-26-frame-evidence-transcript","repo":20,"path":"short-drama-teardown/SKILL.md","loc":"逐句中点硬绑定规程及四段式还原交付","stages":["read","chronology","script"],"tags":["声源","画外音","对白轮次"],"symptom":"只凭画面里的人物就把声音归给他。","mechanism":"保留每次发言的独立时码，取对应画面作线索，再结合声音和上下文判定声源。无帧时明确缺证。","check":"反打中只有听者出镜，发言人与画面人物还能区分吗？","evidence":"拉片规则及字幕代码","kind":"creative","source_blob":"2784465cfe50ee7613eb5698a594e4686fc6d266"},{"id":"chain-27-asset-state-branch","repo":21,"path":"03_资产Bible与视觉提示词/资产命名与分级规则.md","loc":"第29–40行，00_新人上手/AI漫剧生产SOP.md第35–52行","stages":["script","shot","prompt"],"tags":["状态变体","闪回触发","资产连续"],"symptom":"某场衣物沾泥，人物基础参考从此都带泥。","mechanism":"长期身份阶段使用稳定资产，临时痕迹在事件发生后作为状态变化，消失时也要有依据。","check":"插入事发前回忆，人物能否保持身份且没有事后痕迹？","evidence":"资产命名规则","kind":"creative","source_blob":"4b72c26234ffd70d52ab3bfe06145c106a3993ca"},{"id":"chain-28-tail-frame-state-delta","repo":22,"path":"分镜/tail-frame-continuity.md","loc":"第21–48行","stages":["shot","prompt"],"tags":["跨帧衔接","首帧","跳时"],"symptom":"尾帧完全沿用，跳时后的角色被迫回到旧位置。","mechanism":"先区分连续动作、匹配剪辑和有意跳切，再写哪些状态继承、哪些由剧本允许变化。","check":"换地点后仍需保留什么，哪些位置或姿态必须改变？","evidence":"尾帧模板边界","kind":"creative","source_blob":"4fa2fcadd5b811bb2e488bdcb6a220dc1d6f526a"},{"id":"collection-six-beat-budget-before-shots","repo":23,"path":"docs/01-短剧节奏与分镜结构.md","loc":"六段式节奏表，时长与镜数快速换算","stages":["story","script","shot"],"tags":["结尾回收","时长对账","叙事节奏"],"symptom":"按平均时长摊给每一场，结尾回收没有表演空间。","mechanism":"先为原稿要求的关键转折、情绪落点和结尾留时间，再分配铺垫与过渡。只安排原作存在的功能。","check":"独立短片已圆满收束时，能否保留这一结局并取消多余悬念？","evidence":"六段模板与分镜样例","kind":"creative","source_blob":"d80b6d93f980b6a7cb62c7cb460615ae09443ea8"},{"id":"collection-case-evidence-packet","repo":24,"path":"CASE_TEMPLATE.md","loc":"Variant 1/2/3， 参数、费用、来源和输入素材字段","stages":["prompt"],"tags":["素材职责","来源证据","参数缺失"],"symptom":"有样片却无法知道复现依赖哪些输入。","mechanism":"按案例分别存公开参数、实际附件、外链和运行编号。未公开的字段保留未知。","check":"删除预览图后，能否仅凭记录说清哪些输入可以复现？","evidence":"案例模板","kind":"engineering","source_blob":"61ad81639fe6d6e4965fa2654831a2940d14e3f7"},{"id":"collection-retest-isolate-variable","repo":25,"path":"agents/skills/seedance-production-workflow/references/qa-rubric.md","loc":"Video review rubric， 0/1 项的时间戳、输入归因和有界修复","stages":["shot","prompt"],"tags":["故障反推","单项复测","成片时码"],"symptom":"改完提示词看似变好，无法确定是哪项修改起效。","mechanism":"把可见异常绑到成片时间点，列出可能影响它的输入，每次尽量只动其中一个。","check":"在同一时间点回看，同时检查相邻镜头和声音是否退步。","evidence":"成片评价说明及复测字段","kind":"engineering","source_blob":"009033b6f3d6103317b6b7f747d9181b054b288d"},{"id":"collection-model-doc-change-review-trigger","repo":11,"path":"scripts/monitor_models.py","loc":"normalize_content、monitor，监测结果只作复核线索","stages":["prompt"],"tags":["模型档案","版本更正","能力复核"],"symptom":"厂商网页变化后，旧参数被直接覆盖。","mechanism":"保存文档版本和变动位置，分别核实可用模式、账户权限和参数上限。","check":"只有页面排版变化时，档案和已有项目是否保持原状？","evidence":"对照矩阵或监控代码","kind":"engineering","source_blob":"9621a5ea8d5d881761721242f825a0bd3fb0a87d"},{"id":"drama-18-blind-compare","repo":26,"path":"README.md","loc":"第1-3轮实测记录及局限段落（约第20-75行）","stages":["story","script"],"tags":["盲评对照","评审分歧","证据"],"symptom":"单个评审选出了更好的稿子，却说不清换序会怎样。","mechanism":"固定原任务、去掉可识别版本的标记，交换顺序复评。将稳定偏好、平票和反转分别记账。","check":"若换序改判，有没有直接指向原文矛盾的证据支持重写？","evidence":"盲评记录复算","kind":"engineering","source_blob":"7fa1347b545ad365dd5bda60d50707dd5c33155b"},{"id":"drama-19-hypothesis-counterexample","repo":27,"path":"verified.md","loc":"V1/V2/V3验证说明及淘汰汇总（第1-5、151-末段）","stages":["story","script"],"tags":["反例校验","适用条件","来源证据"],"symptom":"同一套路反复转载，被计作多份成功证据。","mechanism":"先找独立来源和反例，再写明方法预测的具体可见变化及失效条件。","check":"换到无对抗的温情短片时，能否正确停用打脸套路？","evidence":"方法筛选说明","kind":"engineering","source_blob":"cc53c4a484ab7a9356c646fbc11815f2b37ce5ca"},{"id":"chain-21-upstream-snapshot-provenance","repo":17,"path":"skills/novel-staging/references/test-fixtures/upstream/README.md","loc":"输入快照与输出 fixture 说明段","stages":["read","script","shot"],"tags":["上游快照","局部修改","版本更正"],"symptom":"旧分镜可以打开，却无法确认对应哪一版剧本。","mechanism":"将测试输入和生产源分开，记录实际读取的上游版本与各环节依赖。","check":"改动源稿一处，哪些引用旧版本的下游结果应该失效？","evidence":"分镜与上游样例对照","kind":"engineering","source_blob":"36ef991dbc08a53cb0a3306bca6d0c4c3fe0e9bf"},{"id":"chain-22-superseded-rule-audit","repo":28,"path":"skills/ai-drama-master-suite/references/18-lessons-learned-remake.md","loc":"第17–36行与第87–92行更正注释","stages":["prompt"],"tags":["版本更正","经验冲突","故障反推"],"symptom":"同一案例的旧做法和后续纠正同时被召回。","mechanism":"把更正关联到原记录，检索默认展示当前适用版本，旧版只用于回放。","check":"只看检索首条时，是否还会重复作者已纠正的操作？","evidence":"同一文档内修订记录","kind":"engineering","source_blob":"407fe27fe08a65a7e31e8628697cd6b225af4a1c"},{"id":"drama-24-resume-by-stage","repo":29,"path":"SKILL.md","loc":"创作状态追踪及命令定义 /start 至 /export","stages":["read","story","script"],"tags":["阶段状态","局部修改","续作恢复"],"symptom":"任务恢复后加载了过期场次，重复生成通过的部分。","mechanism":"记录最后通过的单元、输入版本和使用参数，恢复时只复用依赖未变的单元。","check":"修改中间一场后，检查未受影响的前场是否再次请求模型。","evidence":"阶段状态约定","kind":"engineering","source_blob":"485e41c700ee342f20a116d002762b45fcc11191"},{"id":"collection-resume-prediction-not-resubmit","repo":30,"path":"skills/seedance-2-5-skill/references/execution-adapters.md","loc":"Bundled runner contract， resumePredictionIds， terminal failure states","stages":["prompt"],"tags":["任务恢复","重复提交","故障反推"],"symptom":"请求已被接收，查询超时后再次创建付费任务。","mechanism":"把运行编号和任务阶段绑定。恢复时先查询原任务，明确失败后再按重试规则决定下一步。","check":"模拟提交成功后断线，恢复查询是否仍然只有一次创建？","evidence":"接口文档及静态代码","kind":"engineering","source_blob":"5b564273e1cae9660809dce3a35f9f1f4315ae47"},{"id":"collection-live-capability-before-generation","repo":30,"path":"skills/seedance-2-5-skill/references/capabilities.md","loc":"Capability snapshot， provider and account availability notes","stages":["prompt"],"tags":["模型档案","素材职责","输入限制"],"symptom":"同名模型换入口后，仍沿用上一平台的限制。","mechanism":"按实际入口核对模型、时长、输入类型和可用权限，单列未核实参数。","check":"换一个不支持相同素材类型的入口，旧参数能否被识别为待核？","evidence":"接口文档及静态代码","kind":"engineering","source_blob":"a4229dbb0fa06daeed3879553f3f431887b4abc2"},{"id":"shot-group-orientation","repo":31,"path":"output/books/master-shots-v2/dialogue-gaze-mapping/SKILL.md","loc":"L56–88","stages":["shot"],"roles":["04","06"],"tags":["多人插话","群戏方位","新发言者"],"symptom":"多人插话时，新发言者的方位不清。","mechanism":"对照已登记的地标与人物，检查已有的回头或目光能否指明谁在哪里开口。","check":"人物故意回避或对方位置须保密时，保留未知。不要让所有人一起转头。","evidence":"导演方法及适用边界，效果待实测","kind":"creative","source_blob":"1cdaca0ea78b2371a11f9e6cbdab9f2f0208b32d"},{"id":"shot-closeup-timing","repo":31,"path":"output/books/master-shots-v2/dialogue-closeup-timing/SKILL.md","loc":"L67–103","stages":["shot"],"roles":["04","05"],"tags":["特写时机","反应特写","切近损失"],"symptom":"切近后看不出反应的变化，或特写时机不明。","mechanism":"比较保持原景别和切近分别能看清什么，确认触发已发生，动作后果没有被切掉。","check":"口型镜内不插物件，交接未完不能丢掉接触点。没有新信息时保留原景别，不自行加镜。","evidence":"导演方法及适用边界，效果待实测","kind":"creative","source_blob":"8b3da11c921ba817b5cdecd28e9304609c55ddda"},{"id":"shot-audio-priority","repo":31,"path":"output/books/sound-design/sound-design-auditory-hierarchy/SKILL.md","loc":"L41–74","stages":["shot"],"roles":["04"],"tags":["听觉主次","声音遮蔽","前景声"],"symptom":"环境声盖住对白，听觉主次不清。","mechanism":"按已登记的声源和时间窗标清重点。关键字要听清，原定的下一声响到达时再转移注意。","check":"静默和后配不加原生声，不新增声源或错移起声。仅凭文字不能判定实际混音合格。","evidence":"导演方法及适用边界，效果待实测","kind":"creative","source_blob":"459d5dbee861cf496973e2de77abcb144da32ded"},{"id":"shot-scene-focus","repo":31,"path":"output/books/scene-transitions/scene-transition-four-function-diagnosis/SKILL.md","loc":"L73–107","stages":["shot"],"roles":["04"],"tags":["跨场视点","关注对象移交","场间悬念"],"symptom":"转场后的观察对象突变，跨场视点失去承接。","mechanism":"前一场收尾处观众在等谁的什么结果？用下一场已有动作交代关注对象，保留原定揭晓顺序。","check":"纯时间跳切、指定黑场不强求过渡。不能增加过场、配乐或凭空补写交接。","evidence":"导演方法及适用边界，效果待实测","kind":"creative","source_blob":"3eab0fe6f29a7c74a92cf182c1732294ac0a99a6"},{"id":"story-interpretation","repo":31,"path":"output/books/directing-masterclass/directing-ambiguity-diagnosis/SKILL.md","loc":"L64–82","stages":["story","script"],"roles":["00","01","03"],"tags":["动机留白","心理解读","多义性"],"symptom":"人物动机留白，存在多种心理解读。","mechanism":"先核实原文明示的动作和结果，再用各自的证据和反证区分可选心理解释。保留有依据的留白。","check":"推测不得写成身世或对白。说话人、物件归属与事件先后的事实矛盾须单独核对，不能用心理假设抹平。","evidence":"导演方法及适用边界，效果待实测","kind":"creative","source_blob":"23ff37c3f1644c01f93e101fe5c835713c70520f"},{"id":"story-ending-setup","repo":31,"path":"output/books/directing-masterclass/directing-end-before-begin/SKILL.md","loc":"L66–86","stages":["story"],"roles":["00"],"tags":["结尾倒推","结局依据","铺垫核对"],"symptom":"第五幕收束被退回，需要从结尾倒推，核对结局依据。","mechanism":"先核对原作结尾人物做了什么、处境有何变化，再往前找让这个结果成立的选择或代价。若改写漏掉了这一步，只恢复原文已有的依据。","check":"保留原有结果、留白、台词及揭晓顺序。原作没有给出因果就保留未知，不能补写反转、提前揭底或加旁白解释。","evidence":"导演方法及适用边界，效果待实测","kind":"creative","source_blob":"187171d92b5165231e69c4b91c8d4d5586873e26"}]}
    function AutoProduction({studio,state,patch,sourceText,linked,models,openCrew}) {
      const {project,modelCatalog,modelSettings,t}=studio
      const tr=k=>t('planning.'+k)
      const list=v=>Array.isArray(v)?v:[]
      const {options}=state
      const mode=state.formalMode?'formal':options.approvalMode || 'automatic'
      const unattended=mode==='unattended'
      const projectOpts=autoProjectOptions(project,state)
      const [ids,setIds]=useState(savedAutoIds)
      const [job,setJob]=useState(()=>ids[0]?{runId:ids[0]}:null)
      const [lookup,setLookup]=useState('')
      const [error,setError]=useState('')
      const [persistError,setPersistError]=useState(false)
      const [pending,setPending]=useState('')
      const [raise,setRaise]=useState('')
      const [edit,setEdit]=useState({})
      const [brief,setBrief]=useState({})
      const [eventSheet,setEventSheet]=useState('')
      const [catalogOpen,setCatalogOpen]=useState(false)
      const [methodQuery,setMethodQuery]=useState('')
      const [methodStage,setMethodStage]=useState('')
      const newRunId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')
      const [downloadError,setDownloadError]=useState(false)
      const limits=draftLimits(unattended && (options.maxRequests??'')===''?105:options.maxRequests,options.maxRepairPasses)
      const lock=useRef(false),sequence=useRef(0)
      const configured=modelCatalog?.default || modelSettings?.shots || modelSettings?.writer
      const selected=state.autoWriter || state.writer || selectionKey(configured) || '__other__'
      const custom=selected==='__other__'
      const selection=custom?{provider:state.autoProvider?.trim(),model:state.autoModel?.trim()}:
        models.find(m=>m.key===selected)?.selection || (selectionKey(configured)===selected ? configured : null)
      const validModel=!!(selection?.model && selection?.provider)
      const runId=job?.runId
      const running=job?.status==='running'
      const idle=!job && !pending
      const remember=id=>{
        const recent=[id,...savedAutoIds().filter(x=>x!==id)].slice(0,12)
        setIds(recent)
        try {localStorage.setItem(AUTO_IDS_KEY,JSON.stringify(recent));setPersistError(false)} catch {setPersistError(true)}
      }
      const check=(r,id)=>{
        if(!r || r.runId!==id || !['running','blocked','draft','paused','cancelled','failed'].includes(r.status)) throw new Error(t('prepare.badResult'))
        return r
      }
      const request=async (action,id,payload={})=>{
        if(lock.current || (action==='start' && (!idle || !validModel)))return
        if(!validAutoId(id))return setError(tr('autoInvalidId'))
        lock.current=true
        const stamp=++sequence.current
        setPending(action);setError('');setDownloadError(false)
        if(id!==runId || action==='resume')setRaise('')
        if(action==='start') {
          remember(id)
          setJob({runId:id,selection:payload.selection,approvalMode:payload.options.approvalMode})
        }
        try {
          let result=check(await postStoryboard('/production/auto',{...payload,action,runId:id}),id)
          if(stamp!==sequence.current)return
          setJob(result)
          if(action==='revise' || action==='status' && id!==runId){remember(id);setEdit({})}
          if(result.status!=='running') {
            result=check(await postStoryboard('/production/auto',{action:'status',runId:id,includeDetails:true}),id)
            if(stamp===sequence.current)setJob({...result,detailsLoaded:true})
          }
        } catch(err) {
          if(stamp===sequence.current && action==='start' && ['PRODUCTION_INPUT','BAD_REQUEST','LLM_NO_MODEL'].includes(err.code)) {
            setJob(null);setError(err.message)
            const recent=savedAutoIds().filter(x=>x!==id);setIds(recent)
            try{localStorage.setItem(AUTO_IDS_KEY,JSON.stringify(recent))}catch{setPersistError(true)}
          }else if(stamp===sequence.current && action==='revise'){
            if(['PRODUCTION_INPUT','BAD_REQUEST','RUN_BUSY'].includes(err.code))setError(err.message)
            else {
              remember(id);setEdit({});setJob({runId:id})
              setError([tr('autoUncertain'),err.message,id].join(' '))
            }
          }else if(stamp===sequence.current)setError([tr('autoUncertain'),err.message].join(' '))
        } finally {
          if(stamp===sequence.current){lock.current=false;setPending('')}
        }
      }
      // Never retry a paid action implicitly. One status request at a time,
      // and no timers after leaving this panel or reaching a checkpoint.
      useEffect(()=>{
        if(!runId || pending || error || (job.status && !running))return
        const timer=setTimeout(()=>request('status',runId),running?2500:0)
        return ()=>clearTimeout(timer)
      },[runId,job,pending,error])
      useEffect(()=>()=>{sequence.current++;lock.current=false},[])
      const start=fromProject=>{
        const text=fromProject?sourceText:state.text
        if(!limits || state.busy || !text?.trim() || text.length>150000 || !validModel || mode==='formal' || (!fromProject && state.projectId && !linked))return
        const projectId=(fromProject || linked)?project?.project_id:undefined
        const opts=fromProject && !linked ? {} : projectId ? {...projectOpts.send} : planningPayload(state).options
        opts.approvalMode=mode
        if(eventSheet.trim())opts.eventSheet=eventSheet.trim()
        if(projectId)delete opts.storyMode
        if(opts.storyMode!=='direct' || mode==='checkpoints')delete opts.eventTiming
        if(!projectId && opts.storyMode==='original'){
          const creativeBrief={},budget={}
          for(const [key,value] of Object.entries(brief)){
            if(!value.trim())continue
            if(key.startsWith('max_'))budget[key]=Number(value)
            else creativeBrief[key]=value.trim()
          }
          if(Object.keys(creativeBrief).length)opts.creativeBrief=creativeBrief
          if(Object.keys(budget).length)opts.custom_budget_override={...opts.custom_budget_override,...budget}
        }
        if(opts.storyMode==='faithful' && state.adaptationBrief?.trim())opts.adaptationBrief=state.adaptationBrief.trim()
        else delete opts.adaptationBrief
        Object.assign(opts,limits)
        if(fromProject){
          opts.title=project.name
          if(!linked){delete opts.voiceProfiles; delete opts.dialogueChanges}
        }
        const id=newRunId()
        const edits=fromProject && !linked?{}:Object.fromEntries(Object.entries(state.edits||{}).filter(([,e])=>e?.sourceHash))
        return request('start',id,{text,options:opts,...(projectId && {projectId}),...(Object.keys(edits).length?{edits}:{}),selection:{provider:selection.provider,model:selection.model}})
      }
      const row=(...xs)=>h('div',{className:'fs-row'},...xs)
      const note=x=>h('p',{className:'fs-muted'},x)
      const button=(key,fn,disabled=false,primary=false)=>h(Btn,{disabled:!!(pending || state.busy || disabled),variant:primary?'primary':undefined,onClick:fn},tr(key))
      const field=(key,value,onChange,items)=>h(Field,{label:tr(key)},h(items?'select':'input',{className:items?'fs-select':'fs-input','aria-label':tr(key),disabled:!!pending,value:value || '',onChange:e=>onChange(e.target.value)},
        ...(items?items.map(([v,name])=>h('option',{key:v,value:v},name)):[])))
      const exportData=(name,data,md=false)=>{
        const file=String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/gu,'_').slice(0,80)
        setDownloadError(!downloadText(`${runId}-${file}.DRAFT.${md?'md':'json'}`,md?data:JSON.stringify(data,null,2),md?'text/markdown;charset=utf-8':'application/json'))
      }
      const exportZip=()=>{
        try {setDownloadError(!downloadDraftZip(job))} catch {setDownloadError(true)}
      }
      const summary=x=>typeof x==='string'?x:x?.message || (x?JSON.stringify(x):'')
      const modelOptions=models.map(m=>[m.key,m.label || m.key])
      if(selected && !custom && !models.some(m=>m.key===selected))modelOptions.unshift([selected,selected])
      const resume=['blocked','paused','cancelled','failed'].includes(job?.status)
      const buttonsDisabled=!validModel || !idle || !limits
      const story=list(job?.artifacts).find(a=>a.id==='story')?.data
      const methods=list(list(job?.artifacts).find(a=>a.id==='case-methods')?.data?.entries)
      const stages=[['','methodAll'],['read','methodRead'],['chronology','methodTime'],['story','methodStory'],
        ['script','methodScript'],['shot','methodShot'],['prompt','methodPrompt'],['engineering','methodEngineering']].map(([value,key])=>[value,tr(key)])
      const terms=methodQuery.trim().toLowerCase().split(/\s+/u).filter(Boolean)
      const matches=catalogOpen?list(methodCatalog?.methods).filter(card=>{
        if(methodStage==='engineering'?card.kind!=='engineering':methodStage && (!card.stages.includes(methodStage)||card.kind==='engineering'))return false
        const text=[card.id,card.symptom,card.mechanism,card.check,...card.tags,card.loc,card.path,methodCatalog.sources[card.repo].repo].join(' ').toLowerCase()
        return terms.every(term=>text.includes(term))
      }):[]
      const bible=list(job?.artifacts).find(a=>a.id==='story-bible')?.data
      const storyResult=job?.summary?.story
      const documentFor=id=>list(job?.artifacts).find(a=>a?.id===id && typeof a.data==='string' && a.data.trim())
      const reading=documentFor('reading-md'),screenplay=documentFor('screenplay-md'),board=documentFor('storyboard-md'),images=documentFor('keyframes-md'),craft=documentFor('craft-md')
      const fileCheck=list(job?.artifacts).find(a=>a.id==='reading-check')?.data
      const readingState=layer=>tr(({passed:'readPass',blocked:'readBlock',review_required:'readReview',matched:'readMatch',not_applicable:'readSkip',not_run:'readNotRun'})[layer]||'readUnknown')
      const isPreview=job?.summary?.copyable_clips!=null && (!job.summary.copyable_clips || job.summary.copyable_clips!==job.summary.clips)
      // Reopened jobs use only the host receipt, never the form selection.
      const unattendedRun=job?.approvalMode==='unattended'
      const audit=unattendedRun && job.summary?.unattended
      const json=job?.summary?.jsonFailure
      const delivery=job?.summary?.delivery
      const verified=job?.status==='draft' && !isPreview && audit?.phase==='passed' && audit.passed===true
      const phase=verified?'passed':audit?.phase==='stopped'?'stopped':
        running && ['production','audit'].includes(audit?.phase)?audit.phase:'pending'
      const independent=unattendedRun && list(job.artifacts).find(a=>a.id==='independent-review')?.data
      const originalDraft=unattendedRun && documentFor('pre-audit')
      const cap=job?.limits?.maxRequests
      const capped=resume && cap>0 && job?.usage?.requests>=cap && !audit?.localFinalize
      const increase=draftLimits(raise)?.maxRequests
      const canResume=!error && !audit?.uncertain && (!capped || increase>job.usage.requests)
      const lineage=list(job?.artifacts).find(a=>a.id==='lineage')?.data
      const revision=list(job?.artifacts).find(a=>a.id==='revision')?.data
      const revisedField=revision?.result
      const localPending=job?.revision?.mode==='local' && job.revision.pending
      const revisions=()=>{
        const choices=list(job.revisionTargets)
        if(!choices.length || running || audit?.uncertain)return null
        const current=edit.runId===runId && edit.stamp===job.updatedAt?edit:{}
        const role=choices.find(x=>x.id===current.id) || choices[0]
        const fields=list(role.fields)
        const local=fields.length>0 && current.mode!=='model'
        const method=local?'local':'model'
        const pick=fields.find(x=>x.token===current.token) || (local?fields[0]:null)
        const shots=local?[]:[...new Set(fields.map(f=>f.shotId).filter(Boolean))]
        const shotId=shots.find(id=>current.token==='shot/'+id)
        const value=current.text??(local?pick.value:'')
        const overLimit=cap>0 && job.usage?.requests>=cap
        const change=values=>setEdit({runId,stamp:job.updatedAt,id:role.id,mode:method,...values})
        const submit=()=>request('revise',newRunId(),{parentRunId:runId,expectedUpdatedAt:job.updatedAt,
          roleId:role.id,roleVersion:role.version,mode:method,fieldToken:pick?.token,...(shotId?{shotId}:{}),instruction:value})
        const label=local?'reviseText':'reviseInstruction'
        return h('details',{className:'fs-item'},h('summary',null,tr('reviseStage')),
          h('div',{className:'fs-col'},note(tr('reviseHint')),unattendedRun && note(tr('unattendedRevision')),
            row(field('reviseRole',role.id,id=>change({id,mode:'local'}),choices.map(r=>[r.id,r.id+' · '+r.name+' · v'+r.version])),
              field('reviseMode',method,mode=>change({mode,token:pick?.token}),[...(fields.length?[['local',tr('reviseLocal')]]:[]),['model',tr('reviseModel')]])),
            field('reviseField',shotId?current.token:pick?.token,token=>change({token}),[...(local?[]:[['',tr('reviseAll')]]),...shots.map(id=>['shot/'+id,id+' · '+tr('reviseShot')]),...fields.map(x=>[x.token,[x.label,x.field,x.value.slice(0,28)].join(' · ')])]),
            list(pick?.referencedShots).length>0 && note(tr('reviseReferences')+' · '+pick.referencedShots.join('、')),
            pick && h('div',null,note(tr('revisePrior')),h(Pre,{value:pick.value})),
            h(Field,{label:tr(label)},h('textarea',{'aria-label':tr(label),className:'fs-input',rows:5,maxLength:local?4000:1000,
              value,disabled:!!pending,onChange:e=>change({token:shotId?current.token:pick?.token,text:e.target.value})})),
            !local && overLimit && note(tr('reviseFull')),
            button(local?'reviseSave':'reviseRun',submit,!job.updatedAt || !value.trim() || (local?value===pick.value:overLimit),true)))
      }
      const resumeJob=()=>canResume && request('resume',runId,capped?{options:{maxRequests:increase}}:{})
      const stop=resume && (summary(job.stopReason) || summary(job.error) || summary(list(job.progress).find(p=>['failed','blocked'].includes(p.status) && p.detail)?.detail) || (!audit?.reason && tr('run.'+job.status)))
      const usageLine=u=>[`${tr('autoRequests')} ${u?.requests??'—'}`,`Tokens ${u?.missingTokenReports>0 && u.missingTokenReports===u.requests?'—':u?.observedTokens??'—'}`,
        (u?.observedInputTokens!=null || u?.observedOutputTokens!=null) && `${tr('autoTokenSplit')} ${u.observedInputTokens??'—'} / ${u.observedOutputTokens??'—'}`,
        u?.missingTokenReports>0 && tr('autoMissingUsage')+' '+u.missingTokenReports,
        u?.outputLimitExceeded>0 && tr('autoOverLimit')+' '+u.outputLimitExceeded,u?.observedCostUsd!=null && `USD ${u.observedCostUsd}`,u?.failed>0 && `${tr('autoFailures')} ${u.failed}`].filter(Boolean).join(' · ')
      const maxField=(label,value,onChange)=>h(Field,{label:tr(label)},h('input',{className:'fs-input',type:'text',inputMode:'numeric','aria-label':tr(label),value:value??'',disabled:!!pending || state.busy,placeholder:label==='autoMaxRequests'?tr('autoUnlimited'):label==='unattendedMaxRequests'?'105':undefined,onChange:e=>onChange(e.target.value)}))
      const settings=o=>[o.vendor,o.modality,o.aspect_ratio,tr(o.audioMode),tr(o.mode)].filter(Boolean).join(' · ')
      return h('section',{className:'fs-item fs-col','aria-label':tr('autoTitle')},
        h('strong',null,tr('autoTitle')),
        methodCatalog && h('details',{onToggle:e=>setCatalogOpen(e.currentTarget.open)},
          h('summary',null,tr('methodLibrary')+' · '+methodCatalog.methods.length),
          catalogOpen && h('div',{className:'fs-col'},
            note(tr('methodGuide')),
            row(field('methodStage',methodStage,setMethodStage,stages),field('methodSearch',methodQuery,setMethodQuery)),
            !matches.length && note(tr('methodNoResults')),
            matches.map(card=>{
              const src=methodCatalog.sources[card.repo]
              return h('details',{className:'fs-item',key:card.id},
                h('summary',null,card.symptom),
                note([card.kind==='engineering'?tr('methodEngineering'):null,...card.tags,card.evidence].filter(Boolean).join(' · ')),h('p',null,card.mechanism),
                h('strong',null,tr('methodCheck')),h('p',null,card.check),
                note([src.repo+'@'+src.revision.slice(0,10),card.path,card.loc].join(' · ')))
            }))),
        !job && field('approvalMode',mode,v=>patch({formalMode:v==='formal',...(v!=='formal' && {options:{...options,approvalMode:v}})}),['automatic','unattended','checkpoints','formal'].map(v=>[v,tr(v)])),
        !job && mode==='formal' && row(note(tr('formalHint')),button('goCrew',openCrew,!openCrew)),
        !job && mode!=='formal' && h('div',{className:'fs-col'},
          note(tr(unattended?'unattendedHint':mode==='checkpoints'?'checkpointHint':'automaticHint')),
          unattended && note(tr('unattendedScope')),
          h('details',null,
            h('summary',null,tr('eventSheet')+(eventSheet.trim()?' · '+tr('eventEntered'):'')),
            note(tr('eventHint')),
            h('textarea',{className:'fs-input',rows:4,maxLength:16000,disabled:!!pending,'aria-label':tr('eventSheet'),
              value:eventSheet,placeholder:tr('eventExample'),onChange:e=>setEventSheet(e.target.value)})),
          !linked && field('storyMode',options.storyMode||'auto',v=>patch({options:{...options,storyMode:v}}),
            ['auto','original','faithful','direct'].map(v=>[v,tr('storyMode.'+v)])),
          !linked && mode!=='checkpoints' && options.storyMode==='direct' && field('eventTiming',options.eventTiming||'fixed',v=>patch({options:{...options,eventTiming:v}}),
            [['fixed',tr('fixedEvents')],['flexible',tr('flexibleEvents')]]),
          !linked && options.storyMode==='original' && h('details',null,
            h('summary',null,tr('creativeBrief')),
            h('div',{className:'fs-col'},
              ...['goal','onScreen','offScreen','audience'].map(k=>field(k==='goal'?'creativeGoal':k,brief[k],v=>setBrief({...brief,[k]:v}))),
              h(Field,{label:tr('lockedLines')},h('textarea',{className:'fs-input',rows:3,maxLength:1500,disabled:!!pending,
                'aria-label':tr('lockedLines'),value:brief.lines||'',onChange:e=>setBrief({...brief,lines:e.target.value})})),
              row(...['max_a_tier_characters','max_core_scenes','max_core_props'].map(k=>field(k,brief[k],v=>setBrief({...brief,[k]:v})))))),
          !linked && options.storyMode==='faithful' && field('adaptationBrief',state.adaptationBrief||'',v=>patch({adaptationBrief:v})),
          !linked && note(tr(options.storyMode==='direct'?'directHint':options.storyMode==='original'?'originalHint':options.storyMode==='faithful'?'faithfulHint':'autoStoryHint')),
          !linked && field('targetSec',options.targetSec,v=>patch({options:{...options,targetSec:v}})),
          field('autoModel',selected,v=>patch({autoWriter:v}),[...modelOptions,['__other__',tr('autoCustom')]]),
          (custom || !selected) && row(field('autoProvider',state.autoProvider,v=>patch({autoWriter:'__other__',autoProvider:v})),field('autoModelId',state.autoModel,v=>patch({autoWriter:'__other__',autoModel:v}))),
          !validModel && note(tr('autoNoModel')),
          row(maxField(unattended?'unattendedMaxRequests':'autoMaxRequests',options.maxRequests,value=>patch({options:{...options,maxRequests:value}})),
            field('autoPasses',String(options.maxRepairPasses??4),value=>patch({options:{...options,maxRepairPasses:Number(value)}}),[0,1,2,3,4].map(n=>[String(n),String(n)]))),
          !limits && h('p',{role:'alert',className:'fs-warn'},tr('autoBadLimits')),
          note(tr(unattended?'unattendedBudget':'autoLimitHint')),
          unattended && h('p',{className:'fs-warn'},tr('unattendedResume')),
          note(settings(linked ? projectOpts.display : options)),
          note(tr('autoBoundary')),
          row(button('autoSource',()=>start(false),buttonsDisabled || !state.text.trim() || state.text.length>150000 || !!state.projectId && !linked,true),
            project && sourceText && button('autoProject',()=>start(true),buttonsDisabled || sourceText.length>150000,!state.text.trim()),project && sourceText && note(`${project.name} · ${settings(projectOpts.display)}`))),
        job && h('div',{className:'fs-col'},
          row(h('strong',null,tr('autoRun')),h('code',null,runId),job.status && h(Badge,{tone:running?'neutral':job.status==='draft' && (!unattendedRun || verified)?'ok':'warn'},tr('run.'+job.status))),
          note([selectionKey(job.selection),job.approvalMode && tr(job.approvalMode)].filter(Boolean).join(' · ')),note(tr('autoActive')),
          job.summary?.audience?.length>0 && h('details',null,h('summary',null,tr('audienceEvidence')),
            job.summary.audience.map(item=>note(item.term+' · '+tr('spokenMatch')+' '+(item.spoken.join(', ')||'—')+
              ' · '+tr('promptMatch')+' '+(item.prompt.join(', ')||'—')))),
          delivery && h('div',{className:'fs-item fs-col',role:'status'},
            row(h('strong',null,tr('finalText')),h(Badge,{tone:delivery.ready?'ok':'warn'},tr('delivery.'+delivery.status))),
            note([tr('sectionsMissing')+' '+delivery.missingSections.length,tr('unreadable')+' '+delivery.unreadable,
              tr('channelPending')+' '+delivery.checks.channel.warnings].join(' · ')),
            h('details',null,h('summary',null,'SHA-256 · '+delivery.inputSha256.slice(0,12)),h(Pre,{value:delivery}))),
          unattendedRun && h('div',{className:'fs-item fs-col',role:'status'},
            row(h(Badge,{tone:verified?'ok':running?'neutral':'warn'},tr('unattended.'+phase)),
              note(tr('unattendedRestarts')+' '+(audit?.restarts??'—')+' / 2')),
            audit?.reason && summary(audit.reason)!==stop && h('div',{className:'fs-warn'},summary(audit.reason)),
            json && note([tr('jsonFailure')+' #'+json.number,json.label,tr(json.complete?'jsonComplete':'jsonUnknown'),
              json.position!=null && tr('jsonOffset')+' '+json.position,json.costUsd==null?tr('costMissing'):'USD '+json.costUsd].filter(Boolean).join(' · ')),
            audit?.uncertain && h('div',{className:'fs-warn'},tr('settlementHint')),
            note(tr('unattendedScope')),
            (running || resume) && note(tr('unattendedResume'))),
          storyResult && note([tr('storyMode.'+storyResult.mode),'Gate 0 '+tr(storyResult.gate0?'storyPass':'storyPending'),
            tr('storyBeats')+' '+(storyResult.beats??'—'),tr('storyRevisions')+' '+storyResult.storyRevisions+' / '+storyResult.scriptRevisions].join(' · ')),
          job.summary && note([
            job.summary.first_blocker && tr('autoFirstBlock')+' '+job.summary.first_blocker,
            job.summary.skipped_roles?.length>0 && tr('autoSkipped')+' '+job.summary.skipped_roles.join(', '),
            job.summary.fallback_clips>0 && tr('autoFallback')+' '+job.summary.fallback_clips,
            job.summary.dialogue_coverage!=null && tr('autoMatched')+' '+job.summary.dialogue_coverage+'%',
            job.summary.event_assignments!=null && tr('autoAssigned')+' '+job.summary.event_assignments+'/'+(job.coverage?.events?.total??'—'),
            tr('autoReviewed')+' '+(job.summary.reviewed_clips??0)+'/'+(job.summary.clips??0),
            tr('autoCopyable')+' '+(job.summary.copyable_clips??0),tr('autoUnapproved')
          ].filter(Boolean).join(' · ')),
          job.summary?.eventProof && note([
            tr('eventLocated')+' '+job.summary.eventProof.located+'/'+job.summary.eventProof.total,
            tr('eventScope.'+job.summary.eventProof.scope),
            tr('eventBlocked')+' '+job.summary.eventProof.blocked,
            tr('eventReview')+' '+job.summary.eventProof.review
          ].join(' · ')),
          job.limits && note(`${tr('autoRequests')} ${job.usage?.requests??0} / ${cap || (unattendedRun?'—':tr('autoUnlimited'))} · ${tr('autoPasses')} ${job.limits.maxRepairPasses??4}`),
          job.timing && h('div',{className:job.timing.deltaSec>0 || job.timing.riskCount>0?'fs-warn':''},[
            tr('autoTiming')+' '+job.timing.totalSec+' / '+(job.timing.targetSec || '—'),
            job.timing.deltaSec!=null && tr('autoTimingDelta')+' '+(job.timing.deltaSec>0?'+':'')+job.timing.deltaSec+'s',
            tr('autoSpeechRisk')+' '+(job.timing.speechRisks??'—')
          ].filter(Boolean).join(' · ')),
          stop && h('div',{className:'fs-warn',role:'status'},tr('autoStop')+': '+stop),
          capped && (job.usage.requests>=1000 ? note(tr('autoCeiling')) : maxField('autoRaise',raise,setRaise)),
          capped && raise && !canResume && !error && note(tr('autoRaiseInvalid')),
          job.revision && row(note(job.revision.roleId+' · '+tr('reviseCost')+' '+job.revision.priorRequests),
            !running && button('reviseParent',()=>request('status',job.revision.parentRunId))),
          !running && revision && h('details',null,h('summary',null,tr('reviseDiff')),
            note([revision.roleId,revision.label||list(revision.shotIds).join('、'),revision.field].filter(Boolean).join(' · ')),
            revision.previous && h('div',null,note(tr('revisePrior')),h(Pre,{value:revision.previous})),
            revision.mode==='model' && h('div',null,note(tr('reviseInstruction')),h(Pre,{value:revision.instruction})),
            revisedField && h('div',null,note(tr('reviseAfter')),h(Pre,{value:revisedField})),
            note(tr('reviseAffected')+' '+list(revision.invalidated).join(' · '))),
          !running && !audit?.uncertain && job.reviewRevision && h('div',{className:'fs-item'},
            note(job.reviewRevision.roleId+' · '+job.reviewRevision.shotIds.join('、')),
            h(Pre,{value:job.reviewRevision.instruction}),
            button('reviseTicket',()=>request('revise',newRunId(),job.reviewRevision),!idle || capped)),
          !running && localPending && note(tr('reviseWait')),
          job.status==='paused' && !localPending && !unattendedRun && note(tr('checkpointHint')),resume && note(tr('autoBoundary')),
          row(button('autoCheck',()=>request('status',runId)),resume && button(localPending?'reviseReview':'autoResume',resumeJob,!canResume,true),
            running && button('autoCancel',()=>request('cancel',runId)),
            !running && (job.status || error) && button('autoNew',()=>{
              if(unattended)patch({options:{...options,approvalMode:'automatic'}})
              setJob(null);setEdit({});setBrief({});setEventSheet('');setError('');setLookup('')
            })),
          list(job.progress).length>0 && h('div',null,h('strong',null,tr('autoProgress')),list(job.progress).map((item,i)=>h('div',{className:'fs-row',key:i},
            [item.id,item.name].filter(Boolean).join(' · '),h(Badge,null,item.status),item.detail && note(summary(item.detail))))),
          running && job.recovery?.openUntil>Date.now() && note(tr('autoCooldown')),
          list(job.scenes).length>0 && h('details',null,h('summary',null,tr('autoScenes')),list(job.scenes).map(scene=>h('p',{key:scene.scene},[scene.scene,...['04','05','06','10','11','12'].map(k=>`${k}: ${scene.done?.[k]||0}/${scene.total}`),!running && `${tr('autoGrade')} ${scene.readyForReview} / ${scene.needsWork}`].filter(Boolean).join(' · ')))),
          job.quality && note(`${tr('autoCompare')}：${job.quality.fixed} / ${job.quality.regressed} / ${job.quality.net}`),
          job.retainedPrevious && h('div',{className:'fs-warn'},tr('autoProtected')),
          list(job.checkpointSummary).length>0 && h('div',null,h('strong',null,tr('autoSaved')),list(job.checkpointSummary).map(c=>h('p',{key:c.role_id},`${c.role_id} · ${c.completed??0} / ${c.total??'—'}`))),
          job.usage!=null && h('details',null,h('summary',null,`${tr('autoUsage')} · ${usageLine(job.usage)}`),
            Object.entries(job.usage.byRole||{}).sort(([a],[b])=>a.localeCompare(b)).map(([id,u])=>h('div',{key:id,className:'fs-item'},
              h('strong',null,[id,list(job.progress).find(p=>p.id===id)?.name].filter(Boolean).join(' · ')),
              ...['generation','review'].map(phase=>h('p',{key:phase},`${tr('autoPhase.'+phase)} · ${usageLine(u?.[phase])}`)))),
            h('details',null,h('summary',null,tr('autoRaw')),h(Pre,{value:job.usage}))),
          list(lineage?.failures).length>0 && h('details',null,h('summary',null,tr('traceProblems')+' · '+lineage.failures.length),
            lineage.failures.map((f,i)=>h('p',{key:i},[f.owner,f.id,f.field,f.code,f.evidence].filter(Boolean).map(summary).join(' · ')))),
          list(job.issues).length>0 && h('details',null,h('summary',null,`${tr('autoIssues')} · ${job.issueCount??job.issues.length}${job.issueCount>job.issues.length?' · '+tr('autoPartial')+' '+job.issues.length:''}`),job.issues.map((item,i)=>h('p',{key:i},summary(item)))),
          job.detailsLoaded && h('div',{className:'fs-col'},
            revisions(),
            story?.character_bios?.length>0 && h("details",null,h("summary",null,t("storyDev.bios")+" · "+story.character_bios.length),h(Pre,{value:bioText(story.character_bios,t)})),
            story && row(button('autoStory',()=>exportData('story','# '+story.title+'\n\n'+story.body,true)),
              bible && button('autoBible',()=>exportData('story-bible',bible))),
            row(screenplay && button('autoScript',()=>exportData('screenplay',screenplay.data,true)),
              craft && button('autoCraft',()=>exportData('craft-review',craft.data,true)),
              board && button('autoBoard',()=>exportData('storyboard',board.data,true)),
              images && button('autoImages',()=>exportData('keyframes',images.data,true)),button('autoZip',exportZip)),
            (independent || originalDraft) && row(
              independent && button('unattendedReview',()=>exportData('independent-review',independent)),
              originalDraft && button('unattendedOriginal',()=>exportData('pre-audit',originalDraft.data,true))),
            downloadError && h('p',{role:'alert',className:'fs-warn'},t('prepare.downloadError')),
            reading && fileCheck?.layers && h('details',null,
              h('summary',null,tr('readingAudit')+' · '+tr('readingText')+readingState(fileCheck.layers.text)+' · '+tr('readingChannel')+readingState(fileCheck.layers.channel)),
              note(tr('readingCompile')+readingState(fileCheck.layers.compilation)+' · '+tr('readingMaterials')+readingState(fileCheck.layers.materials)+' · '+tr('readingProvider')+readingState(fileCheck.layers.provider)),
              [...list(fileCheck.failures),...list(fileCheck.warnings)].map((message,i)=>h('p',{key:i},message))),
            reading && row(button('autoReading',()=>exportData('全量包-阅读版',reading.data,true),false,true)),
            row(job.markdown && button(isPreview?'autoPreview':'autoMarkdown',()=>exportData(isPreview?'preview':'prompts',job.markdown,true),false,!isPreview),button('autoAll',()=>exportData('run',job))),
            !job.markdown && note(tr('autoMissing')),
            methods.length>0 && h('details',null,h('summary',null,tr('autoMethods')+' · '+methods.length),
              note(tr('autoMethodHint')),methods.map(({id,edition,card,planning,diagnosis,open})=>
                h('div',{className:'fs-item fs-col',key:edition+id},
                  h('strong',null,card?.symptom||id),
                  list(open).length>0 && note(tr('autoMethodOpen')+' · '+open.join(' / ')),
                  card && h('div',null,card.mechanism,' ',card.check),
                  note([tr('autoMethodPlan')+' '+planning,tr('autoMethodFix')+' '+diagnosis,card?.source?.repo,card?.loc].filter(Boolean).join(' · '))))),
            list(job.artifacts).length>0 && h('details',null,h('summary',null,`${tr('autoArtifacts')} · ${job.artifacts.length}`),job.artifacts.map((a,i)=>h('div',{key:i,className:'fs-row'},
              [a.id,a.name].filter(Boolean).join(' · '),button('autoDownload',()=>typeof a.data==='string'?exportData(a.name,a.data,true):exportData(`${a.id}-${a.name}`,a)))))),
        ),
        pending && pending!=='status' && h(Spinner),
        persistError && note(tr('autoStorage')),
        error && h('p',{role:'alert',className:'fs-warn'},error),
        note(tr((job?unattendedRun:unattended)?'unattendedKeepId':'autoKeepId')),
        !running && h('details',null,h('summary',null,tr('autoHistory')),field('autoRun',lookup,setLookup),
          button('autoCheck',()=>request('status',lookup.trim()),!validAutoId(lookup.trim())),
          ids.filter(id=>id!==runId).map(id=>h('div',{key:id,className:'fs-row'},h('code',null,id),button('autoCheck',()=>request('status',id))))))
    }
    function PlanningDesk({studio, state, setState, standalone, close, openCrew}) {
      const {t,project,modelCatalog,modelSettings,notify}=studio
      const tr=key=>t(`planning.${key}`)
      const {step,options,result,confirmed,busy,dirty,edits,selected}=state
      const patch=values=>setState(prev=>({...prev,...values}))
      const [vendors,setVendors]=useState([])
      const [history,setHistory]=useState([])
      const [catalogError,setCatalogError]=useState('')
      const top=useRef(null)
      const output=result?.source
      const sourceText=latestScreenplay(project)?.body || projectStory(project)
      const models=allModelOptions(modelCatalog)
      const writer=models.find(m=>m.key===(state.writer || selectionKey(modelSettings.shots || modelCatalog?.default))) || models[0]
      const list=v=>Array.isArray(v)?v:[]
      const clips=list(result?.clips)
      const profile=vendors.find(v=>v.id===options.vendor)
      const clipModes=list(profile?.modes)
      const execution=list(result?.execution).filter(r=>r && typeof r==='object')
      const handoffs=list(result?.handoffs).filter(r=>r && typeof r==='object')
      const needsSpatial=c=>c.spatial?.blocked===true || (c.spatial?.required && !c.spatial.lock)
      const blockedSelection=clips.some(c=>selected.includes(c.id) && needsSpatial(c))
      const pendingLocks=Object.keys(state.lockDrafts || {}).length>0
      const linked=!!state.projectId && state.projectId===project?.project_id && state.text===sourceText
      const referenced=new Set(clips.flatMap(c=>list(c.bindings).map(b=>b?.id)).filter(Boolean))
      const sourceLines=useMemo(()=>state.text.split(/\r?\n/u),[state.text])
      const unresolved=list(output?.issues).filter(i=>i.severity==='error' && /备选|编辑标记/u.test(i.message))
      const loadHistory=()=>{try { setHistory(planningHistory()) } catch { patch({error:tr('storage')}) }}
      useEffect(()=>{
        let stopped=false
        apiStoryboardBootstrap().then(data=>{
          if(stopped) return
          const catalog=list(data?.rules?.vendors)
          setVendors(catalog)
          setState(prev=>{
            // Only reconcile new drafts; never silently rebind saved work.
            if(!catalog.length || prev.result || prev.busy || prev.text || Object.keys(prev.edits).length) return prev
            const vendor=catalog.find(v=>v.id===prev.options.vendor) || catalog.find(v=>v.id==='seedance25@vercel-gateway')
            if(!vendor || (vendor.id===prev.options.vendor && vendor.modes?.includes(prev.options.modality))) return prev
            return {...prev,options:{...prev.options,vendor:vendor.id,modality:planningMode(vendor)}}
          })
        }).catch(err=>{if(!stopped) setCatalogError(err.message)})
        return ()=>{stopped=true}
      },[])
      useEffect(()=>{
        if(step==='history') loadHistory()
        top.current?.scrollIntoView?.({block:'start'})
        top.current?.focus?.({preventScroll:true})
      },[step,state.locate])
      const go=(key,locate='')=>patch({step:key,locate,error:''})
      const resetInputs=fields=>patch({...fields,...(fields.text!==undefined && {projectId:fields.projectId,options:{...(fields.options || options),voiceProfiles:{},dialogueChanges:{}}}),result:null,edits:{},lockDrafts:{},confirmed:false,error:'',dirty:false,selected:[],locate:'',name:'',correction:undefined,created:null})
      const configure=fields=>patch({explicit:{...state.explicit,...Object.fromEntries(Object.keys(fields).map(k=>[k,true]))},options:{...options,...fields,...((fields.locks?.dialogue || fields.allowTrim===false || fields.mode) && {dialogueChanges:{}})},edits:{},lockDrafts:{},dirty:true,configDirty:true,selected:[],error:'',locate:''})
      const validSource=state.text.trim() && state.text.length<=150000 && state.pack.length<=400000
      const run=async (next,polish=false,correction,spatial=false)=>{
        if(busy || !validSource || pendingLocks || (polish && (spatial || blockedSelection)) || ((polish || spatial) && (!writer?.selection || dirty || !confirmed || !selected.length || selected.length>4))) return
        if(state.projectId && !linked) return patch({error:tr('staleProject')})
        patch({busy:true,error:''})
        try {
          const draft=correction!==undefined?{...state,text:correction,projectId:undefined,edits:{}}:state
          const plan=await postStoryboard('/production/plan',planningPayload(draft,polish || spatial ? writer.selection : null,spatial))
          if(!plan?.source || !Array.isArray(plan.clips) || !Array.isArray(plan.issues)) throw new Error(t('prepare.badResult'))
          const kept={...draft.edits}
          if(polish) for(const clip of plan.clips) {
            if(selected.includes(clip.id) && clip.polished && clip.prompt) kept[clip.id]={...kept[clip.id],prompt:clip.prompt,sourceHash:clip.sourceHash,reviewHash:clip.reviewHash}
          }
          patch({text:draft.text,projectId:draft.projectId,correction:undefined,result:plan,step:next,edits:kept,dirty:false,configDirty:false,locate:'',selected:[],name:state.name || plan.source.title || ''})
        } catch(err) { patch({error:err.message}) } finally { patch({busy:false}) }
      }
      const loadFile=async (e,key)=>{
        const file=e.target.files?.[0]
        e.target.value=''
        if(!file || busy) return
        patch({busy:true,error:''})
        try {
          const limit=key==='pack'?400000:150000
          const text=await readPlanningFile(file,limit,tr('invalid'))
          resetInputs({[key]:text,...(key==='text' && {options:{...options,title:file.name.replace(/\.[^.]+$/u,'')}})})
        } catch(err) {patch({error:err.message})} finally {patch({busy:false})}
      }
      const save=removeStamp=>{
        try {
          const prev=planningHistory()
          const rows=removeStamp ? prev.filter(r=>r.stamp!==removeStamp) : [{...planningPayload(state),text:state.correction??state.text,pack:state.pack,stamp:Date.now(),name:state.name || state.text.trim().slice(0,36)},...prev]
          localStorage.setItem(PLAN_DRAFT_KEY,JSON.stringify(rows))
          setHistory(rows)
          if(!removeStamp) notify('ok',tr('saved'))
        } catch {patch({error:tr('storage')})}
      }
      const editClip=(clip,values)=>{
        const next={...edits}
        if(values) next[clip.id]={...next[clip.id],...values,sourceHash:clip.sourceHash,reviewHash:undefined}
        else delete next[clip.id]
        const lockDrafts={...state.lockDrafts}
        if(!values || values.spatialLock) delete lockDrafts[clip.id]
        patch({edits:next,lockDrafts,dirty:true,error:''})
      }
      const applyLock=(clip,raw)=>{
        try {
          const spatialLock=JSON.parse(raw)
          if(!spatialLock || typeof spatialLock!=='object' || Array.isArray(spatialLock)) throw new Error()
          editClip(clip,{spatialLock})
        } catch {patch({error:`${clip.id} · ${tr('invalidLock')}`})}
      }
      const script=['screenplay','composite'].includes(output?.type) && typeof result?.screenplay==='string' ? result.screenplay.trim() : ''
      const create=async ()=>{
        if(!confirmed || dirty || busy || state.created || !state.name?.trim()) return
        patch({busy:true,error:''})
        let id
        try {
          const name=state.name.trim()
          const created=await apiCall('film_create_project',{}, {name,brief:script?'':state.text})
          id=created?.project_id
          if(!id) throw new Error(t('prepare.badResult'))
          patch({created:id})
          if(script) await apiCall('film_update_screenplay',{project_id:id},{title:name,body:script,author:'quickstart'})
          studio.chooseProject(id)
          await studio.refresh({silent:true})
          notify('ok',t('quick.created'))
          studio.goTab(script?'screenplay':'projects')
        } catch(err) {
          if(id) studio.chooseProject(id)
          patch({error:(id?tr('partial')+' ':'')+err.message})
        } finally {patch({busy:false})}
      }
      const download=kind=>{
        const name=(state.name || 'production').replace(/[\\/:*?"<>|\u0000-\u001f]/gu,'_').slice(0,90)
        const md=kind==='md'
        if(!downloadText(`${name}.DRAFT.${kind}`,md?result.markdown:JSON.stringify(result,null,2),md?'text/markdown;charset=utf-8':'application/json')) patch({error:t('prepare.downloadError')})
      }
      const button=(label,fn,disabled=false,primary=false)=>h(Btn,{onClick:fn,disabled:!!(busy || disabled),variant:primary?'primary':undefined},label)
      const row=(...children)=>h('div',{className:'fs-row'},...children)
      const note=text=>h('p',{className:'fs-muted'},text)
      const details=(label,value)=>value!=null && h('details',null,h('summary',null,label),h(Pre,{value}))
      const chooser=(key,value,items,onChange)=>h(Field,{label:tr(key)},h('select',{className:'fs-select','aria-label':tr(key),disabled:busy,value,onChange:e=>onChange(e.target.value)},items.map(([id,name])=>h('option',{value:id,key:id},name))))
      const choice=(key,items)=>chooser(key,options[key],items.map(id=>[id,tr(id)]),v=>configure({[key]:v}))
      const check=(label,checked,onChange,disabled=false)=>h('label',{className:'fs-row'},h('input',{type:'checkbox',checked:!!checked,disabled:busy || disabled,onChange:e=>onChange(e.target.checked)}),label)
      const input=(key,label)=>h('div',{className:'fs-col'},h(Field,{label:tr(label),hint:`${state[key].length} / ${key==='text'?150000:400000}`},
        h('textarea',{className:'fs-textarea',rows:key==='text'?10:4,disabled:busy,'aria-label':tr(label),value:state[key],onChange:e=>resetInputs({[key]:e.target.value,created:null})})),
        h(Field,{label:tr('import')},h('input',{type:'file',disabled:busy,accept:planningFileTypes,onChange:e=>loadFile(e,key)})))
      const editNumber=(key,value,change)=>h(Field,{label:tr(key)},h('input',{className:'fs-input',type:'number',min:1,step:1,disabled:busy,'aria-label':tr(key),value:value??'',onChange:e=>change(e.target.value)}))
      const spatialControl=(clip,key,label=key)=>h(Field,{label:tr(label)},h('input',{className:'fs-input',type:'text',maxLength:300,disabled:busy || clip.spatial.origin==='approved',
        'aria-label':`${tr(label)} ${clip.id}`,value:edits[clip.id]?.[key]??clip.spatial[key]??'',onChange:e=>editClip(clip,{[key]:e.target.value})}))
      const cardList=(items,render)=>list(items).length?items.map((item,i)=>h('div',{className:'fs-item',key:i},render(item,i))):note(tr('empty'))
      const executionLog=()=>h('section',{className:'fs-col'},h('h3',null,tr('execution')),note(tr('executionHint')),
        execution.length ? cardList(execution,r=>{
          const status=['local','not_run','blocked','partial','reviewed'].includes(r.status)?r.status:'unverified'
          return h('div',null,row(h('strong',null,[r.id,r.name].filter(Boolean).join(' · ')),h(Badge,{tone:status==='blocked'?'error':'neutral'},status==='unverified'?tr(status):tr(`status.${status}`))),
            typeof r.detail==='string' ? note(r.detail) : details(tr('details'),r.detail))
        }) : note(tr('noExecution')))
      const projectLog=()=>state.projectId && h('section',{className:'fs-col'},h('h3',null,tr('handoffs')),
        !linked?note(tr('staleProject')):h('div',null,
          note(tr('handoffHint')),handoffs.length ? cardList(handoffs,r=>h('div',null,
            row(h('strong',null,[r.id,r.name].filter(Boolean).join(' · ')),h(Badge,{tone:r.current===true?'ok':'neutral'},r.status || tr('unverified')),r.current===false && note(tr('notCurrent'))),
            typeof r.detail==='string'?note(r.detail):details(tr('details'),r.detail))) : note(tr('noExecution')),
          button(tr('goCrew'),openCrew,!openCrew),button(tr('checkProject'),()=>run(step),dirty || pendingLocks)))
      const spatialEditor=clip=>{
        const proposed=clip.spatialProposal
        const draft=state.lockDrafts?.[clip.id]
        const initial=edits[clip.id]?.spatialLock || clip.spatial?.lock
        const approved=clip.spatial?.origin==='approved'
        const needsRepair=list(clip.spatialProposalIssues).length>0
        return h('div',{className:'fs-col'},
          clip.spatial && h('details',null,h('summary',null,tr('slate')),
            h('pre',{className:'fs-code',style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},clip.spatial.slate || tr('unverified')),
            note(tr('slateHelp')),details(tr('optics'),initial?.optics)),
          ...list(clip.spatialProposalIssues).map(msg=>h('p',{className:'fs-warn'},msg)),
          approved && note(tr('approvedLock')),
          proposed && h('details',null,h('summary',null,tr('proposal')),h(Pre,{value:proposed}),note(tr('lockHint')),
            needsRepair && note(tr('repairProposal')),
            button(tr('applyProposal'),()=>applyLock(clip,JSON.stringify(proposed)),draft!=null || approved || needsRepair || !!edits[clip.id]?.spatialLock && dirty)),
          !approved && h('details',null,h('summary',null,tr('manualLock')),note(tr('lockHint')),note(tr('slateHelp')),
            proposed && button(tr('copyProposal'),()=>patch({lockDrafts:{...state.lockDrafts,[clip.id]:JSON.stringify(proposed,null,2)}}),draft!=null),
            h('textarea',{className:'fs-textarea fs-code',rows:6,maxLength:24000,disabled:busy,'aria-label':`${tr('manualLock')} ${clip.id}`,
              value:draft??(initial?JSON.stringify(initial,null,2):''),onChange:e=>patch({lockDrafts:{...state.lockDrafts,[clip.id]:e.target.value},error:''})}),
            row(button(tr('applyLock'),()=>applyLock(clip,draft),draft==null),button(tr('cancelLock'),()=>{
              const lockDrafts={...state.lockDrafts};delete lockDrafts[clip.id];patch({lockDrafts,error:''})
            },draft==null))))
      }
      const evidence=item=>item.line && details(`L${item.line}`,sourceLines[Number(item.line)-1])
      const ledgers=key=>h('div',{className:'fs-col'},h('strong',null,tr(key)),cardList(list(output[key]).filter(v=>!state.locate || v.id===state.locate),item=>h('div',null,
        h('strong',null,[item.id,item.speaker,item.mode,item.eventId].filter(Boolean).join(' · ')),h('p',null,item.text),item.direction && note(item.direction),evidence(item))))
      const inspect=(audit,original=false)=>{
        if(!audit) return null
        const cv=audit.coverage || {}
        return h('section',{className:'fs-col'},h('h3',null,tr(original?'old':'current')),
          row(h(Badge,{tone:list(audit.issues).some(i=>i.severity==='error')?'error':'neutral'},audit.status || `${list(audit.issues).length}`),`${tr('time')}: ${audit.totalSec??'—'}`),
          ...['dialogues','events'].map(key=>{
            const coverage=cv[key] || (key==='dialogues'?cv:null)
            return coverage?.total!=null && h('div',{key},`${tr(key==='events'?'autoAssigned':key)}: ${coverage.covered??tr('unverified')}/${coverage.total}`,
              key==='events' && !coverage.verified && note(tr('autoNotVerified')), ...['missing','duplicates'].map(k=>list(coverage[k]).length>0 && note(`${tr(k)}: ${coverage[k].join('、')}`)))
          }),
          cardList(audit.issues,issue=>row(h(Badge,{tone:issue.severity==='error'?'error':'warn'},issue.severity),[issue.clipId,issue.dialogueId,issue.message].filter(Boolean).join(' · '),
            !original && clips.some(c=>c.id===issue.clipId) && button(tr('locate'),()=>go('clips',issue.clipId)),
            confirmed && !dirty && list(output.dialogues).some(d=>d.id===issue.dialogueId) && button(tr('dialogues'),()=>go('ledger',issue.dialogueId)))))
      }
      const stage=()=>{
        if(step==='history') return [note(tr('local')),cardList(history,d=>row(formatTime(d.stamp),d.name,
          button(tr('restore'),()=>setState({...newPlanningDraft(),text:d.text,pack:d.pack,projectId:d.projectId,options:{referenceStyle:'manual',durationBudget:'auto',aspect_ratio:'16:9',modality:planningMode(vendors.find(v=>v.id===d.options.vendor)),...d.options},edits:d.edits,name:d.name})),button(t('delete'),()=>save(d.stamp))))]
        if(step==='source') return [note(tr('affected')),row(sourceText && button(`${tr('script')} · ${project.name} · ${tr('checkProject')}`,()=>resetInputs({text:sourceText,projectId:project.project_id,options:{...options,title:project.name}})),standalone && button(tr('desk'),()=>resetInputs({text:standalone,options:{...options,title:''}}))),
          state.projectId && note(linked?tr('projectLinked'):tr('staleProject')),
          input('text','original'),h(Field,{label:tr('projectName')},h('input',{className:'fs-input',disabled:busy,value:options.title || '',onChange:e=>resetInputs({options:{...options,title:e.target.value}})})),
          h(AutoProduction,{studio,state,patch,sourceText,linked,models,openCrew}),
          input('pack','pack'),row(button(tr('plan'),()=>run('confirm'),!validSource),button(tr('clear'),()=>setState(newPlanningDraft())))]
        if(!output) return null
        if(step==='confirm') return [h('h3',null,`${output.title || ''} · ${output.type}`),
          row(...['dialogues','events','shots','characters','scenes','props'].map(key=>h(Badge,{key},`${tr(key)} · ${list(output[key]).length}`)),output.targetSec && `${output.targetSec}s`),
          details(tr('sections'),output.sections),details(tr('toneStyle'),output.toneStyle),details(tr('musicTimeline'),output.musicBrief),
          details(tr('assetSummary'),{characters:output.characters,scenes:output.scenes,props:output.props}),
          details(tr('evidence'),sourceLines.map((s,i)=>`${i+1}  ${s}`).join('\n')),
          list(output.issues).map((issue,i)=>h('div',{key:i,className:'fs-warn'},`L${issue.line} · ${issue.message}`,evidence(issue))),
          (unresolved.length>0 || state.correction!=null) && h('div',{className:'fs-col'},note(tr('fixSource')),
            ...unresolved.map(issue=>h(Field,{key:issue.line,label:`L${issue.line}`},h('textarea',{className:'fs-textarea',disabled:busy,rows:3,value:(state.correction??state.text).split(/\r?\n/u)[issue.line-1],onChange:e=>{
              const lines=(state.correction??state.text).split(/\r?\n/u)
              lines[issue.line-1]=e.target.value.replace(/[\r\n]+/gu,' ')
              patch({correction:lines.join('\n'),confirmed:false})
            }}))),button(tr('reparse'),()=>run('confirm',false,state.correction),!state.correction?.trim() || state.correction.length>150000,true)),
          check(tr('accepted'),confirmed,v=>patch({confirmed:v}),!!unresolved.length),result.originalAudit && h('details',null,h('summary',null,tr('old')),inspect(result.originalAudit,true)),
          projectLog(),h('details',null,h('summary',null,tr('execution')),executionLog())]
        if(step==='permissions') return [note(tr('affected')),catalogError && note(catalogError),h('div',{className:'fs-form-grid'},
          choice('mode',['faithful','director','timed','free']),chooser('vendor',options.vendor,[...(!profile?[[options.vendor,options.vendor]]:[]),...vendors.map(v=>[v.id,`${v.zh || v.en || v.id} · ${v.id}`])],vendor=>configure({vendor,modality:planningMode(vendors.find(v=>v.id===vendor))})),
          chooser('modality',options.modality || '',[['',tr('auto')],...(!options.modality || clipModes.includes(options.modality)?[]:[[options.modality,options.modality]]),...clipModes.map(m=>[m,m])],modality=>configure({modality})),
          chooser('aspect',options.aspect_ratio,['16:9','9:16'].map(a=>[a,a]),aspect_ratio=>configure({aspect_ratio})),
          chooser('referenceStyle',options.referenceStyle,[['manual',tr('manualRefs')],['native',tr('nativeRefs')]],referenceStyle=>configure({referenceStyle})),
          chooser('durationBudget',options.durationBudget,PLAN_BUDGETS.map(b=>[b,b==='auto'?tr('automaticPace'):b]),durationBudget=>configure({durationBudget})),
          ...['targetSec','maxSec'].map(k=>editNumber(k,options[k],v=>configure({[k]:v}))),choice('audioMode',['native_sync','silent_for_dubbing','post','mute']),choice('musicMode',['post','native','none'])),
          note(tr('budgetHint')),note(tr('preflight')),
          h('strong',null,tr('locks')),row(...PLAN_LOCKS.map(k=>check(tr(k),options.locks[k],v=>configure({locks:{...options.locks,[k]:v}})))),
          h('strong',null,tr('voices')),note(tr('voiceHint')),
          cardList(output.characters,actor=>row(...['timbre','accent'].map(field=>h(Field,{key:field,label:`${actor.name} · ${tr(field)}`},
            h('input',{className:'fs-input',disabled:busy,maxLength:120,value:options.voiceProfiles?.[actor.id]?.[field] || '',onChange:e=>configure({voiceProfiles:{...options.voiceProfiles,[actor.id]:{...options.voiceProfiles?.[actor.id],[field]:e.target.value}}})}))))),
          row(...['allowTrim','allowNewEvents','allowDubbing'].map(k=>{
            const locked=k==='allowTrim'?options.locks.dialogue:k==='allowNewEvents'?options.locks.events:false
            return check(tr(k),!locked && (options[k]??options.mode==='free'),v=>configure({[k]:v}),locked)
          })),!options.locks.dialogue && (options.allowTrim??options.mode==='free') && h('details',null,h('summary',null,tr('revise')),
            cardList(output.dialogues,d=>{
              const before=d.originalText || d.text, change=options.dialogueChanges?.[d.id]
              const update=value=>{
                const next={...options.dialogueChanges}
                if(value==null) delete next[d.id]
                else next[d.id]={before,speaker:d.speaker,after:before,confirmed:false,...change,...value}
                configure({dialogueChanges:next})
              }
              return h('div',null,note(`${d.id} · ${d.speaker}：${before}`),h('textarea',{className:'fs-textarea',disabled:busy,value:change?.after??before,onChange:e=>update({after:e.target.value,confirmed:false})}),
                change && row(check(tr('approveChange'),change.confirmed,v=>update({confirmed:v})),button(tr('reset'),()=>update(null))))
            }))]
        if(step==='ledger') return [details(tr('revise'),result.changes),ledgers('dialogues'),ledgers('events')]
        if(step==='master') return [details(tr('shots'),output.shots),cardList(result.master,item=>h('div',null,h('strong',null,`${item.id} · ${item.title || ''}`),h('p',null,item.action),details(tr('details'),item)))]
        if(step==='assets') return [note(tr('assetHint')),cardList(result.assets,a=>h('div',null,row(h('strong',null,[a.id,a.name,a.kind,a.parentId].filter(Boolean).join(' · ')),
          h(Badge,{tone:'neutral'},tr(a.required===true?'requiredAsset':a.required===false?'optionalAsset':referenced.has(a.id)?'boundAsset':'unverified'))),
          a.prompt && note(a.prompt),details(tr('details'),a))),
          ...['timeline','voices','musicTimeline','tracks'].map(k=>details(`${tr(k)} · ${list(result[k]).length}`,result[k]))]
        if(step==='clips') return [h('strong',null,`${options.vendor} · ${options.aspect_ratio} · ${clips.length} · ${result.totalSec}s`),note(tr('preflight')),
          chooser('writer',writer?.key || '',models.map(m=>[m.key,m.label]),writer=>patch({writer})),
          row(button(`${tr('spatialReview')} · ${selected.length}/4`,()=>run('clips',false,undefined,true),!writer?.selection || !selected.length || dirty || pendingLocks),
            button(`${tr('polish')} · ${selected.length}/4`,()=>run('clips',true),!writer?.selection || !selected.length || dirty || pendingLocks || blockedSelection),selected.join('、')),
          blockedSelection && note(tr('blockedSelection')),projectLog(),
          ...list(result.issues).filter(issue=>['polish_failed','spatial_failed'].includes(issue.code)).map(issue=>note(issue.message)),
          cardList(clips.filter(c=>!state.locate || c.id===state.locate),clip=>{
            const edit=edits[clip.id]
            return h('div',{className:'fs-col'},row(h('strong',null,`${clip.id} · ${clip.startSec}–${clip.endSec}s`),`${tr('min')} ${clip.minSec}s`,clip.polished && h(Badge,null,tr('polished'))),
              clip.spatial ? h('section',{className:'fs-col'},
                needsSpatial(clip) && h('div',{className:'fs-error'},tr('blockedSelection')),
                h('strong',null,tr('spatial')),note(`${tr('layout')}：${clip.spatial.layout || '—'}`),
                spatialControl(clip,'camera','cameraPosition'),note(`${tr('action')}：${clip.spatial.action || clip.action || '—'}`),
                spatialControl(clip,'transition'),note(`${tr('continuity')}：${clip.spatial.continuity || '—'}`),
                h('div',{className:'fs-warn'},`${tr('review')}：${clip.spatial.review || tr('unverified')}`),
                edit?.prompt!=null && (edit.camera!=null || edit.transition!=null) && note(tr('spatialConflict'))) : note(clip.action),
              spatialEditor(clip),clip.dialogue && h('p',null,[clip.speaker,clip.dialogue].filter(Boolean).join('：')),
              details(tr('bindings'),clip.bindings),details(tr('audioMode'),clip.audio),
              editNumber('duration',edit?.durationSec??clip.durationSec,v=>editClip(clip,{durationSec:Number(v)})),
              !dirty && clip.copy_prompt && h(Field,{label:tr('copyBound')},h('textarea',{className:'fs-textarea fs-code',rows:7,readOnly:true,onFocus:e=>e.target.select(),value:clip.copy_prompt})),
              h(Field,{label:tr('prompt')},h('textarea',{className:'fs-textarea fs-code',rows:7,disabled:busy,'aria-label':`${tr('prompt')} ${clip.id}`,value:edit?.prompt??clip.prompt??'',onChange:e=>editClip(clip,{prompt:e.target.value})})),
              row(check(tr('select'),selected.includes(clip.id),v=>patch({selected:v?[...selected,clip.id]:selected.filter(id=>id!==clip.id)}),!selected.includes(clip.id) && selected.length>=4),edit && button(tr('reset'),()=>editClip(clip,null)),dirty && button(tr('retry'),()=>run('clips'),pendingLocks)))
          })]
        if(step==='audit') return [inspect(result.originalAudit,true),inspect(result),projectLog(),executionLog(),note(tr('draft')),
          row(...['md','json'].map(kind=>button(`${tr('export')} · ${kind.toUpperCase()}`,()=>download(kind),dirty || (kind==='md' && !result.markdown)))),
          h('details',null,h('summary',null,tr('create')),note(tr(script?'asScript':'asBrief')),details(tr('details'),script || state.text),
            h(Field,{label:tr('projectName')},h('input',{className:'fs-input',disabled:busy,value:state.name || '',onChange:e=>patch({name:e.target.value})})),
            button(tr('create'),create,dirty || !state.name?.trim() || state.created))]
      }
      const index=PLAN_STAGES.indexOf(step)
      const canVisit=key=>!pendingLocks && (['source','history'].includes(key) || (output && (key==='confirm' || (confirmed && (!dirty || key==='permissions' || (key==='clips' && !state.configDirty))))))
      return h('div',{className:'fs-wrap'},h(Card,{title:tr('title'),subtitle:tr('intro'),actions:button(t('close'),close)},
        h('div',{className:'fs-col'},h('nav',{className:'fs-row','aria-label':tr('title')},...PLAN_STAGES.map((key,i)=>h('button',{type:'button',key,className:cx('fs-btn','sm',step===key && 'primary'),'aria-current':step===key?'step':undefined,disabled:busy || !canVisit(key),onClick:()=>go(key)},`${i+1} ${tr(key)}`))),
          row(button(tr('save'),()=>save(),!validSource || pendingLocks),busy && h(Spinner),pendingLocks && note(tr('lockPending')),dirty && note(tr('dirty')),dirty && button(tr('retry'),()=>run(step==='permissions'?'ledger':'audit'),!confirmed || pendingLocks,true)),
          state.error && h('div',{className:'fs-warn',role:'alert'},state.error),
          h('h2',{className:'fs-card-title',ref:top,tabIndex:-1},tr(step)),state.locate && button(`${tr('back')} · ${tr(step)}`,()=>go(step)),
          stage(),
          row(index>0 && button(tr('back'),()=>go(step==='history'?'source':PLAN_STAGES[index-1]),step!=='history' && !canVisit(PLAN_STAGES[index-1])),
            index>0 && index<7 && button(`${tr('next')} · ${tr(PLAN_STAGES[index+1])}`,()=>dirty?run(PLAN_STAGES[index+1]):go(PLAN_STAGES[index+1]),!confirmed || pendingLocks,true)))))
    }

    const PREP_STAGES = ["story", "screenplay", "breakdown", "plan", "assets", "prompts"]
    const VIDEO_LANGUAGES = [{id:"auto",zh:"中文优先（按模型适配）"},{id:"en",zh:"英文"},{id:"bilingual",zh:"中英双语"}]
    const MEDIA_PROFILES = {
      image: ["通用", "GPT Image", "Seedream", "Nano Banana", "FLUX", "Midjourney", "SDXL"],
      audio: ["通用", "ElevenLabs", "MiniMax Audio", "Fish Audio", "CosyVoice"],
      music: ["通用", "Suno", "Udio"],
    }

    function BibleReview({ t, result, state, patch, submit, save }) {
      const text = state.bibleText ?? JSON.stringify(result.asset_bible, null, 2)
      let bible, issue
      try {
        bible = JSON.parse(text)
        if (!bible?.world || typeof bible.world !== "object" || Array.isArray(bible.world) ||
            !["characters", "scenes", "props", "timeline"].every(key => Array.isArray(bible[key]))) issue = t("bible.shape")
      } catch { issue = t("bible.invalid") }
      const disabled = Boolean(issue || state.busy)
      const confirmed = !disabled && state.bibleConfirmed === true
      const draft = () => {
        const next = { ...result, asset_bible: bible, bible_confirmed: confirmed }
        delete next.visual_locks
        delete next.visual_errors
        delete next.timeline_frames
        return next
      }
      const frames = Array.isArray(result.timeline_frames) ? result.timeline_frames : []
      const display = value => typeof value === "number" || (typeof value === "string" && value.trim()) ? value : t("bible.unknown")
      return h(Card, { title: t("bible.title") }, h("div", { className: "fs-col" },
        h("p", null, t("bible.guide")),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("caption", null, t("bible.timeline")),
          h("thead", null, h("tr", null, ["ID", ...["date", "scene", "season", "age"].map(key => t(`bible.${key}`))].map(label => h("th", { key: label, scope: "col" }, label)))),
          h("tbody", null, frames.length ? frames.map((frame, i) => h("tr", { key: i },
            ...["id", "date", "scene", "season"].map(key => h("td", { key }, display(frame?.[key]))),
            h("td", null, Array.isArray(frame?.characters) ? frame.characters.map(c => `${display(c?.name)}: ${display(c?.age)}`).join(" · ") || "—" : t("bible.unknown"))))
            : h("tr", null, h("td", { colSpan: 5 }, t("bible.unknown")))))),
        result.issues?.length ? h(Pre, { value: result.issues }) : null,
        state.bibleText !== undefined && h("p", { className: "fs-warn" }, t("bible.changed")),
        h(Field, { label: t("bible.editor"), hint: t("bible.hint") }, h("textarea", {
          className: "fs-textarea fs-code", rows: 16, value: text, disabled: state.busy, spellCheck: false,
          "aria-label": t("bible.editor"), "aria-invalid": Boolean(issue),
          onChange: e => patch({ bibleText: e.target.value, bibleConfirmed: false }),
        })),
        issue && h("p", { role: "alert", className: "fs-error" }, issue),
        h("label", { className: "fs-check" }, h("input", { type: "checkbox", checked: confirmed, disabled,
          onChange: e => patch({ bibleConfirmed: e.target.checked }) }), t("bible.confirm")),
        h("div", { className: "fs-row" },
          h(Btn, { variant: "primary", disabled: !confirmed, onClick: () => confirmed && submit(draft()) }, `${t("prepare.next")} · ${t("prepare.screenplay")}`),
          h(Btn, { disabled, onClick: () => !disabled && save("json", JSON.stringify(draft(), null, 2), "_bible") }, t("bible.export")))))
    }

    // State lives on StudioPage, not in localStorage: changing tabs preserves
    // draft and in-flight work, without persisting pasted material to disk.
    function focusPreparationHandoff(node) {
      node?.focus({ preventScroll: true })
      node?.scrollIntoView({ block: "start" })
    }

    function PreparationDesk({ studio, state, setState }) {
      const { t, modelCatalog, project, modelSettings } = studio
      const { stage, input, busy, result, error } = state
      const [rules, setRules] = useState(null)
      const [bootstrapError, setBootstrapError] = useState("")
      useEffect(() => {
        let stopped = false
        apiStoryboardBootstrap().then(data => {
          if (!stopped) setRules(data.rules)
        }).catch(err => { if (!stopped) setBootstrapError(err.message) })
        return () => { stopped = true }
      }, [])
      const patch = values => setState(prev => ({ ...prev, ...values }))
      const edit = values => patch({ handedOff: state.handedOff && !("input" in values || "stage" in values),
        ...values, result: null, error: "", bibleText: undefined, bibleConfirmed: false })
      const importedWorld = useMemo(() => {
        if (!/^\s*(?:\{|```json)/i.test(input)) return null
        try {
          const data = parseStageInput(input)
          const source = data?.document || data?.project || data
          const world = source?.meta?.world_defaults || source?.world_defaults
          return world ? cleanWorld({ ...world, tone_style: world.tone_style || source.meta?.tone_style }) : null
        } catch { return null }
      }, [input])
      const deskWorld = state.world_defaults || importedWorld || {}
      const models = allModelOptions(modelCatalog)
      const defaultWriter = ({ story: modelSettings.narrative, screenplay: modelSettings.writer,
        breakdown: modelSettings.decompose, assets: modelSettings.assets })[stage] || modelSettings.shots || modelCatalog?.default
      const writer = models.find(item => item.key === (state.writer || selectionKey(defaultWriter))) || models[0]
      const video = stage !== "story" && stage !== "screenplay"
      const { profile, modes, modality, seconds, max } = promptProfile(rules, state.vendor, state.mode)
      const compare = ["plan", "prompts"].includes(stage)
      const alternatives = (rules?.vendors || []).filter(p => p.id !== profile?.id && p.modes?.includes(modality))
      const selected = compare ? alternatives.filter(p => state.compare?.includes(p.id)) : []
      const audio = state.audio_mode || "native_sync"
      const options = (label, value, list, change, hint = "") => h(Field, { label, hint },
        h("select", { className: "fs-select", "aria-label": label, value, disabled: busy,
          onChange: e => change(e.target.value) }, list.map(([id, name]) => h("option", { key: id, value: id }, name))))
      const preset = (field, list, label) => options(label, state[field], list.map(item => [item.id, item.zh || item.id]), value => edit({ [field]: value }))
      const latest = latestScreenplay(project)
      const projectShots = project?.shots?.length ? project.shots : latestBreakdownReport(project)?.shots
      const importFile = async event => {
        const file = event.target.files?.[0]
        event.target.value = ""
        if (!file) return
        patch({ busy: true, error: "" })
        try {
          if (!/\.(?:txt|md|markdown|json)$/i.test(file.name) || file.size > 2 * 1024 * 1024) throw new Error(t("prepare.badFile"))
          const text = await file.text()
          if (/\.json$/i.test(file.name)) JSON.parse(text)
          edit({ input: text, world_defaults: undefined })
        } catch (err) { patch({ error: err.message }) } finally { patch({ busy: false }) }
      }
      const run = async (intent="full") => {
        const keep=intent==="profile" && result?.readable_story
        patch({ busy: true, error: "", result: keep?result:null, handedOff: false })
        try {
          const source = keep ? {body:result.body,title:result.title,stage:"story",meta:result.meta,character_bios:result.character_bios,bio_version:result.bio_version} : parseStageInput(input)
          const meta = { delivery_kind: "prompt_text" }
          if(stage==="story"){
            if(state.requirement?.trim())meta.requirement=state.requirement.trim()
            if(state.duration?.trim())meta.duration=state.duration.trim()
          }
          if (state.world_defaults || importedWorld) {
            meta.world_defaults = cleanWorld(deskWorld)
            meta.tone_style = meta.world_defaults.tone_style
          }
          if (video) {
            if (!profile || !modality) throw new Error(t("workbench.needVendors"))
            Object.assign(meta, { vendors: [profile.id, ...selected.map(item => item.id)], modalities: [modality], aspect_ratio: state.aspect_ratio,
              audio_mode: audio, prompt_language: state.prompt_language || "auto", duration_budget: "auto", image_model: state.image_model, audio_model: state.audio_model,
              music_model: state.music_model, duration_max: null })
            if (state.limit) {
              const duration = Number(state.limit)
              if (!Number.isInteger(duration) || duration < 1 || duration > max) throw new Error(`${t("workbench.durationMax")}: ${seconds}`)
              meta.duration_max = duration
            }
          }
          const next = await postStoryboard("/prepare", { stage, input: source, meta,
            ...(stage==="story"?{readableStory:intent==="read",preserve_story:intent==="profile"}:{}),
            selection: writer?.selection || defaultWriter, polish: stage === "prompts" && state.polish })
          if (!next?.body && !next?.markdown && !next?.shots?.length && !next?.assets && !next?.variants?.length && !next?.issues?.length) throw new Error(t("prepare.badResult"))
          patch({ result: next, bibleText: undefined, bibleConfirmed: false })
        } catch (err) { patch({ error: err.message }) } finally { patch({ busy: false }) }
      }
      const nextStage = PREP_STAGES[PREP_STAGES.indexOf(stage) + 1]
      const handoff = (stage, data = result) => edit({ stage, input: JSON.stringify(data, null, 2), handedOff: true })
      const reviewBible = stage === "story" && result?.asset_bible != null && !["partial", "failed", "aborted", "error"].includes(String(result.status).toLowerCase())
      const save = (format, text, suffix = "") => {
        const name = `${result.title || stage}${suffix}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 90)
        if (!downloadText(`${name}.${format}`, text, format === "md" ? "text/markdown;charset=utf-8" : "application/json")) patch({ error: t("prepare.downloadError") })
      }
      const blocked = ["partial", "blocked", "failed", "aborted", "error"].includes(String(result?.status || "").toLowerCase())
      const markdown = result?.markdown || (typeof result?.body === "string" ? result.body : "")
      return h("div", { className: "fs-wrap" },
        h(Card, { title: t("prepare.title"), subtitle: t("prepare.hint") },
          h("div", { className: "fs-col" },
            state.handedOff && h("div", { className: "fs-notice", "data-kind": "ok", role: "status", tabIndex: -1, ref: focusPreparationHandoff },
              h("div", { className: "fs-notice-text" },
                h("strong", null, t("prepare.loaded"), t(`prepare.${stage}`)),
                h("div", null, t("prepare.continue")))),
            h("div", { className: "fs-form-grid" },
              options(t("prepare.stage"), stage, PREP_STAGES.map(key => [key, t(`prepare.${key}`)]), value => edit({ stage: value })),
              options(t("prepare.writer"), writer?.key || "", models.length ? models.map(item => [item.key, item.label]) : [["", selectionKey(defaultWriter) || t("ai.noModels")]], value => edit({ writer: value }))),
            h("div", { className: "fs-row" },
              h(Field, { label: t("prepare.import") }, h("input", { type: "file", accept: ".txt,.md,.markdown,.json", disabled: busy, onChange: importFile })),
              latest?.body && h(Btn, { disabled: busy, onClick: () => edit({ input: JSON.stringify({title:latest.title,body:latest.body,
                asset_bible:project.story_development?.bible?.asset_bible || latest.asset_bible,
                visual_locks:latest.visual_locks,knownAssets:workbenchSeedFromProject(project).knownAssets,
                bible:project.story_development?.bible},null,2), stage: "breakdown", world_defaults: projectWorld(project) }) }, t("prepare.useScript")),
              project && h(Btn, { disabled: busy, onClick: () => edit({ world_defaults: projectWorld(project) }) }, t("world.import")),
              projectShots?.length ? h(Btn, { disabled: busy, onClick: () => edit({ stage: "plan", world_defaults: projectWorld(project), input: JSON.stringify({ title: project.name,
                shots: projectShots.map(planShotFrom), known: workbenchSeedFromProject(project).knownAssets }, null, 2) }) }, t("prepare.useShots")) : null),
            h(Field, { label: t("prepare.input") }, h("textarea", { className: "fs-textarea fs-code", rows: 10, value: input,
              disabled: busy, "aria-label": t("prepare.input"), onChange: e => edit({ input: e.target.value, ...(/^\s*(?:\{|```json)/i.test(e.target.value) ? {world_defaults:undefined} : {}) }) })),
            h(WorldPresetDatalists, { rules }),
            h(WorldEditor, { t, scope: stage, value: deskWorld, disabled: busy, onChange: world_defaults => edit({ world_defaults }) }),
            video && (bootstrapError ? h("p", { className: "fs-error" }, bootstrapError) : !rules ? h(Spinner) : h("div", { className: "fs-form-grid" },
              options(t("prepare.video"), profile?.id || "", (rules.vendors || []).map(item => [item.id, `${item.zh || item.en} · ${item.id}`]),
                value => edit({ vendor: value, mode: "", limit: "", compare: [] }), seconds ? `${seconds} s` : ""),
              options(t("workbench.modalities"), modality, modes.map(item => [item.id, item.zh || item.id]), value => edit({ mode: value, compare: [] })),
              preset("aspect_ratio", rules.aspects || [], t("workbench.aspect")),
              options(t("workbench.audio"), audio, (rules.audioModes || []).map(item => [item.id, item.zh]), value => edit({ audio_mode: value }), profile?.supports_audio === false ? "此模型不支持原生语音；有台词请换模型或明确选后配。" : ""),
              stage === "prompts" && options("视频提示词语言", state.prompt_language || "auto", VIDEO_LANGUAGES.map(item => [item.id, item.zh]), value => edit({ prompt_language: value }), "资产固定中英双语。跨语种导出会调用所选模型翻译并复核，台词保持原文。"),
              h(Field, { label: t("workbench.durationMax") }, h("input", { type: "number", min: 1, max, step: 1, className: "fs-input", value: state.limit,
                placeholder: t("prepare.baseline"), disabled: busy, onChange: e => edit({ limit: e.target.value }) })),
              ...Object.entries(MEDIA_PROFILES).filter(([kind]) => kind !== "audio" || audio === "silent_for_dubbing").map(([kind, names]) => options(t(`prepare.${kind}`), state[`${kind}_model`], names.map(name => [name, name]), value => edit({ [`${kind}_model`]: value }))))),
            compare && alternatives.length > 0 && h("details", { className: "fs-details" },
              h("summary", null, `${t("prepare.compare")} · ${selected.length}`),
              h("div", { className: "fs-check-list" }, alternatives.map(item => h("label", { key: item.id, className: "fs-check" },
                h("input", { type: "checkbox", checked: selected.includes(item), disabled: busy, onChange: e => edit({ compare: e.target.checked
                  ? [...(state.compare || []), item.id] : state.compare.filter(id => id !== item.id) }) }), item.id)))),
            stage === "prompts" && h("label", { className: "fs-check" }, h("input", { type: "checkbox", checked: state.polish, disabled: busy,
              onChange: e => edit({ polish: e.target.checked }) }), t("prepare.polish")),
            stage==="story" && h("div",{className:"fs-form-grid"},
              h(Field,{label:t("ai.duration")},h("input",{className:"fs-input",disabled:busy,value:state.duration||"",placeholder:"60-90 秒",onChange:e=>edit({duration:e.target.value})})),
              h(Field,{label:t("ai.writerRequirement")},h("input",{className:"fs-input",disabled:busy,value:state.requirement||"",onChange:e=>edit({requirement:e.target.value})}))),
            h("div", { className: "fs-row" },
              stage==="story" && h(Btn,{variant:"primary",disabled:busy||!input.trim(),onClick:()=>run("read")},t("prepare.readStory")),
              stage==="story" && !result?.readable_story && h(Btn,{disabled:busy||!input.trim(),onClick:()=>run("profile")},t("prepare.profileOnly")),
              h(Btn, { variant: stage==="story"?undefined:"primary", onClick: ()=>run(), disabled: busy || !input.trim() || (video && !modality) }, busy ? t("prepare.waiting") : t("prepare.run"))),
            error && h("p", { role: "alert", className: "fs-error" }, error))),
        stage==="story" && result?.character_bios?.length>0 && h("details",{className:"fs-details"},h("summary",null,t("storyDev.bios")),h(Pre,{value:bioText(result.character_bios,t)})),
        reviewBible && h(BibleReview, { t, result, state, patch, save, submit: data => handoff("screenplay", data) }),
        result && h(Card, { title: reviewBible ? t("bible.original") : result.title || t("prepare.result") },
          h("div", { className: "fs-row" },
            h(Badge, { tone: blocked ? "error" : toneForStatus(result.status) }, result.status || "draft"),
            video && h(Badge, null, `${result.meta?.vendors?.join(" / ") || profile?.id} · ${result.meta?.modalities?.join(" / ") || modality}`),
            markdown && h(Btn, { onClick: () => save("md", markdown) }, t("workbench.exportMd")),
            h(Btn, { onClick: () => save("json", JSON.stringify(result, null, 2)) }, t("workbench.exportJson")),
            result.readable_story && stage==="story" && !blocked && h(Btn,{variant:"primary",disabled:busy,onClick:()=>run("profile")},t("prepare.keepStory")),
            !result.readable_story && !reviewBible && !blocked && nextStage && h(Btn, { variant: "primary", onClick: () => handoff(nextStage) }, `${t("prepare.next")} · ${t(`prepare.${nextStage}`)}`),
            !blocked && stage === "prompts" && h(Btn, { onClick: () => handoff("plan") }, t("prepare.replan"))),
          blocked && h("p", { className: "fs-warn" }, t("prepare.review")),
          ...(Array.isArray(result.variants) ? result.variants : []).filter(v => v.markdown).map(v => h(Btn, { key: `${v.vendor}-${v.modality}`,
            onClick: () => save("md", v.markdown, `_${v.vendor}_${v.modality}`) }, `${t("prepare.exportVariant")} · ${v.vendor} · ${v.modality}`)),
          !reviewBible && result.issues?.length ? h(Pre, { value: result.issues }) : null,
          h(Pre, { value: markdown || result }),
          markdown && h("details", { className: "fs-details" }, h("summary", null, t("viewRaw")), h(Pre, { value: result }))))
    }

    function WorkbenchSection({ studio, stageTab = "setup" }) {
      const { t, notify, modelSettings, goTab, project, storyboardProjects, refreshStoryboardProjects, setConstraintAudit, setConstraintAudits } = studio
      const [bootstrap, setBootstrap] = useState(null)
      const [meta, setMeta] = useState(null)
      const [script, setScript] = useState("")
      const [title, setTitle] = useState("")
      const [useLocked, setUseLocked] = useState(true)
      const [assets, setAssets] = useState(null)
      const [shots, setShots] = useState([])
      const [frameImages, setFrameImages] = useState([])
      const [exportBusy, setExportBusy] = useState(false)
      const [frameDecisionBusy, setFrameDecisionBusy] = useState("")
      const [frameDecisionNotes, setFrameDecisionNotes] = useState({})
      const [notices, setNotices] = useState([])
      const [constraintPreflight, setConstraintPreflight] = useState([])
      const [constraintPostflight, setConstraintPostflight] = useState(null)
      const [constraintPreflightOpen, setConstraintPreflightOpen] = useState(false)
      const [constraintManualBusy, setConstraintManualBusy] = useState(false)
      const [constraintManualError, setConstraintManualError] = useState("")
      const [stage, setStage] = useState("")
      const [generating, setGenerating] = useState(false)
      const [error, setError] = useState("")
      const [data, setData] = useState(null)
      const [projectId, setProjectId] = useState("")
      const [saving, setSaving] = useState(false)
      const [redraw, setRedraw] = useState({})
      const [redrawing, setRedrawing] = useState("")
      const [recommendations, setRecommendations] = useState({})
      const [recommending, setRecommending] = useState("")
      const [vendorReasons, setVendorReasons] = useState({})
      const [assetEdit, setAssetEdit] = useState(null)
      const [knownAssets, setKnownAssets] = useState(null)
      const [planShots, setPlanShots] = useState([])
      const [usePlan, setUsePlan] = useState(true)
      const [backfilled, setBackfilled] = useState(false)
      const [crewBrief, setCrewBrief] = useState("")
      const [crewRefresh, setCrewRefresh] = useState(0)
      const wbTab = stageTab
      const [generatedDuration, setGeneratedDuration] = useState(null)
      const [generationProgress, setGenerationProgress] = useState(null)
      const autoSyncRef = useRef("")
      const filmProjectId = project ? project.project_id : ""
      const rememberDuration = (sourceMeta) => setGeneratedDuration(sourceMeta
        ? { budget: sourceMeta.duration_budget || "auto", max: sourceMeta.duration_max ?? null }
        : null)

      useEffect(() => {
        if (!filmProjectId) {
          setCrewBrief("")
          return undefined
        }
        let cancelled = false
        apiCrewState(filmProjectId).then((payload) => {
          if (cancelled) return
          const outputs = payload && payload.outputs ? payload.outputs : {}
          const brief = [["03", "人物关系"], ["04", "总导演"], ["05", "摄影指导"], ["06", "表演指导"], ["07", "角色造型"], ["09", "道具与服装"]]
            .map(([id, label]) => {
              const data = outputs[id] && outputs[id].data
              if (!data) return ""
              const text = JSON.stringify(data)
              return `【${id} ${label}】\n${text.length > 6000 ? text.slice(0, 6000) : text}`
            })
            .filter(Boolean)
            .join("\n\n")
          setCrewBrief(brief)
        }).catch(() => { if (!cancelled) setCrewBrief("") })
        return () => { cancelled = true }
      }, [filmProjectId, crewRefresh])

      useEffect(() => {
        let cancelled = false
        apiStoryboardBootstrap()
          .then((payload) => {
            if (cancelled) return
            setBootstrap(payload)
            setData(payload.data || null)
            const rules = payload.rules || {}
            const stored = loadWorkbenchMeta()
            const storedGenre = Array.isArray(stored.genres)
              ? stored.genres.find((id) => (rules.genres || []).some((item) => item.id === id))
              : ""
            const storedStyle = (rules.styles || []).some((item) => item.id === stored.style) ? stored.style : ""
            const target = promptProfile(rules, stored.vendors?.[0], stored.modalities?.[0])
            setMeta({
              genres: [storedGenre || preferredRuleId(rules.genres, DEFAULT_GENRE_KEY)].filter(Boolean),
              style: storedStyle || preferredRuleId(rules.styles, DEFAULT_STYLE_KEY),
              duration_budget: stored.duration_budget || "auto",
              duration_max: null,
              delivery_kind: "prompt_text",
              aspect_ratio: stored.aspect_ratio || "16:9",
              // Keep dialogue/monologue by default; silent_for_dubbing is an
              // explicit choice, not the default for a script with lines.
              audio_mode: stored.audio_mode || "native_sync",
              prompt_language: stored.prompt_language || "auto",
              vendors: target.profile ? [target.profile.id] : [],
              modalities: target.modality ? [target.modality] : [],
              world_defaults: projectWorld(project),
              production_findings: Array.isArray(project?.analysis_reports?.at(-1)?.constraint_preflight?.findings) ? project.analysis_reports.at(-1).constraint_preflight.findings : [],
              constraintModel: modelSettings.constraint || modelSettings.decompose || modelSettings.shots || null,
            })
          })
          .catch((failure) => {
            if (!cancelled) setError(failure.message)
          })
        return () => { cancelled = true }
      }, [])

      // Entering the lab should already have the current project's approved
      // screenplay, extracted entities and shot plan. Prefer an existing
      // Storyboard lab document linked to the film project.
      useEffect(() => {
        if (!bootstrap || !project) return undefined
        const shotCount = decompositionShots(project).length
        const screenplayCount = Array.isArray(project.screenplays) ? project.screenplays.length : 0
        const key = `${project.project_id}:${(bootstrap.data && bootstrap.data.projects ? bootstrap.data.projects.length : 0)}:${shotCount}:${screenplayCount}:${JSON.stringify(projectWorld(project))}`
        if (autoSyncRef.current === key) return undefined
        autoSyncRef.current = key
        const projects = (bootstrap.data && Array.isArray(bootstrap.data.projects)) ? bootstrap.data.projects : []
        const linked = projects.find((item) => item.filmProjectId === project.project_id)
        if (linked) {
          let cancelled = false
          getStoryboard(`/project?id=${encodeURIComponent(linked.id)}`)
            .then((result) => {
              if (cancelled) return
              const stored = result.project || {}
              const seed = workbenchSeedFromProject(project)
              setProjectId(stored.id || "")
              setTitle(stored.title || "")
              setScript(seed.script || stored.script || "")
              if (stored.meta || seed.world_defaults) {
                const effectiveWorld = cleanWorld({ ...seed.world_defaults, ...stored.meta?.world_defaults })
                const currentSelection = loadWorkbenchMeta().settingsProjectId === project.project_id
                setMeta((current) => ({
                  ...current,
                  ...stored.meta,
                  ...(currentSelection ? current : {}),
                  delivery_kind: "prompt_text",
                  world_defaults: effectiveWorld,
                  tone_style: effectiveWorld.tone_style || stored.meta?.tone_style || "",
                }))
                if (stored.meta) rememberDuration(stored.meta)
              }
              setAssets(stored.assets || null)
              const changed = seed.script && stored.script && seed.script.trim() !== stored.script.trim()
              setShots(!changed && Array.isArray(stored.shots) ? stored.shots : [])
              setFrameImages(!changed && Array.isArray(stored.frame_images) ? stored.frame_images : [])
              if (changed) { setAssets(null); setProjectId("") }
              setNotices([])
              setError(changed ? "剧本已变化，旧版分镜未自动套用。请按新版重新生成。" : "")
              setKnownAssets(seed.knownAssets)
              setPlanShots(seed.planShots)
              setBackfilled(false)
            })
            .catch(failure => { if (!cancelled) setError(failure.message) })
          return () => { cancelled = true }
        }
        const seed = workbenchSeedFromProject(project)
        setMeta(current => ({ ...current, world_defaults: seed.world_defaults, tone_style: seed.world_defaults.tone_style }))
        if (!seed.script && seed.planShots.length === 0) return undefined
        setTitle(seed.title)
        setScript(seed.script)
        setKnownAssets(seed.knownAssets)
        setPlanShots(seed.planShots)
        setFrameImages([])
        return undefined
      }, [bootstrap, project])

      if (!bootstrap || !meta) {
        return h("div", { className: "fs-wrap" },
          h(Card, { title: t("tab.workbench") },
            error
              ? h("p", { className: "fs-error" }, error)
              : h("p", { className: "fs-muted" }, t("workbench.loadingRules"))))
      }

      const rules = bootstrap.rules || {}
      const target = promptProfile(rules, meta.vendors?.[0], meta.modalities?.[0])
      const assetsModel = modelSettings.assets || modelSettings.optimize || bootstrap.selection || null
      const shotsModel = modelSettings.shots || modelSettings.optimize || bootstrap.selection || null
      const redrawModel = modelSettings.redraw || shotsModel
      const modelLabel = (selection) => selection ? `${selection.provider}/${selection.model}` : t("workbench.noModel")
      const labelOf = (item) => item.zh || item.en || item.id
      const toggleList = (key, id) => setMeta((current) => {
        const list = current[key] || []
        return { ...current, [key]: list.includes(id) ? list.filter((item) => item !== id) : [...list, id] }
      })
      const checkItem = (list, key, item) => h("label", { key: item.id, className: "fs-check" },
        h("input", {
          type: "checkbox",
          checked: list.includes(item.id),
          onChange: () => toggleList(key, item.id),
        }),
        h("span", null, labelOf(item), item.status_badge ? " · "+item.status_badge : ""))
      const selectOptions = (items, value, onChange) => h("select", {
        className: "fs-select",
        value,
        onChange: (event) => onChange(event.target.value),
      }, (items || []).map((item) => h("option", { key: item.id, value: item.id }, labelOf(item))))

      const reload = async () => {
        try {
          const payload = await apiStoryboardBootstrap()
          setBootstrap(payload)
          setData(payload.data || null)
        } catch (failure) {
          setError(failure.message)
        }
      }
      const payloadMeta = (sourceMeta = meta) => ({
        ...(sourceMeta || {}),
        world_defaults: cleanWorld(sourceMeta.world_defaults),
        tone_style: sourceMeta.world_defaults?.tone_style?.trim() || sourceMeta.tone_style || "",
        delivery_kind: "prompt_text",
        filmProjectId: sourceMeta.filmProjectId || project?.project_id,
        filmProjectName: sourceMeta.filmProjectName || project?.name,
      })
      const currentPayload = () => ({ title: title.trim(), script, meta: payloadMeta(), assets, shots })
      const fileBase = () => (title.trim() || "storyboard").replace(/[\\/:*?"<>|]/g, "_")

      const syncFromProject = async () => {
        if (!project) {
          notify("error", t("workbench.backfillNeedProject"))
          return
        }
        const linked = (storyboardProjects || []).find((item) => item.filmProjectId === project.project_id)
        if (linked) {
          await loadProject(linked)
          return
        }
        const seed = workbenchSeedFromProject(project)
        setTitle(seed.title)
        setScript(seed.script)
        setKnownAssets(seed.knownAssets)
        setPlanShots(seed.planShots)
        setMeta(current => ({ ...current, world_defaults: seed.world_defaults, tone_style: seed.world_defaults.tone_style }))
        setNotices([])
        setBackfilled(false)
        notify("ok", t("workbench.synced"))
      }

      const loadProject = async (summary) => {
        try {
          const result = await getStoryboard(`/project?id=${encodeURIComponent(summary.id)}`)
          const stored = result.project
          setProjectId(stored.id || "")
          setTitle(stored.title || "")
          setScript(stored.script || "")
          if (stored.meta) {
            const inherited = project && stored.meta.filmProjectId === project.project_id ? projectWorld(project) : {}
            const world = cleanWorld({ ...inherited, ...stored.meta.world_defaults })
            world.tone_style ||= stored.meta.tone_style || ""
            setMeta(current => ({ ...current, ...stored.meta, world_defaults: world, tone_style: world.tone_style, delivery_kind: "prompt_text", filmProjectId: stored.meta.filmProjectId || "" }))
            rememberDuration(stored.meta)
          }
          setAssets(stored.assets || null)
          setShots(Array.isArray(stored.shots) ? stored.shots : [])
          setFrameImages(Array.isArray(stored.frame_images) ? stored.frame_images : [])
          setNotices([])
          setError("")
          if (project && stored.meta && stored.meta.filmProjectId === project.project_id) {
            const seed = workbenchSeedFromProject(project)
            setKnownAssets(seed.knownAssets)
            setPlanShots(seed.planShots)
          } else {
            setKnownAssets(null)
            setPlanShots([])
          }
          setBackfilled(false)
          notify("ok", t("workbench.loaded"))
        } catch (failure) {
          notify("error", failure.message)
        }
      }
      const saveProject = async () => {
        if (!script.trim() && !shots.length) {
          notify("error", t("workbench.needScript"))
          return
        }
        setSaving(true)
        try {
          const result = await postStoryboard("/project", {
            id: projectId || undefined,
            ...currentPayload(),
          })
          setProjectId(result.project.id)
          setData((current) => ({ ...(current || {}), projects: result.projects }))
          notify("ok", t("workbench.savedProject"))
          if (refreshStoryboardProjects) await refreshStoryboardProjects()
        } catch (failure) {
          notify("error", failure.message)
        } finally {
          setSaving(false)
        }
      }
      const deleteProject = async (id) => {
        try {
          const result = await postStoryboard("/project/delete", { id })
          setData((current) => ({ ...(current || {}), projects: result.projects }))
          if (projectId === id) setProjectId("")
          notify("ok", t("workbench.removed"))
          if (refreshStoryboardProjects) await refreshStoryboardProjects()
        } catch (failure) {
          notify("error", failure.message)
        }
      }
      const exportJson = () => {
        if (!script.trim() && !shots.length) {
          notify("error", t("workbench.needScript"))
          return
        }
        downloadText(`${fileBase()}.json`, JSON.stringify({ id: projectId || undefined, ...currentPayload() }, null, 2))
      }
      const exportMarkdown = async () => {
        setExportBusy(true)
        try {
          const vendors = new Set(shots.map(s => s.selected_vendor_profile || meta.vendors?.[0]))
          const modes = new Set(shots.map(s => s.selected_modality || meta.modalities?.[0] || s.ai_mode))
          if (vendors.size > 1 || modes.size > 1) throw new Error("镜头使用了不同模型或模态，请在独立生产中分模型导出。")
          const [vendor] = vendors, [modality] = modes
          if (!vendor || !modality || !shots.length) throw new Error(t("workbench.noPromptYet"))
          const { markdown, structured } = await postStoryboard("/prompt-pack", {
            title, meta: payloadMeta(), shots, assets, vendor, modality, delivery_kind: "prompt_text",
          })
          if (!markdown?.trim()) throw new Error(t("prepare.badResult"))
          const draft = structured?.draft || structured?.format_check?.ok === false
          const name = `${fileBase()}_${vendor}_${modality}_分镜提示词包${draft ? "_草稿" : ""}.md`.replace(/[\\/:*?"<>|]/g, "_")
          if (!downloadText(name, markdown, "text/markdown;charset=utf-8")) throw new Error(t("prepare.downloadError"))
          if (draft) notify("error", t("prepare.review"))
        } catch (err) { notify("error", err.message) } finally { setExportBusy(false) }
      }
      const lockAsset = async (kind, asset) => {
        try {
          const result = await postStoryboard("/asset", { kind, asset, projectId: projectId || undefined })
          setData((current) => ({ ...(current || {}), assets: result.assets }))
          setAssets((current) => current
            ? { ...current, [kind]: (current[kind] || []).map((item) => item.name === asset.name ? { ...item, is_existing: true } : item) }
            : current)
          notify("ok", t("workbench.locked"))
        } catch (failure) {
          notify("error", failure.message)
        }
      }
      const unlockAsset = async (kind, name) => {
        try {
          const result = await postStoryboard("/asset", { action: "unlock", kind, name })
          setData((current) => ({ ...(current || {}), assets: result.assets }))
          notify("ok", t("workbench.unlock"))
        } catch (failure) {
          notify("error", failure.message)
        }
      }
      const saveAssetEdit = async () => {
        if (!assetEdit || !assets) return
        const { kind, id, prompt, ethnicity, cultural_style } = assetEdit
        const nextAssets = {
          ...assets,
          [kind]: (assets[kind] || []).map((item) => (item.id === id
            ? {
              ...item,
              prompt,
              ...(kind === "characters" ? { ethnicity: String(ethnicity ?? "").trim(), cultural_style: String(cultural_style ?? "").trim() } : {}),
            }
            : item)),
        }
        setAssets(nextAssets)
        const target = (nextAssets[kind] || []).find((item) => item.id === id)
        setAssetEdit(null)
        if (target?.is_existing) {
          try {
            const result = await postStoryboard("/asset", { kind, asset: target, projectId: projectId || undefined })
            setData((current) => ({ ...(current || {}), assets: result.assets }))
          } catch (failure) {
            notify("error", failure.message)
            return
          }
        }
        notify("ok", t("workbench.assetUpdated"))
      }
      const redrawShot = async (shot, index) => {
        if (!redrawModel) {
          notify("error", t("workbench.noModel"))
          return
        }
        const key = String(shot.shot_id)
        setRedrawing(key)
        try {
          const result = await postStoryboard("/shot", {
            meta,
            assets,
            shot,
            previous: index > 0 ? shots[index - 1] : undefined,
            next: index < shots.length - 1 ? shots[index + 1] : undefined,
            instruction: redraw[key] || "",
            selection: redrawModel,
          })
          setShots((current) => current.map((item, position) => (position === index ? result.shot : item)))
          setBackfilled(false)
          notify("ok", t("workbench.redrew"))
        } catch (failure) {
          notify("error", failure.message)
        } finally {
          setRedrawing("")
        }
      }

      const decideKeyframePair = async (shot, decision) => {
        const shotKey = String(shot.shot_id || shot.id || "")
        if (!projectId) return
        setFrameDecisionBusy(shotKey)
        try {
          const result = await postStoryboard("/keyframes/decision", {
            project_id: projectId,
            shot_id: shotKey,
            decision,
            note: frameDecisionNotes[shotKey] || "",
          })
          const updated = new Map((result.frame_images || []).filter(Boolean).map((item) => [item.frame_id, item]))
          setFrameImages((current) => current.map((item) => updated.get(item.frame_id) || item))
          notify("ok", decision === "approved" ? t("workbench.frameApproved") : t("workbench.frameReject"))
          if (refreshStoryboardProjects) void refreshStoryboardProjects()
        } catch (failure) {
          notify("error", failure.message || String(failure))
        } finally {
          setFrameDecisionBusy("")
        }
      }

      const recommendShot = async (shot) => {
        const key = String(shot.shot_id || shot.id)
        setRecommending(key)
        try {
          const result = await postStoryboard("/recommend", {
            delivery_kind: "prompt_text",
            project_id: projectId,
            shot,
            assets: assets || {},
            modality: shot.ai_mode || meta?.modalities?.[0] || "",
            aspect: meta?.aspect_ratio || "16:9",
            audio_mode: shot.audio_mode || meta?.audio_mode || "native_sync",
            genre: (meta?.genres || []).join(","),
          })
          setRecommendations((current) => ({ ...current, [key]: result }))
        } catch (failure) {
          notify("error", failure.message || String(failure))
        } finally {
          setRecommending("")
        }
      }

      const chooseVendor = async (shot, profile, recommendation) => {
        const key = String(shot.shot_id || shot.id)
        const isRecommended = profile?.profile === recommendation?.recommended?.profile
        const reason = vendorReasons[key] || ""
        if (!isRecommended && !reason) {
          notify("error", t("workbench.overrideNeedReason"))
          return
        }
        try {
          const result = await postStoryboard("/choose-vendor", {
            delivery_kind: "prompt_text",
            project_id: projectId,
            shot_id: key,
            profile_id: profile.profile,
            decision: isRecommended ? "recommended" : "override",
            reason,
            modality: recommendation.modality,
            aspect: meta?.aspect_ratio || "16:9",
            audio_mode: shot.audio_mode || meta?.audio_mode || "native_sync",
          })
          const { compilation, shot: updated } = result
          const mode = compilation?.modality || recommendation.modality
          if (compilation?.status !== "success" || !compilation.compiled_prompt) throw new Error(t("workbench.noPromptYet"))
          setShots((current) => current.map((item) => String(item.shot_id || item.id) === key ? {
            ...updated, selected_modality: mode, selected_vendor_profile: profile.profile,
            prompts: { ...updated.prompts, [mode]: { ...updated.prompts?.[mode], [profile.profile]: compilation.compiled_prompt } },
          } : item))
          setBackfilled(false)
          notify("ok", `${t("workbench.useVendor")}: ${profile.profile}`)
        } catch (failure) {
          notify("error", failure.message || String(failure))
        }
      }


      const backfillPrompts = async () => {
        const fail = (message) => {
          setError(message)
          notify("error", message)
        }
        if (!project) {
          fail(t("workbench.backfillNeedProject"))
          return
        }
        if (meta.filmProjectId && meta.filmProjectId !== project.project_id) {
          fail("当前分镜属于其他项目，请切换到原项目再回填。")
          return
        }
        if (shots.length === 0) {
          fail(t("workbench.noPromptYet"))
          return
        }
        const targets = decompositionShots(project)
        const wanted = targets.length > 0 ? targets : (project.shots || [])
        if (wanted.length !== shots.length) {
          fail(t("workbench.backfillMismatch", { project: wanted.length, generated: shots.length }))
          return
        }
        try {
          const patches = storyboardPatches(wanted, shots, meta)
          await apiCall("film_apply_shot_prompts", { project_id: project.project_id }, { shots: patches })
        } catch (error) {
          fail(error.message)
          return
        }
        setError("")
        setBackfilled(true)
        goTab("wb-continuity")
        notify("ok", t("workbench.backfilled", { count: shots.length }))
        await studio.refresh({ silent: true })
      }

      const run = async (metaOverride) => {
        const activeMeta = { ...meta, ...metaOverride, delivery_kind: "prompt_text" }
        if (activeMeta.filmProjectId && activeMeta.filmProjectId !== project?.project_id) {
          notify("error", "当前分镜属于其他项目，请先切换到原项目。")
          return
        }
        if (!script.trim() && !(usePlan && planShots.length)) {
          notify("error", t("workbench.needScript"))
          return
        }
        if (activeMeta.genres.length === 0) {
          notify("error", t("workbench.needGenres"))
          return
        }
        if (!activeMeta.vendors?.length) activeMeta.vendors = ["seedance25@vercel-gateway"]
        if (!activeMeta.modalities?.length) activeMeta.modalities = [promptProfile(rules,activeMeta.vendors[0]).modality]
        if (!assetsModel || !shotsModel) {
          notify("error", t("workbench.noModel"))
          return
        }
        setGenerating(true)
        setAssets(null)
        setShots([])
        setFrameImages([])
        setRecommendations({})
        setNotices([])
        setError("")
        setStage("")
        setGenerationProgress(null)
        setBackfilled(false)
        setConstraintPreflight([])
        setConstraintPreflightOpen(false)
        setConstraintPostflight(null)
        setConstraintManualError("")
        const knownCount = knownAssets
          ? (knownAssets.characters || []).length + (knownAssets.scenes || []).length + (knownAssets.props || []).length
          : 0
        let streamedAssets = false
        let streamedShots = 0
        try {
          rememberDuration(activeMeta)
          await streamStoryboard({
            script,
            meta: {
              ...activeMeta,
              ...payloadMeta(activeMeta),
              title: title.trim(),
              useLockedAssets: useLocked,
              projectId: projectId || undefined,
            },
            knownAssets: knownCount > 0 ? knownAssets : undefined,
            planShots: usePlan && planShots.length > 0 ? planShots : undefined,
            crewBrief: crewBrief || undefined,
            selectionAssets: assetsModel,
            selectionShots: shotsModel,
          }, (event) => {
            if (event.type === "start") {
              if (event.projectId) setProjectId(event.projectId)
              if (Array.isArray(event.constraintPreflight)) {
                setConstraintPreflight(event.constraintPreflight)
                setConstraintPreflightOpen(true)
              }
            } else if (event.type === "constraint-audit") {
              setConstraintPostflight(event.audit)
            } else if (event.type === "stage") setStage(event.detail || event.stage || "")
            else if (event.type === "progress") setGenerationProgress(event)
            else if (event.type === "assets") {
              streamedAssets = true
              setAssets(event.assets)
            } else if (event.type === "shot") {
              streamedShots += 1
              setShots((current) => [...current, event.shot])
            } else if (event.type === "done") {
              setGenerationProgress(null)
              setNotices(event.notices || [])
              if (streamedShots === 0) {
                setError(t("workbench.noShotsGenerated"))
                goTab("wb-assets")
                return
              }
              goTab("wb-shots")
              if (event.project?.id) setProjectId(event.project.id)
              const partial = ["partial", "blocked", "failed"].includes(event.generation_status) || event.project?.meta?.partial
              if (partial) setError(t("prepare.review"))
              notify(partial ? "error" : "ok", partial ? t("prepare.review") : t("workbench.saved"))
              void reload()
              if (refreshStoryboardProjects) void refreshStoryboardProjects()
            } else if (event.type === "error") {
              setError(event.message)
            }
          })
        } catch (failure) {
          if (streamedShots > 0 || streamedAssets) {
            setError(t("workbench.networkPartial", { shots: streamedShots }))
            if (refreshStoryboardProjects) void refreshStoryboardProjects()
          } else {
            setError(failure.message)
          }
        } finally {
          setGenerating(false)
          setStage("")
        }
      }

      const reviewGeneratedContinuity = async () => {
        if (!shots.length) {
          setConstraintManualError(t("workbench.noShotsGenerated"))
          return
        }
        const text = JSON.stringify({ script, assets, shots }, null, 2)
        setConstraintManualBusy(true)
        setConstraintManualError("")
        try {
          const result = await postStoryboard("/audit", {
          stage: "continuity",
          text,
          project_id: project?.project_id || "",
          context: { script, assets, shots, world_defaults: meta.world_defaults || {} },
          selection: meta?.constraintModel || undefined,
        })
          const audit = result.result || result
          setConstraintPostflight(audit)
          setConstraintAudit(audit)
          const rows = await loadProductionAudits(project?.project_id || "").catch(() => [])
          setConstraintAudits(rows.length ? rows : [audit])
          notify("ok", `${t("constraint.manual")}: ${t(`constraint.status.${audit.status}`)}`)
        } catch (failure) {
          setConstraintManualError(failure.message || String(failure))
        } finally {
          setConstraintManualBusy(false)
        }
      }

      const regenerateWithDialogue = () => {
        if (generating) return
        const next = { ...meta, audio_mode: "native_sync" }
        setMeta(next)
        void run(next)
      }

      const cards = []
      const linkedStoryboard = (storyboardProjects || []).find((item) => project && item.filmProjectId === project.project_id)
      const knownCounts = knownAssets
        ? {
          characters: (knownAssets.characters || []).length,
          scenes: (knownAssets.scenes || []).length,
          props: (knownAssets.props || []).length,
        }
        : { characters: 0, scenes: 0, props: 0 }
      const flowStep = shots.length === 0 ? 0 : backfilled ? 2 : 1
      const durationChanged = Boolean(generatedDuration) && (
        generatedDuration.budget !== meta.duration_budget
        || String(generatedDuration.max ?? "") !== String(meta.duration_max ?? "")
      )
      const timingWarnings = durationChanged ? 0 : shots.filter((shot) => shot.timing_warning).length
      const fieldWarnings = shots.filter((shot) => Array.isArray(shot.missing_fields) && shot.missing_fields.length > 0).length
      const selectedGenreLabel = (rules?.genres || []).find((item) => item.id === meta.genres?.[0])?.zh || t("workbench.none")
      const selectedStyleLabel = (rules?.styles || []).find((item) => item.id === meta.style)?.zh || t("workbench.none")
      const selectedDurationLabel = (rules?.durations || []).find((item) => item.id === meta.duration_budget)?.zh || meta.duration_budget
      const selectedAspectLabel = (rules?.aspects || []).find((item) => item.id === meta.aspect_ratio)?.zh || meta.aspect_ratio
      const selectedAudioLabel = (rules?.audioModes || []).find((item) => item.id === meta.audio_mode)?.zh || meta.audio_mode
      const topAction = generating
        ? h(Btn, { variant: "primary", disabled: true }, t("workbench.generating"))
        : !project
          ? h(Btn, { variant: "primary", disabled: true }, t("workbench.noLink"))
          : stageTab === "setup" || stageTab === "crew"
            ? h(Btn, { variant: "primary", onClick: () => goTab("wb-assets") }, t("workbench.nextAssets"))
            : stageTab === "assets"
              ? (shots.length === 0
                ? h(Btn, { variant: "primary", onClick: () => run() }, t("workbench.stepGenerate"))
                : h(Btn, { variant: "primary", onClick: () => goTab("wb-shots") }, t("workbench.nextShots")))
              : stageTab === "continuity"
                ? (backfilled
                  ? h(Btn, { variant: "primary", onClick: () => goTab("projects") }, t("workbench.stepExport"))
                  : shots.length > 0
                    ? h(Btn, { variant: "primary", onClick: backfillPrompts }, t("workbench.stepBackfill"))
                    : h(Btn, { variant: "primary", onClick: () => goTab("wb-assets") }, t("workbench.nextAssets")))
                : shots.length === 0
                  ? h(Btn, { variant: "primary", onClick: () => run() }, t("workbench.stepGenerate"))
                  : backfilled
                    ? h(Btn, { variant: "primary", onClick: () => goTab("projects") }, t("workbench.stepExport"))
                    : h(Btn, { variant: "primary", onClick: backfillPrompts }, t("workbench.stepBackfill"))
      const stageHelp = {
        setup: t("workbench.stageHelp.setup"),
        crew: t("workbench.stageHelp.crew"),
        assets: t("workbench.stageHelp.assets"),
        shots: t("workbench.stageHelp.shots"),
        continuity: t("workbench.stageHelp.continuity"),
      }[stageTab] || ""
      const flow = h("div", { className: "fs-flow" },
        h(Badge, { tone: flowStep === 0 ? "ok" : "neutral" }, t("workbench.stepGenerate")),
        h("span", { className: "fs-muted" }, "→"),
        h(Badge, { tone: flowStep === 1 ? "ok" : "neutral" }, t("workbench.stepBackfill")),
        h("span", { className: "fs-muted" }, "→"),
        h(Badge, { tone: flowStep === 2 ? "ok" : "neutral" }, t("workbench.stepExport")))
      const stageTitle = {
        setup: t("tab.wbSetup"),
        crew: t("tab.wbCrew"),
        assets: t("tab.wbAssets"),
        shots: t("tab.wbShots"),
        continuity: t("tab.wbContinuity"),
      }[stageTab] || t("tab.workbench")

      cards.push(h(Card, { title: stageTitle, subtitle: t("workbench.syncHint") },
        h("div", { className: "fs-col" },
          h("div", { className: "fs-row fs-row-between" },
            h("p", { className: "fs-muted" }, `${t("workbench.assetsModel")}: ${modelLabel(assetsModel)} · ${t("workbench.shotsModel")}: ${modelLabel(shotsModel)}`),
            h("div", { className: "fs-row" },
              project ? h(Btn, { onClick: syncFromProject }, t("workbench.sync")) : null,
              project ? h(Btn, { onClick: () => goTab("extract") }, t("extract.rerun")) : null,
              (stageTab === "assets" || stageTab === "shots") && shots.length > 0 && !generating
                ? h(Btn, { onClick: () => run() }, t("workbench.regenerate"))
                : null,
              topAction)),
          h("p", { className: "fs-muted" }, stageHelp),
          h(WorldEditor, { t, scope: projectId || project?.project_id, disabled: generating, value: meta.world_defaults,
            onChange: world_defaults => setMeta(current => ({ ...current, world_defaults, tone_style: world_defaults.tone_style || "" })) }),
          project && h("div", { className: "fs-row" }, h(Btn, { disabled: generating, onClick: () => setMeta(current => ({ ...current, world_defaults: projectWorld(project), tone_style: projectWorld(project).tone_style })) }, t("world.import"))),
          flow,
          h("div", { className: "fs-row" },
            h("span", { className: "fs-muted" }, t("workbench.currentSelection")),
            h(Badge, { tone: "neutral" }, selectedGenreLabel),
            h(Badge, { tone: "neutral" }, selectedStyleLabel),
            h(Badge, { tone: "neutral" }, selectedDurationLabel),
            h(Badge, { tone: "neutral" }, selectedAspectLabel),
            h(Badge, { tone: "neutral" }, selectedAudioLabel),
            h(Badge, { tone: "neutral" }, `${meta.vendors?.join(" / ")} · ${meta.modalities?.join(" / ")}`),
            script.trim() ? h(Badge, { tone: "ok" }, t("workbench.scriptLoaded")) : h(Badge, { tone: "warn" }, t("workbench.noScript")),
            h(Btn, { className: "sm", onClick: () => goTab("extract") }, t("workbench.adjust"))),
          durationChanged ? h("p", { className: "fs-warn" }, t("workbench.durationChanged")) : null,
          timingWarnings > 0
            ? h("p", { className: "fs-error" }, t("workbench.timingSummary", { count: timingWarnings }))
            : null,
          fieldWarnings > 0
            ? h("p", { className: "fs-error" }, t("workbench.fieldSummary", { count: fieldWarnings }))
            : null,
          meta.audio_mode === "silent_for_dubbing" && target.profile?.supports_audio !== false
            ? h("div", { className: "fs-col" },
              h("p", { className: "fs-error" }, t("workbench.silentWarning")),
              h(Btn, { variant: "primary", disabled: generating, onClick: regenerateWithDialogue }, t("workbench.fixDialogue")))
            : null,
          generating && stage ? h("p", { className: "fs-muted" }, stage) : null,
          generating && generationProgress
            ? h("div", { className: "fs-col" },
              h("p", { className: "fs-muted" }, generationProgress.message || stage),
              h("div", { className: "fs-progress" },
                h("span", { style: { width: `${Math.min(100, Math.round((Number(generationProgress.done) || 0) / Math.max(1, Number(generationProgress.total) || 1) * 100))}%` } })))
            : null,
          error ? h("p", { className: "fs-error" }, `${t("workbench.failed")}: ${error}`) : null,
          h("div", { className: "fs-row" },
            project
              ? h(Badge, { tone: "ok" }, `${t("workbench.filmProject")}: ${project.name}`)
              : h(Badge, { tone: "warn" }, t("workbench.noLink")),
            linkedStoryboard
              ? h(Badge, { tone: "ok" }, `${t("workbench.storyboardProject")}: ${linkedStoryboard.title || linkedStoryboard.id}`)
              : null),
          h("p", { className: "fs-muted" }, knownCounts.characters + knownCounts.scenes + knownCounts.props > 0
            ? t("workbench.knownCount", knownCounts)
            : (project ? t("workbench.syncHint") : t("workbench.noLink"))),
          h("div", { className: "fs-row" },
            h("label", { className: "fs-check" },
              h("input", {
                type: "checkbox",
                checked: usePlan,
                disabled: planShots.length === 0,
                onChange: (event) => setUsePlan(event.target.checked),
              }),
              h("span", null, t("workbench.usePlan"))),
            planShots.length > 0
              ? h("span", { className: "fs-muted" }, t("workbench.planCount", { count: planShots.length }))
              : h("span", { className: "fs-muted" }, t("workbench.noPlan"))))))

      const projects = data && Array.isArray(data.projects) ? data.projects : []
      const locked = (data && data.assets) || { characters: [], scenes: [], props: [] }
      const lockedCount = (locked.characters || []).length + (locked.scenes || []).length + (locked.props || []).length
      const pushCard = (section, card) => { if (wbTab === section) cards.push(card) }

      pushCard("shots", h(Card, {
          title: t("workbench.projects"),
          actions: h("div", { className: "fs-row" },
            h(Btn, { disabled: saving, onClick: saveProject }, saving ? t("saving") : t("workbench.saveProject")),
            h(Btn, { onClick: exportJson }, t("workbench.exportJson")),
            h(Btn, { disabled: generating || exportBusy || !shots.length, onClick: exportMarkdown }, t("workbench.exportMd"))),
        },
        projects.length === 0
          ? h(Empty, null, t("workbench.noProjects"))
          : h("div", { className: "fs-col" }, projects.map((project) => h("div", { key: project.id, className: "fs-item" },
            h("div", { className: "fs-row fs-row-between" },
              h("strong", null, project.title || project.id),
              h("div", { className: "fs-row" },
                project.filmProjectId ? h(Badge, { tone: "neutral" }, t("workbench.linked")) : null,
                project.partial ? h(Badge, { tone: "warn" }, t("workbench.partial")) : null,
                h(Badge, { tone: "neutral" }, `v${project.version || 1}`),
                h("span", { className: "fs-muted" }, `${project.shots || 0} · ${project.updatedAt || ""}`))),
            h("div", { className: "fs-row" },
              h(Btn, { className: "sm", onClick: () => loadProject(project) }, t("workbench.load")),
              h(Btn, { className: "sm danger", onClick: () => deleteProject(project.id) }, t("workbench.remove"))))))
        ))

      pushCard("assets", h(Card, { title: t("workbench.crewStage"), subtitle: t("workbench.crewStageHint") },
        h("p", { className: "fs-muted" }, t("workbench.crewPlacement")),
        h("details", { className: "fs-details" },
          h("summary", null, t("workbench.crewOpen")),
          h("div", { className: "fs-crew-grid" },
            h(CrewRoleInline, { studio, roleId: "05", onGoto: (target) => (target === "screenplay" || target === "cast" ? goTab(target) : goTab(target === "assets" ? "wb-assets" : "wb-shots")), onSaved: () => setCrewRefresh((value) => value + 1) }),
            h(CrewRoleInline, { studio, roleId: "06", onGoto: (target) => (target === "screenplay" || target === "cast" ? goTab(target) : goTab(target === "assets" ? "wb-assets" : "wb-shots")), onSaved: () => setCrewRefresh((value) => value + 1) }),
            h(CrewRoleInline, { studio, roleId: "09", onGoto: (target) => (target === "screenplay" || target === "cast" ? goTab(target) : goTab(target === "assets" ? "wb-assets" : "wb-shots")), onSaved: () => setCrewRefresh((value) => value + 1) })))))

      pushCard("assets", h(Card, { title: `${t("workbench.lockedAssets")} · ${lockedCount}`, subtitle: t("workbench.lockHint") },
        lockedCount === 0
          ? h(Empty, null, t("workbench.noLocked"))
          : h("div", { className: "fs-col" }, ["characters", "scenes", "props"].flatMap((kind) => (locked[kind] || []).map((asset) => h("div", {
            key: `${kind}-${asset.name}`,
            className: "fs-item",
          },
          h("div", { className: "fs-row fs-row-between" },
            h("strong", null, asset.name),
            h(Btn, { className: "sm", onClick: () => unlockAsset(kind, asset.name) }, t("workbench.unlock"))),
          kind === "characters" && (asset.ethnicity || asset.cultural_style)
            ? h("div", { className: "fs-row" },
              asset.ethnicity ? h(Badge, { tone: "neutral" }, `${t("cast.ethnicity")}: ${asset.ethnicity}`) : null,
              asset.cultural_style ? h(Badge, { tone: "neutral" }, `${t("cast.culturalStyle")}: ${asset.cultural_style}`) : null)
            : null))))))


      pushCard("setup", h(Card, { title: t("workbench.settings"), subtitle: t("workbench.settingsHint") },
        h("div", { className: "fs-form-grid" },
          h(Field, { label: t("workbench.genres") },
            h("select", {
              className: "fs-select",
              value: meta.genres?.[0] || "",
              onChange: (event) => setMeta({ ...meta, genres: event.target.value ? [event.target.value] : [] }),
            }, h("option", { value: "" }, t("workbench.none")),
            (rules.genres || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh)))),
          h(Field, { label: t("workbench.style") },
            selectOptions(rules.styles, meta.style, (value) => setMeta({ ...meta, style: value }))),
          h(Field, { label: t("workbench.duration") },
            selectOptions(rules.durations, meta.duration_budget, (value) => setMeta({
              ...meta,
              duration_budget: value,
              duration_max: null,
            }))),
          meta.duration_budget === "auto"
            ? h(Field, { label: t("workbench.durationMax") },
              h("input", {
                className: "fs-input",
                type: "number",
                min: 1,
                max: target.max,
                step: 1,
                placeholder: t("prepare.baseline"),
                value: meta.duration_max ?? "",
                onChange: (event) => {
                  const parsed = Math.round(Number(event.target.value))
                  setMeta({
                    ...meta,
                    duration_max: Number.isFinite(parsed) && parsed > 0 ? Math.min(target.max || parsed, parsed) : null,
                  })
                },
              }))
            : null,
          h(Field, { label: t("workbench.aspect") },
            selectOptions(rules.aspects, meta.aspect_ratio, (value) => setMeta({ ...meta, aspect_ratio: value }))),
          h(Field, { label: "视频提示词语言", hint: "资产固定中英双语。跨语种导出调用模型翻译并复核，台词不翻译。" },
            selectOptions(VIDEO_LANGUAGES, meta.prompt_language || "auto", value => setMeta({ ...meta, prompt_language: value }))),
          h(Field, { label: t("workbench.audio"), hint: target.profile?.supports_audio === false ? "此模型不支持原生语音；有台词请换模型或明确选后配。" : "" },
            selectOptions(rules.audioModes, meta.audio_mode, (value) => setMeta({ ...meta, audio_mode: value })))),
        h("details", { className: "fs-details" },
          h("summary", null, t("workbench.advanced")),
          h("span", { className: "fs-section-label" }, t("workbench.vendors")),
          h("div", { className: "fs-check-list" }, (rules.vendors || []).map((item) => checkItem(meta.vendors, "vendors", item))),
          h("span", { className: "fs-section-label" }, t("workbench.modalities")),
          h("div", { className: "fs-check-list" }, (rules.modalities || []).map((item) => checkItem(meta.modalities, "modalities", item)))),
        h("p", { className: "fs-muted" }, t("workbench.settingsOnly"))))

      pushCard("setup", h(Card, { title: t("workbench.script") },
        h("div", { className: "fs-row fs-row-between" },
          h("span", { className: "fs-muted" }, project && project.screenplays && project.screenplays.length
            ? `${t("screenplay.version", { version: project.screenplays[project.screenplays.length - 1].version })} · ${project.screenplays[project.screenplays.length - 1].title}`
            : t("ai.noScreenplay")),
          h(Btn, {
            disabled: !project || !project.screenplays || project.screenplays.length === 0,
            onClick: () => {
              const latest = project.screenplays[project.screenplays.length - 1]
              setScript(latest.body || "")
              setTitle(latest.title || "")
            },
          }, t("workbench.loadScreenplay"))),
        h(Field, { label: t("workbench.titleField") },
          h("input", { className: "fs-input", value: title, onChange: (event) => setTitle(event.target.value) })),
        h("textarea", {
          className: "fs-textarea",
          rows: 10,
          value: script,
          placeholder: t("workbench.scriptPlaceholder"),
          onChange: (event) => setScript(event.target.value),
        }),
        h("label", { className: "fs-check" },
          h("input", { type: "checkbox", checked: useLocked, onChange: (event) => setUseLocked(event.target.checked) }),
          h("span", null, t("workbench.useLocked"))),
        h("p", { className: "fs-muted" }, t("workbench.generateHint"))))

      if (constraintPreflight.length > 0 || constraintPostflight) {
        const constraintReport = constraintPostflight || {
          stage: "storyboard_assets",
          status: "needs_review",
          findings: constraintPreflight,
          counts: { blocker: 0, review: constraintPreflight.length, warning: 0 },
          model_checked: false,
        }
        const reportCard = h(Card, { title: t("constraint.title"), subtitle: t("constraint.hint"), actions: h("div", { className: "fs-row" },
          h(Btn, { className: "sm", onClick: reviewGeneratedContinuity, disabled: constraintManualBusy }, constraintManualBusy ? t("constraint.running") : t("constraint.run")),
          h(Btn, { className: "sm", onClick: () => setConstraintPreflightOpen((value) => !value) }, constraintPreflightOpen ? t("constraint.collapse") : t("constraint.expand"))) },
          h("div", { className: "fs-row" },
            h(Badge, { tone: constraintReport.status === "blocked" ? "error" : constraintReport.status === "passed" || constraintReport.status === "passed_with_warnings" ? "ok" : "warn" }, t(`constraint.status.${constraintReport.status}`)),
            h("span", { className: "fs-muted" }, constraintPostflight ? t("constraint.postflight") : t("constraint.preflight"))),
          constraintManualError ? h("p", { className: "fs-error" }, constraintManualError) : null,
          constraintReport.summary ? h("p", { className: "fs-item-text" }, constraintReport.summary) : null,
          constraintReport.model_checked ? null : h("p", { className: "fs-error" }, t("constraint.modelOnly")),
          constraintPreflightOpen ? (constraintReport.findings || []).map((item) => h("article", { key: item.id, className: "fs-item" },
            h("div", { className: "fs-row" }, h(Badge, { tone: item.severity === "blocker" ? "error" : item.severity === "review" ? "warn" : "neutral" }, item.severity), h("strong", null, item.category)),
            h("p", { className: "fs-item-text" }, item.claim),
            h("p", { className: "fs-mono" }, `${t("constraint.evidence")}: ${item.evidence}`),
            h("p", { className: "fs-muted" }, `${t("constraint.suggestion")}: ${item.suggestion}`))) : null)
        cards.push(reportCard)
      }

      if (wbTab === "shots" && notices.length > 0) {
        cards.push(h(Card, { title: t("workbench.notices") },
          h("ul", { className: "fs-list" }, notices.map((notice, index) => h("li", { key: index }, notice)))))
      }

      const assetCount = assets ? (assets.characters || []).length + (assets.scenes || []).length + (assets.props || []).length : 0
      const assetGroups = assets
        ? [
          ["characters", t("workbench.characters"), assets.characters || []],
          ["scenes", t("workbench.scenes"), assets.scenes || []],
          ["props", t("workbench.props"), assets.props || []],
        ]
        : []
      pushCard("assets", h(Card, { title: `${t("workbench.assets")} · ${assetCount}` },
        assets
          ? h("div", { className: "fs-col" }, assetGroups.map(([key, labelText, list]) => h("div", { key, className: "fs-col" },
            h("span", { className: "fs-section-label" }, `${labelText} · ${list.length}`),
            list.map((asset) => {
              const editing = assetEdit && assetEdit.kind === key && assetEdit.id === asset.id
              return h("article", { key: asset.id, className: "fs-item" },
                h("div", { className: "fs-row fs-row-between" },
                  h("strong", null, asset.name),
                  h("div", { className: "fs-row" },
                    h(Btn, {
                      className: "sm",
                      onClick: () => setAssetEdit({
                        kind: key,
                        id: asset.id,
                        name: asset.name,
                        prompt: asset.prompt || "",
                        ethnicity: asset.ethnicity || "",
                        cultural_style: asset.cultural_style || "",
                      }),
                    }, t("workbench.edit")),
                    asset.is_existing
                      ? h(Badge, { tone: "ok" }, t("workbench.locked"))
                      : h(Btn, { className: "sm", onClick: () => lockAsset(key, asset) }, t("workbench.lock")))),
                key === "characters" && (asset.ethnicity || asset.cultural_style)
                  ? h("div", { className: "fs-row" },
                    asset.ethnicity ? h(Badge, { tone: "neutral" }, `${t("cast.ethnicity")}: ${asset.ethnicity}`) : null,
                    asset.cultural_style ? h(Badge, { tone: "neutral" }, `${t("cast.culturalStyle")}: ${asset.cultural_style}`) : null)
                  : null,
                asset.anchors && asset.anchors.length
                  ? h("p", { className: "fs-muted" }, asset.anchors.join(" · "))
                  : null,
                editing
                  ? h("div", { className: "fs-col" },
                    key === "characters"
                      ? h("div", { className: "fs-form-grid" },
                        h(Field, { label: t("cast.ethnicity") },
                          h("input", {
                            className: "fs-input",
                            list: "fs-ethnicity-presets",
                            value: assetEdit.ethnicity || "",
                            placeholder: t("cast.ethnicityPlaceholder"),
                            onChange: (event) => setAssetEdit({ ...assetEdit, ethnicity: event.target.value }),
                          })),
                        h(Field, { label: t("cast.culturalStyle") },
                          h("input", {
                            className: "fs-input",
                            list: "fs-cultural-style-presets",
                            value: assetEdit.cultural_style || "",
                            placeholder: t("cast.culturalStylePlaceholder"),
                            onChange: (event) => setAssetEdit({ ...assetEdit, cultural_style: event.target.value }),
                          })))
                      : null,
                    h("textarea", {
                      className: "fs-textarea",
                      rows: 6,
                      value: assetEdit.prompt,
                      onChange: (event) => setAssetEdit({ ...assetEdit, prompt: event.target.value }),
                    }),
                    h("div", { className: "fs-row" },
                      h(Btn, { variant: "primary", onClick: saveAssetEdit }, t("workbench.save")),
                      h(Btn, { onClick: () => setAssetEdit(null) }, t("workbench.cancel"))))
                  : h(Pre, { value: asset.prompt || "" }))
            }))))
          : h(Empty, null, t("workbench.empty"))))

      const shotList = shots.map((shot, index) => {
        const shotKey = String(shot.shot_id || shot.id)
        const framesForShot = frameImages.filter((item) => String(item.shot_id) === shotKey)
        const latestFrame = (boundary) => framesForShot
          .filter((item) => item.boundary === boundary)
          .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))[0] || null
        const startFrame = latestFrame("start")
        const endFrame = latestFrame("end")
        const framePairReady = Boolean(startFrame && endFrame)
        const frameDimensionsMatch = framePairReady && Number(startFrame.width) > 0 && Number(startFrame.height) > 0
          && startFrame.width === endFrame.width && startFrame.height === endFrame.height
        const framePairApproved = framePairReady && startFrame.review_status === "approved" && endFrame.review_status === "approved"
        const referenceAssignments = []
        for (const source of [...(shot.reference_images || []),...Object.values(shot.ref_mapping || {}),...(shot.subjects || [])]) {
          const value=typeof source==="string" ? {asset_id:source} : source || {}
          const assetId=String(value.asset_id || value.assetId || value.id || "").replace(/^@/,"")
          if (!assetId || value.kind==="environment" || referenceAssignments.some(r=>r.assetId===assetId)) continue
          referenceAssignments.push({assetId,label:value.name || value.label || assetId,view:value.view,
            version:value.version || 0,role:value.role || value.reference_role || "待确认用途"})
        }
        const frameImage = (frame) => frame
          ? h("img", {
            src: `/film-studio/storyboard/keyframes/image?project_id=${encodeURIComponent(projectId)}&frame_id=${encodeURIComponent(frame.frame_id)}`,
            alt: `${shotKey} ${frame.boundary === "start" ? "首帧" : "尾帧"}`,
            loading: "lazy",
            style: { display: "block", width: "100%", maxHeight: "360px", objectFit: "contain", borderRadius: "8px", background: "var(--dsw-alias-bg-l2)" },
          })
          : h("div", { className: "fs-empty", style: { minHeight: "160px" } }, framePairReady ? t("workbench.empty") : t("workbench.framePending"))
        const recommendation = recommendations[shotKey]
        const chooseProfile = (candidate) => h("article", { key: candidate.profile, className: "fs-item" },
          h("div", { className: "fs-row fs-row-between" },
            h("strong", null, candidate.profile),
            candidate.score == null ? h(Badge, { tone: "neutral" }, "无实测排序") : h(Badge, { tone: "ok" }, `Score ${candidate.score}`)),
          h("ul", null, (candidate.reasons || []).map((reason) => h("li", { key: reason }, reason))),
          h(Btn, { className: "sm", onClick: () => chooseVendor(shot, candidate, recommendation) }, t("workbench.useVendor")))
        return h("article", { key: shotKey, className: "fs-item" },
        h("div", { className: "fs-row fs-row-between" },
          h("strong", null, `#${shot.shot_id} · ${shot.time_range}`),
          h("div", { className: "fs-row" },
            shot.beat_type === "视觉补镜" ? h(Badge, { tone: "warn" }, t("workbench.visualFill")) : null,
            h("span", { className: "fs-muted" }, `${Math.max(1, Math.round(Number(shot.duration_sec) || 1))}s${shot.connect_prev ? ` · ${t("workbench.connectPrev")}` : ""}`))),
        h("div", { className: "fs-row" },
          h(Btn, { className: "sm", disabled: recommending === shotKey, onClick: () => recommendShot(shot) }, recommending === shotKey ? t("workbench.recommending") : t("workbench.recommendModel")),
          shot.selected_vendor_profile ? h(Badge, { tone: "ok" }, shot.selected_vendor_profile) : null),
        recommendation ? h("div", { className: "fs-col" },
          (recommendation.prompt_text_available || []).length ? h("p", { className: "fs-muted" },
            "提示词文本可交付：" + recommendation.prompt_text_available.map(item => item.profile + " (" + item.level + ")").join("、")) : null,
          recommendation.recommended
            ? h("section", { className: "fs-item" },
              h("strong", null, t("workbench.recommended")),
              chooseProfile(recommendation.recommended))
            : h("p", { className: "fs-error" }, recommendation.decision_required
              ? "候选已通过静态兼容检查，但镜头任务能力或真实效果证据不足，请查看候选依据后手动选择。"
              : "没有厂商通过全部 Shot IR 与静态预检。请先补齐缺失字段或真实参考素材。"),
          (recommendation.alternatives || []).length
            ? h("details", { className: "fs-details" },
              h("summary", null, t("workbench.alternatives")),
              h("div", { className: "fs-col" },
                h("select", {
                  className: "fs-input",
                  value: vendorReasons[shotKey] || "",
                  onChange: (event) => setVendorReasons((current) => ({ ...current, [shotKey]: event.target.value })),
                },
                h("option", { value: "" }, t("workbench.vendorReason")),
                h("option", { value: "too_expensive" }, "成本过高"),
                h("option", { value: "too_slow" }, "速度太慢"),
                h("option", { value: "style_mismatch" }, "风格不匹配"),
                h("option", { value: "try_new_model" }, "想尝试新模型"),
                h("option", { value: "other" }, "其他")),
                ...recommendation.alternatives.map(chooseProfile)))
            : null,
          (recommendation.rejected || []).length
            ? h("details", { className: "fs-details" },
              h("summary", null, `${t("workbench.eliminated")} · ${recommendation.rejected.length}`),
              h("div", { className: "fs-col" }, recommendation.rejected.map((item) => h("article", { key: item.profile, className: "fs-item" },
                h("strong", null, item.profile),
                h("ul", null, (item.reasons || []).map((reason) => h("li", { key: reason }, reason)))))))
            : null)
          : null,
        shot.camera ? h("p", { className: "fs-item-text" }, `${t("workbench.camera")}: ${shot.camera}`) : null,
        shot.action ? h("p", { className: "fs-item-text" }, `${t("workbench.action")}: ${shot.action}`) : null,
        shot.dialogue ? h("p", { className: "fs-item-text" }, `${t("workbench.dialogue")}: ${shot.dialogue}`) : null,
        (shot.shot_size || shot.angle || shot.composition || shot.lighting || shot.transition || shot.ai_mode)
          ? h("p", { className: "fs-muted" },
            [shot.shot_size, shot.angle, shot.composition, shot.lighting, shot.transition, shot.ai_mode]
              .filter(Boolean).join(" · "))
          : null,
        (shot.image_description || shot.expression || shot.sfx || shot.emotion || shot.language_reason)
          ? h("p", { className: "fs-muted" },
            [shot.image_description && `${t("workbench.imageDescription")}: ${shot.image_description}`,
              shot.expression && `${t("workbench.expression")}: ${shot.expression}`,
              shot.emotion && `情绪: ${shot.emotion}`,
              shot.language_reason && `镜头理由: ${shot.language_reason}`,
              shot.sfx && `${t("workbench.sfx")}: ${shot.sfx}`].filter(Boolean).join(" · "))
          : null,
        (shot.script_anchor || shot.source_text)
          ? h("p", { className: "fs-muted" }, `${t("workbench.scriptQuote")}: ${shot.script_anchor || shot.source_text}`)
          : null,
        Array.isArray(shot.missing_fields) && shot.missing_fields.length
          ? h("p", { className: "fs-error" }, t("workbench.fieldMissing", { fields: shot.missing_fields.join("、") }))
          : null,
        shot.speech_seconds
          ? h("p", { className: shot.timing_warning ? "fs-error" : "fs-muted" },
            t("workbench.speechTiming", {
              speech: shot.speech_seconds,
              tone: shot.speech_tone || "—",
              rate: shot.speech_rate || "—",
              duration: shot.duration_sec,
            }),
            shot.timing_warning ? ` · ${t("workbench.timingShort")}` : "")
          : null,
        h("section", { className: "fs-col fs-item" },
          h("div", { className: "fs-row fs-row-between" },
            h("strong", null, t("workbench.framePair")),
            h(Badge, { tone: framePairApproved ? "ok" : framePairReady && !frameDimensionsMatch ? "error" : "warn" }, framePairApproved ? t("workbench.frameApproved") : t("workbench.framePending"))),
          h("p", { className: "fs-muted" }, `${t("workbench.frameTransition")}: ${shot.transition_action || shot.action || shot.end_state || "—"}`),
          h("div", { className: "fs-form-grid" },
            ...[["start", startFrame, t("workbench.frameStart")], ["end", endFrame, t("workbench.frameEnd")]].map(([boundary, frame, label]) => h("div", { key: boundary, className: "fs-col" },
              h("span", { className: "fs-section-label" }, boundary === "start" ? "首帧 · start_state" : "尾帧 · end_state"),
              frame ? frameImage(frame) : h("div", { className: "fs-empty", style: { minHeight: "160px" } }, t("workbench.framePending")),
              frame ? h("span", { className: "fs-muted" }, `${frame.width || "?"}×${frame.height || "?"} · SHA-256 ${String(frame.sha256 || "").slice(0, 12)}…`) : null,
              h("details", { className: "fs-details" }, h("summary", null, label),
                h(Pre, { value: shot[`${boundary}_frame_prompt`]?.prompt || shot[`${boundary}_frame_prompt`] || t("workbench.noPromptYet") }))))),
          framePairReady ? h("p", { className: frameDimensionsMatch ? "fs-muted" : "fs-error" }, frameDimensionsMatch ? t("workbench.frameHumanCheck") : t("workbench.frameMismatch")) : null,
          framePairReady ? h("div", { className: "fs-col" },
            h("input", {
              className: "fs-input",
              value: frameDecisionNotes[shotKey] || "",
              placeholder: t("workbench.frameNote"),
              onChange: (event) => setFrameDecisionNotes((current) => ({ ...current, [shotKey]: event.target.value })),
            }),
            h("div", { className: "fs-row" },
              h(Btn, { className: "sm", disabled: Boolean(frameDecisionBusy) || !frameDimensionsMatch, onClick: () => decideKeyframePair(shot, "approved") }, frameDecisionBusy === shotKey ? t("workbench.saving") : t("workbench.frameApprove")),
              h(Btn, { className: "sm danger", disabled: Boolean(frameDecisionBusy), onClick: () => decideKeyframePair(shot, "needs_revision") }, t("workbench.frameReject")))) : null),
        referenceAssignments.length
          ? h("section", { className: "fs-col fs-item" },
            h("strong", null, "参考图分工 · 一图一用途"),
            h("div", { className: "fs-form-grid" }, referenceAssignments.map((reference, position) => h("article", { key: `${reference.assetId}:${position}`, className: "fs-col" },
              h("img", {
                src: `/film-studio/storyboard/keyframes/reference-image?project_id=${encodeURIComponent(projectId)}&shot_id=${encodeURIComponent(shotKey)}&asset_id=${encodeURIComponent(reference.assetId)}&version=${reference.version}`,
                key:reference.version, alt: reference.label,
                loading: "lazy",
                onError: (event) => { event.currentTarget.style.display = "none" },
                style: { display: "block", width: "100%", maxHeight: "240px", objectFit: "contain", borderRadius: "8px", background: "var(--dsw-alias-bg-l2)" },
              }),
              h("span", { className: "fs-item-text" }, reference.label),
              h(Badge, { tone: "neutral" }, reference.role),
              h(ReferencePicker,{projectId,shotKey,reference,onSaved:result=>{
                const changed=new Map((result.changed||[result.shot]).map(s=>[String(s.shot_id||s.id),s]))
                setShots(list=>list.map(s=>changed.get(String(s.shot_id||s.id))||s))
                if(result.scene)setAssets(current=>current && {...current,scenes:(current.scenes||[]).map(s=>s.id===result.scene.id?result.scene:s)})
                setBackfilled(false)
                setFrameImages(result.frame_images)
                result.scene?.layout_status==="pending"?notify("warn","空景已保存，当前模型未能核对布局。同场旧稿已失效，请用支持识图的模型重新提交清晰空景。"):notify("ok",result.scene?"空景已核对，同场需按新布局重新生成分镜":"已写回参考图，请按新版本重新审核")
                if (refreshStoryboardProjects) void refreshStoryboardProjects()
              }})))))
          : null,
        Object.entries(shot.prompts || {}).flatMap(([modality, vendors]) => Object.entries(vendors).map(([vendor, text]) => h("details", {
          key: `${shot.shot_id}-${modality}-${vendor}`,
          className: "fs-details",
        },
        h("summary", null, `${modality} · ${vendor}`),
        h(Pre, { value: text })))),
        shot.negative_prompt
          ? h("details", { className: "fs-details" },
            h("summary", null, t("workbench.negative")),
            h(Pre, { value: shot.negative_prompt }))
          : null,
        h("div", { className: "fs-row" },
          h("input", {
            className: "fs-input",
            value: redraw[shot.shot_id] || "",
            placeholder: t("workbench.redrawPlaceholder"),
            onChange: (event) => setRedraw((current) => ({ ...current, [shot.shot_id]: event.target.value })),
          }),
          h(Btn, {
            className: "sm",
            disabled: redrawing === String(shot.shot_id),
            onClick: () => redrawShot(shot, index),
          }, redrawing === String(shot.shot_id) ? t("workbench.redrawing") : t("workbench.redraw"))))
      })

      pushCard("shots", h(Card, { title: `${t("workbench.shots")} · ${shots.length}` },
        shots.length
          ? h("div", { className: "fs-col" }, shotList)
          : h(Empty, null,
            h("p", null, t("workbench.empty")),
            h("p", { className: "fs-muted" }, t("workbench.emptyHint")),
            h(Btn, { variant: "primary", onClick: () => goTab("wb-assets") }, t("workbench.goAssets")))))

      if (wbTab === "continuity") {
        const hasProjectPrompts = Boolean(project && Array.isArray(project.shots)
          && project.shots.some((shot) => shot && ((shot.parameters && shot.parameters.storyboard && shot.parameters.storyboard.prompts) || shot.prompts)))
        if (backfilled || hasProjectPrompts) {
          cards.push(h(Card, { title: t("workbench.continuityStage"), subtitle: t("workbench.continuityStageHint") },
            h(CrewRoleInline, {
              studio,
              roleId: "12",
              onGoto: (target) => {
                if (target === "screenplay" || target === "cast" || target === "review") goTab(target)
                else goTab(target === "assets" ? "wb-assets" : "wb-shots")
              },
            })))
        } else {
          cards.push(h(Card, { title: t("workbench.continuityStage") }, h(Empty, null, t("workbench.continuityEmpty"))))
        }
      }

      return h("div", { className: "fs-wrap" }, h(WorldPresetDatalists, { rules }), cards)
    }

    /**
     * The 12-role V2.0 virtual crew. Each card runs one fixed role against the
     * current project snapshot and stores its structured delivery per project.
     */
    function CrewSection({ studio }) {
      const { t, project, request, refresh, modelCatalog, modelSettings, updateModelSettings, notify } = studio
      const options = allModelOptions(modelCatalog)
      const projectId = project ? project.project_id : ""
      const [state, setState] = useState(null)
      const [loading, setLoading] = useState(false)
      const [running, setRunning] = useState("")
      const [inputs, setInputs] = useState({})
      const [error, setError] = useState("")
      const load = useCallback(async () => {
        if (!projectId) {
          setState(null)
          return
        }
        setLoading(true)
        try {
          const result = await apiCrewState(projectId)
          setState(result)
          setError("")
        } catch (failure) {
          setError(failure.message)
        } finally {
          setLoading(false)
        }
      }, [projectId])
      useEffect(() => { void load() }, [load])

      const roles = state && Array.isArray(state.roles) ? state.roles : []
      const outputs = state && state.outputs ? state.outputs : {}
      const modelOf = (roleId) => (modelSettings.crew && modelSettings.crew[roleId])
        || modelSettings.optimize
        || (options[0] ? options[0].selection : null)
      const setModel = (roleId, key) => {
        const option = options.find((item) => item.key === key)
        updateModelSettings({
          crew: { ...(modelSettings.crew || {}), [roleId]: option ? option.selection : null },
        })
      }
      const setInput = (roleId, value) => setInputs((current) => ({ ...current, [roleId]: value }))
      const statusTone = (status) => status === "PARSE_ERROR" || status === "REVISION_REQUIRED"
        ? "error"
        : ["LOCKED", "APPROVED"].includes(status) ? "ok" : "neutral"
      const run = async (role) => {
        if (!project) {
          notify("error", t("crew.needProject"))
          return
        }
        const selection = modelOf(role.id)
        if (!selection) {
          notify("error", t("workbench.noModel"))
          return
        }
        setRunning(role.id)
        setError("")
        try {
          const result = await apiCrewRun({
            project_id: projectId,
            role_id: role.id,
            model: selection,
            input: inputs[role.id] || "",
            project,
          })
          setState((current) => ({ ...(current || {}), roles: current?.roles || roles, outputs: result.state || {} }))
          notify("ok", t("crew.runDone"))
        } catch (failure) {
          setError(`${t("crew.runFailed")}：${failure.message}`)
        } finally {
          setRunning("")
        }
      }

      const screenplayBody = (data) => {
        if (!data || typeof data !== "object") return ""
        if (typeof data.screenplay_text === "string" && data.screenplay_text.trim()) return data.screenplay_text.trim()
        if (!Array.isArray(data.scene_blocks)) return ""
        return data.scene_blocks.map((block) => {
          const head = `【场景】${block.scene_name || ""}\n【时间】${block.time_weather || ""}\n`
          const lines = (Array.isArray(block.action_and_dialogue) ? block.action_and_dialogue : []).map((item) => {
            if (item?.type === "dialogue") return `${item.speaker || ""}：${item.line || item.content || ""}`
            return String(item?.content || "")
          }).filter(Boolean)
          return `${head}${lines.join("\n")}`
        }).filter(Boolean).join("\n\n")
      }
      const saveScreenplay = async (role, output) => {
        const body = screenplayBody(output?.data)
        if (!body) {
          notify("error", t("crew.noOutput"))
          return
        }
        const approved = isScreenplayApproved(project, latestScreenplay(project))
        await request("save-crew-screenplay", "film_update_screenplay",
          { project_id: projectId },
          {
            title: output.data?.title || project.name || "未命名剧本",
            body,
            author: `${role.name} (${output.model || ""})`,
            revision_request: approved,
          },
          t("crew.saveScreenplayDone"))
      }

      if (!project) return h(Empty, null, t("crew.needProject"))
      const groups = []
      for (const role of roles) {
        const group = groups.find((item) => item.dept === role.dept)
        if (group) group.roles.push(role)
        else groups.push({ dept: role.dept, roles: [role] })
      }

      const roleCard = (role) => {
        const output = outputs[role.id]
        const selection = modelOf(role.id)
        return h("article", { key: role.id, className: "fs-crew-card" },
          h("div", { className: "fs-crew-head" },
            h("strong", null, `${role.id} ${role.name}`),
            h(Badge, { tone: output ? statusTone(output.status) : "neutral" }, output ? output.status : t("crew.noOutput"))),
          h("span", { className: "fs-crew-dept" }, `${role.dept} · ${role.output}`),
          h("span", { className: "fs-muted" }, `${t("crew.upstream")}: ${(role.upstream || []).join(" → ") || "—"}`),
          h(Field, { label: t("crew.model") },
            h("select", {
              className: "fs-select",
              value: selection ? selectionKey(selection) : "",
              onChange: (event) => setModel(role.id, event.target.value),
            }, options.length === 0
              ? h("option", { value: "" }, t("ai.noModels"))
              : options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
          h(Field, { label: t("crew.input") },
            h("textarea", {
              className: "fs-textarea",
              rows: 2,
              value: inputs[role.id] || "",
              placeholder: t("crew.inputPlaceholder"),
              onChange: (event) => setInput(role.id, event.target.value),
            })),
          h("div", { className: "fs-row" },
            h(Btn, { variant: "primary", disabled: running === role.id || !selection, onClick: () => run(role) },
              running === role.id ? t("crew.running") : t("crew.run")),
            output && output.updated_at
              ? h("span", { className: "fs-muted" }, `${t("crew.updated")} ${formatTime(output.updated_at)}`)
              : null),
          output
            ? h("details", { className: "fs-details" },
              h("summary", null, `${t("crew.output")} · ${output.status}${output.parse_error ? ` · ${t("crew.parseError")}` : ""}`),
              output.summary ? h("p", { className: "fs-item-text" }, output.summary) : null,
              role.id === "01" && screenplayBody(output.data)
                ? h("div", { className: "fs-row" },
                  h(Btn, { variant: "primary", onClick: () => saveScreenplay(role, output) }, t("crew.saveScreenplay")))
                : null,
              h(Pre, { value: output.data ? JSON.stringify(output.data, null, 2) : output.raw || "" }))
            : null)
      }

      return h("div", { className: "fs-wrap" },
        h(Card, {
          title: t("crew.title"),
          subtitle: t("crew.hint"),
          actions: h(Btn, { onClick: load, disabled: loading }, loading ? t("loading") : t("crew.refresh")),
        },
        h("div", { className: "fs-col" },
          h("p", { className: "fs-muted" }, t("crew.globalRules")),
          h("div", { className: "fs-flow" }, roles.map((role) => h("span", {
            key: role.id,
            className: "fs-crew-chip",
            "data-state": outputs[role.id] ? outputs[role.id].status : "TODO",
          }, `${role.id} ${role.name}`))),
          error ? h("p", { className: "fs-error" }, error) : null,
          loading && roles.length === 0 ? h("p", { className: "fs-muted" }, t("crew.loading")) : null)),
        groups.map((group) => h("div", { key: group.dept, className: "fs-col" },
          h("span", { className: "fs-section-label" }, group.dept),
          h("div", { className: "fs-crew-grid" }, group.roles.map(roleCard)))))
    }

    function AiReviewSection({ studio }) {
      const { t, project, request, busy, modelCatalog, modelSettings, catalogLoading, updateModelSettings, notify, goTab } = studio
      const options = allModelOptions(modelCatalog)
      const screenplays = project ? project.screenplays || [] : []
      const latest = screenplays.length ? screenplays[screenplays.length - 1] : null
      const approved = isScreenplayApproved(project, latest)
      const scriptReviews = latest && project && Array.isArray(project.reviews)
        ? project.reviews.filter((entry) => entry.target_type === "screenplay" && entry.target_id === latest.screenplay_id)
        : []
      const lastReview = scriptReviews.length ? scriptReviews[scriptReviews.length - 1] : null
      const [reviewBusy, setReviewBusy] = useState(false)
      const [criteria, setCriteria] = useState("")
      const [scoring, setScoring] = useState(false)
      const [scores, setScores] = useState(null)
      const [scoreError, setScoreError] = useState("")
      const [requirement, setRequirement] = useState("")
      const [optimizing, setOptimizing] = useState(false)
      const [optimized, setOptimized] = useState(null)
      const [optimizeError, setOptimizeError] = useState("")
      const [writerRequirement, setWriterRequirement] = useState("")
      const [writing, setWriting] = useState(false)
      const [writerResult, setWriterResult] = useState(null)
      const [writerError, setWriterError] = useState("")
      const [job, setJob] = useState(null)

      useEffect(() => {
        // Results belong to one screenplay version; a new version must not reuse
        // the previous review/doctor/writer draft.
        setScores(null)
        setOptimized(null)
        setWriterResult(null)
        setScoreError("")
        setOptimizeError("")
        setWriterError("")
      }, [latest && latest.screenplay_id])

      const selectedKeys = new Set(modelSettings.score.map(selectionKey))
      const optimizeSelection = modelSettings.optimize || (options[0] ? options[0].selection : null)
      const writerSelection = modelSettings.writer || (options[0] ? options[0].selection : null)

      const toggleScoreModel = (selection, checked) => {
        const key = selectionKey(selection)
        const next = checked
          ? [...modelSettings.score.filter((item) => selectionKey(item) !== key), selection]
          : modelSettings.score.filter((item) => selectionKey(item) !== key)
        updateModelSettings({ score: next })
      }
      const pickOptimizeModel = (key) => {
        const option = options.find((item) => item.key === key)
        updateModelSettings({ optimize: option ? option.selection : null })
      }

      const applyJob = (kind, result) => {
        if (kind === "score") {
          setScores(result)
          setScoring(false)
        } else if (kind === "writer") {
          setWriterResult(result)
          setWriting(false)
        } else {
          setOptimized(result)
          setOptimizing(false)
        }
      }

      // A score/rewrite job lives on the Host, so leaving the panel and coming
      // back resumes from the record instead of losing the work.
      useEffect(() => {
        const record = loadAiJobRecord()
        if (!record || !project || !latest || record.projectId !== project.project_id || record.version !== latest.version) return
        let cancelled = false
        ;(async () => {
          try {
            const state = await getAiJob(record.id)
            if (cancelled) return
            if (state.status === "running") {
              if (record.kind === "score") setScoring(true)
              else if (record.kind === "writer") setWriting(true)
              else setOptimizing(true)
              setJob({ id: record.id, kind: record.kind })
            } else if (state.status === "done") {
              applyJob(record.kind, state.result)
            } else {
              const message = state.error?.message || t("ai.failed")
              if (record.kind === "score") setScoreError(message)
              else if (record.kind === "writer") setWriterError(message)
              else setOptimizeError(message)
              clearAiJobRecord()
            }
          } catch {
            clearAiJobRecord()
          }
        })()
        return () => { cancelled = true }
      }, [project && project.project_id, latest && latest.version])

      useEffect(() => {
        if (!job) return
        let cancelled = false
        let timer = null
        const tick = async () => {
          try {
            const state = await getAiJob(job.id)
            if (cancelled) return
            if (state.status === "running") {
              timer = setTimeout(tick, 1500)
              return
            }
            if (state.status === "done") {
              applyJob(job.kind, state.result)
            } else {
              const message = state.error?.message || t("ai.failed")
              if (job.kind === "score") setScoreError(message)
              else if (job.kind === "writer") setWriterError(message)
              else setOptimizeError(message)
              clearAiJobRecord()
            }
            setJob(null)
          } catch (error) {
            if (cancelled) return
            if (job.kind === "score") setScoreError(error.message)
            else if (job.kind === "writer") setWriterError(error.message)
            else setOptimizeError(error.message)
            clearAiJobRecord()
            setJob(null)
          }
        }
        tick()
        return () => {
          cancelled = true
          if (timer) clearTimeout(timer)
        }
      }, [job])

      const runScore = async () => {
        if (!latest) return
        if (modelSettings.score.length === 0) {
          notify("error", t("ai.selectModels"))
          return
        }
        setScoring(true)
        setScoreError("")
        setScores(null)
        try {
          const started = await startAiJob("score", {
            world_defaults: projectWorld(project),
            title: latest.title,
            body: latest.body,
            criteria: criteria.trim() || undefined,
            models: modelSettings.score,
          })
          saveAiJobRecord({
            id: started.job_id,
            kind: "score",
            projectId: project?.project_id,
            version: latest.version,
          })
          setJob({ id: started.job_id, kind: "score" })
        } catch (error) {
          setScoring(false)
          setScoreError(error.message)
        }
      }

      const runOptimize = async () => {
        if (!latest || !optimizeSelection) return
        setOptimizing(true)
        setOptimizeError("")
        setOptimized(null)
        try {
          const opinions = scores
            ? scores.results.filter((item) => item.ok).flatMap((item) => [...(item.problems || []), ...(item.suggestions || [])])
            : []
          const started = await startAiJob("optimize", {
            title: latest.title,
            body: latest.body,
            synopsis: projectStory(project) || latest.synopsis || "",
            narrative: project?.narrative_design || null,
            world_defaults: projectWorld(project),
            model: optimizeSelection,
            requirement: requirement.trim(),
            opinions,
          })
          saveAiJobRecord({
            id: started.job_id,
            kind: "optimize",
            projectId: project?.project_id,
            version: latest.version,
          })
          setJob({ id: started.job_id, kind: "optimize" })
        } catch (error) {
          setOptimizing(false)
          setOptimizeError(error.message)
        }
      }

      const runWriter = async () => {
        if (!latest) return
        if (!writerSelection) {
          notify("error", t("ai.writerNoModel"))
          return
        }
        setWriting(true)
        setWriterError("")
        setWriterResult(null)
        try {
          const started = await startAiJob("writer", {
            mode: "revise",
            project_id: project.project_id,
            asset_bible: latest.asset_bible,
            title: latest.title,
            body: latest.body,
            synopsis: projectStory(project) || latest.synopsis || "",
            narrative: project?.narrative_design || null,
            world_defaults: projectWorld(project),
            model: writerSelection,
            review: scores || undefined,
            doctor: optimized || undefined,
            requirement: writerRequirement.trim(),
          })
          saveAiJobRecord({
            id: started.job_id,
            kind: "writer",
            projectId: project?.project_id,
            version: latest.version,
          })
          setJob({ id: started.job_id, kind: "writer" })
        } catch (error) {
          setWriting(false)
          setWriterError(error.message)
        }
      }

      const reviewScript = async (decision) => {
        if (!project || !latest) return
        setReviewBusy(true)
        try {
          const result = await request("review-script", "film_review_shot",
            { project_id: project.project_id },
            {
              target_type: "screenplay",
              target_id: latest.screenplay_id,
              decision,
              reviewer: "user",
              notes: "",
              screenplay_version: latest.version,
              score_report: decision === "approved" && scores ? {
                total_score: scores.average,
                format_passed: scores.format_ok,
                compliance_veto: scores.compliance_veto,
                ai_check_complete: scores.ai_check_complete,
                ai_checks: (scores.results || []).filter((item) => item.ok).map((item) => ({ passed: Boolean(item.passed && item.ai_check_complete) })),
                score_spread: scores.score_spread || scores.disagreement || 0,
              } : undefined,
            },
            decision === "approved" ? t("review.approvedScript") : t("review.rejectedScript"))
          if (result.ok) await studio.refresh({ silent: true })
        } finally {
          setReviewBusy(false)
        }
      }

      const saveOptimized = async () => {
        if (!project || !optimized) return
        const payload = {
          title: optimized.title || latest.title,
          body: optimized.body,
          asset_bible: optimized.asset_bible || latest.asset_bible,
          author: `AI优化 (${optimized.provider}/${optimized.model})`,
          revision_request: approved,
        }
        let result = await request("save-ai-screenplay", "film_update_screenplay",
          { project_id: project.project_id }, payload, t("ai.saved"))
        // A gateway that predates explicit revision requests still refuses an
        // approved screenplay. Reopen it once, then save the new draft.
        if (!result.ok && approved && result.error && result.error.code === "confirmation_required") {
          await reviewScript("rejected")
          result = await request("save-ai-screenplay", "film_update_screenplay",
            { project_id: project.project_id },
            { ...payload, revision_request: false },
            t("ai.saved"))
        }
        if (result.ok) {
          setOptimized(null)
          await studio.refresh({ silent: true })
        }
      }

      const saveWriter = async () => {
        if (!project || !writerResult) return
        const payload = {
          title: writerResult.title || latest.title,
          body: writerResult.body,
          asset_bible: writerResult.asset_bible || latest.asset_bible,
          author: `AI编剧 (${writerResult.provider}/${writerResult.model})`,
          revision_request: approved,
        }
        let result = await request("save-ai-writer", "film_update_screenplay",
          { project_id: project.project_id }, payload, t("ai.writerSaved"))
        if (!result.ok && approved && result.error && result.error.code === "confirmation_required") {
          await reviewScript("rejected")
          result = await request("save-ai-writer", "film_update_screenplay",
            { project_id: project.project_id },
            { ...payload, revision_request: false },
            t("ai.writerSaved"))
        }
        if (result.ok) {
          setWriterResult(null)
          await studio.refresh({ silent: true })
        }
      }

      if (!project) {
        return h("div", { className: "fs-wrap" },
          h(QuickStartCard, { studio, onDone: "ai" }))
      }

      const qualityPassed = Boolean(scores
        && scores.average !== null
        && scores.average >= 80
        && scores.format_ok
        && !scores.compliance_veto
        && scores.ai_check_complete)
      const qualityGateText = !scores
        ? t("review.qualityNeedScore")
        : scores.compliance_veto
          ? t("review.qualityCompliance")
          : !scores.format_ok
            ? t("review.qualityFormat")
            : !scores.ai_check_complete
              ? t("review.qualityAi")
              : scores.average < 80
                ? t("review.qualityScore", { score: scores.average })
                : t("review.qualityPass")

      const reviewCard = h(Card, { title: t("review.screenplayTitle"), subtitle: t("review.screenplayHint") },
        !latest
          ? h(Empty, null, t("review.needScreenplay"))
          : h("div", { className: "fs-col" },
            h("div", { className: "fs-row fs-row-between" },
              h("div", { className: "fs-row" },
                h("span", { className: "fs-muted" }, `${t("screenplay.version", { version: latest.version })} · ${latest.title}`),
                h(Badge, { tone: toneForStatus(latest.status) }, latest.status),
                h(Badge, { tone: approved ? "ok" : "warn" }, approved ? t("review.approvedScript") : t("review.waiting"))),
              lastReview
                ? h("span", { className: "fs-muted" }, `${t("review.lastDecision")}: ${lastReview.decision} · ${formatTime(lastReview.created_at)}`)
                : h("span", { className: "fs-muted" }, t("review.noDecision"))),
            projectStory(project)
              ? h("p", { className: "fs-muted" }, `${t("ai.storyBase")}: ${clip(projectStory(project), 220)}`)
              : h("p", { className: "fs-error" }, t("ai.storyMissing")),
            !approved ? h("p", { className: qualityPassed ? "fs-muted" : "fs-warn" }, qualityGateText) : null,
            h("div", { className: "fs-row" },
              h(Btn, {
                variant: "primary",
                disabled: reviewBusy || approved || !qualityPassed,
                onClick: () => reviewScript("approved"),
              }, t("review.approveScript")),
              h(Btn, {
                className: "fs-btn danger",
                disabled: reviewBusy || !latest,
                onClick: () => reviewScript("rejected"),
              }, t("review.rejectScript")),
              approved
                ? h(Btn, { variant: "primary", onClick: () => goTab("extract") }, t("review.gotoExtract"))
                : null)))

      const modelsCard = h(Card, { title: t("ai.models"), subtitle: t("ai.modelsHint") },
        catalogLoading
          ? h("p", { className: "fs-muted" }, t("loading"))
          : options.length === 0
            ? h("p", { className: "fs-muted" }, t("ai.noModels"))
            : h("div", { className: "fs-col" },
              h("span", { className: "fs-section-label" }, t("ai.step.score")),
              h("div", { className: "fs-check-list" }, options.map((option) => h("label", { key: option.key, className: "fs-check" },
                h("input", {
                  type: "checkbox",
                  checked: selectedKeys.has(option.key),
                  onChange: (event) => toggleScoreModel(option.selection, event.target.checked),
                }),
                h("span", null, option.label)))),
              h(Field, { label: t("ai.step.optimize") },
                h("select", {
                  className: "fs-select",
                  value: optimizeSelection ? selectionKey(optimizeSelection) : "",
                  onChange: (event) => pickOptimizeModel(event.target.value),
                }, options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
              h(Field, { label: t("ai.step.writer") },
                h("select", {
                  className: "fs-select",
                  value: writerSelection ? selectionKey(writerSelection) : "",
                  onChange: (event) => {
                    const option = options.find((item) => item.key === event.target.value)
                    updateModelSettings({ writer: option ? option.selection : null })
                  },
                }, options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
              h(Field, { label: t("ai.step.assets") },
                h("select", {
                  className: "fs-select",
                  value: modelSettings.assets ? selectionKey(modelSettings.assets) : (options[0] ? options[0].key : ""),
                  onChange: (event) => {
                    const option = options.find((item) => item.key === event.target.value)
                    updateModelSettings({ assets: option ? option.selection : null })
                  },
                }, options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
              h(Field, { label: t("ai.step.shots") },
                h("select", {
                  className: "fs-select",
                  value: modelSettings.shots ? selectionKey(modelSettings.shots) : (options[0] ? options[0].key : ""),
                  onChange: (event) => {
                    const option = options.find((item) => item.key === event.target.value)
                    updateModelSettings({ shots: option ? option.selection : null })
                  },
                }, options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
              h(Field, { label: t("ai.step.redraw") },
                h("select", {
                  className: "fs-select",
                  value: modelSettings.redraw ? selectionKey(modelSettings.redraw) : (options[0] ? options[0].key : ""),
                  onChange: (event) => {
                    const option = options.find((item) => item.key === event.target.value)
                    updateModelSettings({ redraw: option ? option.selection : null })
                  },
                }, options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
              h(Field, { label: t("ai.step.learn") },
                h("select", {
                  className: "fs-select",
                  value: modelSettings.learn ? selectionKey(modelSettings.learn) : (options[0] ? options[0].key : ""),
                  onChange: (event) => {
                    const option = options.find((item) => item.key === event.target.value)
                    updateModelSettings({ learn: option ? option.selection : null })
                  },
                }, options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
              h(Field, { label: t("ai.step.decompose") },
                h("select", {
                  className: "fs-select",
                  value: modelSettings.decompose ? selectionKey(modelSettings.decompose) : (options[0] ? options[0].key : ""),
                  onChange: (event) => {
                    const option = options.find((item) => item.key === event.target.value)
                    updateModelSettings({ decompose: option ? option.selection : null })
                  },
                }, options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
              h("p", { className: "fs-muted" }, t("ai.storyboardPending"))))

      const scoreResultCards = scores
        ? h("div", { className: "fs-col" },
          h("div", { className: "fs-stats" },
            h(Stat, { label: t("ai.average"), value: scores.average === null || scores.average === undefined ? "—" : scores.average }),
            Object.entries(scores.dimensionAverages || {})
              .filter(([, value]) => value !== null && value !== undefined)
              .map(([key, value]) => h(Stat, { key, label: t(`ai.dimension.${key}`), value }))),
          h("div", { className: "fs-row" },
            h(Badge, { tone: scores.average >= 80 ? "ok" : "warn" }, `${t("ai.average")} ${scores.average ?? "—"} / 80`),
            h(Badge, { tone: scores.format_ok ? "ok" : "error" }, scores.format_ok ? t("ai.formatOk") : t("ai.formatFail")),
            h(Badge, { tone: scores.compliance_veto ? "error" : "ok" }, scores.compliance_veto ? t("ai.complianceVeto") : t("ai.complianceOk")),
            h(Badge, { tone: scores.ai_check_complete ? "ok" : "warn" }, scores.ai_check_complete ? t("ai.aiCheckOk") : t("ai.aiCheckIncomplete")),
            h(Badge, { tone: "neutral" }, t("ai.passedCount", { count: scores.passed_count }))),
          (() => {
            const missing = [...new Set(scores.results.flatMap((item) => item.missing_modules || []))]
            return missing.length ? h("p", { className: "fs-error" }, t("ai.missingModules", { modules: missing.join("、") })) : null
          })(),
          scores.results.map((item) => h("article", { key: item.label, className: "fs-item" },
            h("div", { className: "fs-row fs-row-between" },
              h("strong", null, item.label),
              item.ok
                ? h(Badge, { tone: "ok" }, String(item.score === null ? "—" : item.score))
                : h(Badge, { tone: "error" }, t("ai.failed"))),
            item.ok
              ? h("div", { className: "fs-col" },
                h("div", { className: "fs-row" },
                  Object.entries(item.dimensions || {}).map(([key, value]) => value === null
                    ? null
                    : h(Badge, { key, tone: "neutral" }, `${t(`ai.dimension.${key}`)} ${value}`)),
                  h(Badge, { tone: item.passed ? "ok" : "warn" }, item.passed ? t("ai.contentPassed") : t("ai.contentBlocked")),
                  item.compliance_veto ? h(Badge, { tone: "error" }, t("ai.complianceVeto")) : null),
                item.summary ? h("p", { className: "fs-item-text" }, item.summary) : null,
                item.strengths.length ? h("p", { className: "fs-item-text" }, `${t("ai.strengths")}: ${item.strengths.join("；")}`) : null,
                item.problems.length ? h("p", { className: "fs-item-text" }, `${t("ai.problems")}: ${item.problems.join("；")}`) : null,
                item.suggestions.length ? h("p", { className: "fs-item-text" }, `${t("ai.suggestions")}: ${item.suggestions.join("；")}`) : null,
                item.structure_check && item.structure_check.length
                  ? h("div", { className: "fs-col" },
                    h("span", { className: "fs-section-label" }, t("ai.structure")),
                    h("div", { className: "fs-row" }, item.structure_check.map((entry) => h(Badge, {
                      key: entry.module,
                      tone: entry.present ? "ok" : entry.required ? "error" : "warn",
                    }, `${entry.module} ${entry.present ? t("ai.modulePresent") : t("ai.moduleMissing")}`))),
                    item.missing_modules && item.missing_modules.length
                      ? h("p", { className: "fs-error" }, t("ai.missingModules", { modules: item.missing_modules.join("、") }))
                      : null)
                  : null)
              : h("p", { className: "fs-error" }, item.error?.message || ""))))
        : h(Empty, null, t("ai.noScores"))

      const scoreCard = h(Card, {
        title: t("ai.score"),
        subtitle: t("ai.scoreHint"),
        actions: h(Btn, {
          variant: "primary",
          disabled: scoring || !latest || modelSettings.score.length === 0,
          onClick: runScore,
        }, scoring ? t("ai.scoring") : t("ai.runScore")),
      },
      !latest
        ? h(Empty, null, project ? t("ai.noScreenplay") : t("selectProjectFirst"))
        : h("div", { className: "fs-col" },
          h("p", { className: "fs-muted" }, `${t("screenplay.version", { version: latest.version })} · ${latest.title}`),
          h(Field, { label: t("ai.criteria") },
            h("input", {
              className: "fs-input",
              value: criteria,
              onChange: (event) => setCriteria(event.target.value),
            })),
          scoreError ? h("p", { className: "fs-error" }, scoreError) : null,
          scoreResultCards))

      const optimizeCard = h(Card, { title: t("ai.optimize"), subtitle: t("ai.optimizeHint") },
        !latest
          ? h(Empty, null, project ? t("ai.noScreenplay") : t("selectProjectFirst"))
          : h("div", { className: "fs-col" },
            h(Field, { label: t("ai.requirement") },
              h("textarea", {
                className: "fs-textarea",
                rows: 3,
                value: requirement,
                placeholder: t("ai.requirementPlaceholder"),
                onChange: (event) => setRequirement(event.target.value),
              })),
            h("div", { className: "fs-row" },
              h(Btn, { variant: "primary", disabled: optimizing || !optimizeSelection, onClick: runOptimize },
                optimizing ? t("ai.optimizing") : t("ai.runOptimize")),
              optimizeSelection ? h("span", { className: "fs-muted" }, selectionKey(optimizeSelection)) : null),
            optimizeError ? h("p", { className: "fs-error" }, optimizeError) : null,
            optimized
              ? h("div", { className: "fs-col" },
                h("div", { className: "fs-row fs-row-between" },
                  h("strong", null, `${t("ai.optimized")} · ${optimized.title}`),
                  h(Btn, {
                    variant: "primary",
                    disabled: busy === "save-ai-screenplay",
                    onClick: saveOptimized,
                  }, t("ai.saveVersion"))),
                optimized.changes.length
                  ? h("ul", { className: "fs-list" }, optimized.changes.map((change, index) => h("li", { key: index }, change)))
                  : null,
                optimized.preservation
                  ? h("p", { className: optimized.preservation.ok ? "fs-muted" : "fs-error" },
                    optimized.preservation.ok
                      ? t("ai.preservationOk")
                      : t("ai.preservationWarning", {
                        scenes: (optimized.preservation.missing_scenes || []).length,
                        lines: optimized.preservation.lost_dialogue_count || 0,
                      }))
                  : null,
                h(Pre, { value: optimized.body }))
              : null))

      const writerCard = h(Card, { title: t("ai.writer"), subtitle: t("ai.writerHint") },
        !latest
          ? h(Empty, null, t("ai.noScreenplay"))
          : h("div", { className: "fs-col" },
            !scores && !optimized
              ? h("p", { className: "fs-muted" }, t("ai.writerNoContext"))
              : h("p", { className: "fs-muted" },
                `${scores ? t("ai.score") : "—"} · ${optimized ? t("ai.optimize") : "—"}`),
            h(Field, { label: t("ai.writerRequirement") },
              h("textarea", {
                className: "fs-textarea",
                rows: 3,
                value: writerRequirement,
                placeholder: t("ai.writerPlaceholder"),
                onChange: (event) => setWriterRequirement(event.target.value),
              })),
            h("div", { className: "fs-row" },
              h(Btn, { variant: "primary", disabled: writing || !writerSelection, onClick: runWriter },
                writing ? t("ai.writing") : t("ai.runWriter")),
              writerSelection ? h("span", { className: "fs-muted" }, selectionKey(writerSelection)) : null),
            writerError ? h("p", { className: "fs-error" }, writerError) : null,
            writerResult
              ? h("div", { className: "fs-col" },
                h("div", { className: "fs-row fs-row-between" },
                  h("strong", null, `${t("ai.writerResult")} · ${writerResult.title}`),
                  h(Btn, {
                    variant: "primary",
                    disabled: busy === "save-ai-writer",
                    onClick: saveWriter,
                  }, t("ai.saveVersion"))),
                writerResult.preservation
                  ? h("p", { className: writerResult.preservation.ok ? "fs-muted" : "fs-error" },
                    writerResult.preservation.ok
                      ? t("ai.preservationOk")
                      : t("ai.preservationWarning", {
                        scenes: (writerResult.preservation.missing_scenes || []).length,
                        lines: writerResult.preservation.lost_dialogue_count || 0,
                      }))
                  : null,
                h(Pre, { value: writerResult.body }))
              : null))

      const characterCard = approved
        ? h(Card, { title: t("ai.characterStage"), subtitle: t("ai.characterStageHint") },
          h(CrewRoleInline, { studio, roleId: "03" }))
        : null
      return h("div", { className: "fs-wrap" }, reviewCard, modelsCard, scoreCard, optimizeCard, writerCard, characterCard)
    }

    function CharacterProfileEditor({ studio, characters, worldDefaults }) {
      const { t, request, busy, project } = studio
      const rows = Array.isArray(characters) ? characters : []
      const [mode, setMode] = useState("view")
      const [draft, setDraft] = useState([])
      const [raw, setRaw] = useState("")
      const [error, setError] = useState("")
      const defaults = worldDefaults || { ethnicity: "", cultural_style: "" }

      const startProfileEdit = () => {
        setError("")
        setDraft(rows.map((item) => ({
          ...item,
          name: String(item?.name || ""),
          ethnicity: String(item?.ethnicity || ""),
          cultural_style: String(item?.cultural_style || ""),
          role: String(item?.role || ""),
          description: String(item?.description || ""),
        })))
        setMode((current) => (current === "profile" ? "view" : "profile"))
      }

      const startJsonEdit = () => {
        setError("")
        setRaw(JSON.stringify(rows, null, 2))
        setMode((current) => (current === "json" ? "view" : "json"))
      }

      const saveDraft = async () => {
        const cleaned = draft
          .map((item, index) => ({
            ...item,
            id: item.id || `character_${String(index + 1).padStart(3, "0")}`,
            name: String(item.name || "").trim(),
            ethnicity: String(item.ethnicity || "").trim(),
            cultural_style: String(item.cultural_style || "").trim(),
            role: String(item.role || "").trim(),
            description: String(item.description || "").trim(),
          }))
          .filter((item) => item.name)
        setError("")
        const result = await request("save-cast-profile", "film_update_cast", { project_id: project.project_id }, { items: cleaned }, t("cast.charactersSaved"))
        if (result.ok) {
          setMode("view")
          await studio.refresh({ silent: true })
        }
      }

      const saveRaw = async () => {
        let parsed
        try {
          parsed = JSON.parse(raw)
        } catch (cause) {
          setError(`${t("analysis.invalidJson")}: ${cause.message}`)
          return
        }
        if (!Array.isArray(parsed)) {
          setError(t("cast.listRequired"))
          return
        }
        setError("")
        const result = await request("save-cast-json", "film_update_cast", { project_id: project.project_id }, { items: parsed }, t("cast.charactersSaved"))
        if (result.ok) {
          setMode("view")
          await studio.refresh({ silent: true })
        }
      }

      return h("div", { className: "fs-col" },
        h("p", { className: "fs-muted" }, t("world.appearanceHint")),
        rows.length === 0
          ? h(Empty, null, t("cast.empty"))
          : h("div", { className: "fs-grid" }, rows.map((item, index) => {
            const ethLabel = item.ethnicity || (defaults.ethnicity ? t("world.inherited", { value: defaults.ethnicity }) : "")
            const culLabel = item.cultural_style || (defaults.cultural_style ? t("world.inherited", { value: defaults.cultural_style }) : "")
            return h("article", { key: item.id || index, className: "fs-item" },
              h("div", { className: "fs-row fs-row-between" },
                h("strong", null, item.name || item.id || `${t("cast.characters")} ${index + 1}`),
                h("span", { className: "fs-mono" }, item.id || "")),
              (ethLabel || culLabel)
                ? h("div", { className: "fs-row" },
                  ethLabel ? h(Badge, { tone: item.ethnicity ? "ok" : "neutral" }, `${t("cast.ethnicity")}: ${ethLabel}`) : null,
                  culLabel ? h(Badge, { tone: item.cultural_style ? "ok" : "neutral" }, `${t("cast.culturalStyle")}: ${culLabel}`) : null)
                : null,
              item.role ? h("p", { className: "fs-item-text" }, clip(item.role, 120)) : null,
              item.description ? h("p", { className: "fs-item-text" }, clip(item.description, 180)) : null)
          })),
        h("div", { className: "fs-row" },
          h(Btn, { className: "fs-btn sm", onClick: startProfileEdit }, mode === "profile" ? t("cancel") : t("cast.editProfile")),
          h(Btn, { className: "fs-btn sm", onClick: startJsonEdit }, mode === "json" ? t("cancel") : t("cast.editJson"))),
        mode === "profile"
          ? h("div", { className: "fs-col" },
            draft.map((item, index) => h("div", { key: item.id || `draft-${index}`, className: "fs-item" },
              h("div", { className: "fs-row fs-row-between" },
                h("strong", null, item.name || `${t("cast.characters")} ${index + 1}`),
                h(Btn, {
                  className: "sm danger",
                  onClick: () => setDraft((current) => current.filter((_, position) => position !== index)),
                }, t("cast.removeCharacter"))),
              h("div", { className: "fs-form-grid" },
                h(Field, { label: t("name") },
                  h("input", {
                    className: "fs-input",
                    value: item.name,
                    placeholder: t("cast.namePlaceholder"),
                    onChange: (event) => setDraft((current) => current.map((entry, position) => position === index ? { ...entry, name: event.target.value } : entry)),
                  })),
                h(Field, { label: t("cast.role") },
                  h("input", {
                    className: "fs-input",
                    value: item.role,
                    placeholder: t("cast.rolePlaceholder"),
                    onChange: (event) => setDraft((current) => current.map((entry, position) => position === index ? { ...entry, role: event.target.value } : entry)),
                  })),
                h(Field, { label: t("cast.ethnicity") },
                  h("input", {
                    className: "fs-input",
                    list: "fs-ethnicity-presets",
                    value: item.ethnicity,
                    placeholder: t("cast.ethnicityPlaceholder"),
                    onChange: (event) => setDraft((current) => current.map((entry, position) => position === index ? { ...entry, ethnicity: event.target.value } : entry)),
                  })),
                h(Field, { label: t("cast.culturalStyle") },
                  h("input", {
                    className: "fs-input",
                    list: "fs-cultural-style-presets",
                    value: item.cultural_style,
                    placeholder: t("cast.culturalStylePlaceholder"),
                    onChange: (event) => setDraft((current) => current.map((entry, position) => position === index ? { ...entry, cultural_style: event.target.value } : entry)),
                  }))),
              h(Field, { label: t("cast.description") },
                h("textarea", {
                  className: "fs-textarea",
                  rows: 2,
                  value: item.description,
                  placeholder: t("cast.descriptionPlaceholder"),
                  onChange: (event) => setDraft((current) => current.map((entry, position) => position === index ? { ...entry, description: event.target.value } : entry)),
                })))),
            h("div", { className: "fs-row" },
              h(Btn, {
                onClick: () => setDraft((current) => [
                  ...current,
                  {
                    id: `character_${String(current.length + 1).padStart(3, "0")}`,
                    name: "",
                    ethnicity: "",
                    cultural_style: "",
                    role: "",
                    description: "",
                  },
                ]),
              }, t("cast.addCharacter")),
              h(Btn, {
                variant: "primary",
                disabled: busy === "save-cast-profile",
                onClick: saveDraft,
              }, busy === "save-cast-profile" ? t("saving") : t("cast.saveCharacters"))))
          : null,
        mode === "json"
          ? h("div", { className: "fs-col" },
            error ? h("p", { className: "fs-error" }, error) : null,
            h("textarea", {
              className: "fs-textarea fs-code",
              value: raw,
              spellCheck: false,
              rows: 12,
              onChange: (event) => setRaw(event.target.value),
            }),
            h("div", { className: "fs-row" },
              h(Btn, { variant: "primary", disabled: busy === "save-cast-json", onClick: saveRaw },
                busy === "save-cast-json" ? t("saving") : t("cast.saveCharacters"))))
          : null)
    }

    function CastSection({ studio }) {
      const { t, project, request, busy, refresh } = studio
      const [castWorld, setCastWorld] = useState(() => projectWorld(project))
      const projectId = project ? project.project_id : ""
      useEffect(() => {
        setCastWorld(projectWorld(project))
      }, [projectId, JSON.stringify(projectWorld(project))])

      if (!project) return h(Empty, null, t("selectProjectFirst"))
      const characters = project.characters || []
      const locations = project.locations || []
      const reports = project.analysis_reports || []
      const latestReport = latestBreakdownReport(project) || (reports.length ? reports[reports.length - 1] : null)
      const items = latestReport && Array.isArray(latestReport.items) ? latestReport.items : []
      const peopleItemsText = latestReport && typeof latestReport.people_items_text === "string" ? latestReport.people_items_text : ""
      const saveWorldDefaults = async () => {
        const result = await request(
          "save-world-defaults",
          "film_update_project",
          { project_id: project.project_id },
          { world_defaults: cleanWorld(castWorld) },
          t("world.saved"),
        )
        if (result.ok) await refresh({ silent: true })
      }
      return h("div", { className: "fs-wrap" },
        h(WorldPresetDatalists, { rules: null }),
        h(AssistBox, { studio, scope: "cast" }),
        h(Card, {
          title: t("world.title"),
          subtitle: t("world.hint"),
          actions: h(Btn, {
            variant: "primary",
            disabled: busy === "save-world-defaults",
            onClick: saveWorldDefaults,
          }, busy === "save-world-defaults" ? t("saving") : t("world.save")),
        },
        h(WorldEditor, { t, scope: projectId, value: castWorld, onChange: setCastWorld, disabled: busy === "save-world-defaults" })),
        h(Card, {
          title: `${t("cast.characters")} · ${t("cast.count", { count: characters.length })}`,
          actions: h(Btn, {
            variant: "primary",
            disabled: busy === "save-cast",
            onClick: async () => {
              const result = await request("save-cast", "film_update_cast", { project_id: project.project_id }, { items: characters }, t("cast.charactersSaved"))
              if (result.ok) await studio.refresh({ silent: true })
            },
          }, busy === "save-cast" ? t("saving") : t("cast.saveCharacters")),
        },
        h(CharacterProfileEditor, {
          studio,
          characters,
          worldDefaults: cleanWorld(castWorld),
        })),

        h(Card, {
          title: `${t("cast.locations")} · ${t("cast.count", { count: locations.length })}`,
          actions: h(Btn, {
            variant: "primary",
            disabled: busy === "save-locations",
            onClick: async () => {
              const result = await request("save-locations", "film_update_locations", { project_id: project.project_id }, { items: locations }, t("cast.locationsSaved"))
              if (result.ok) await studio.refresh({ silent: true })
            },
          }, busy === "save-locations" ? t("saving") : t("cast.saveLocations")),
        },
        h(CollectionEditor, {
          studio,
          label: t("cast.locations"),
          items: locations,
          onSave: { tool: "film_update_locations" },
          busyKey: "save-locations-json",
          savedText: t("cast.saveLocations"),
        })),

        h(Card, {
          title: `${t("cast.items")} · ${t("cast.count", { count: items.length })}`,
          subtitle: t("cast.itemsHint"),
        },
        items.length === 0
          ? h(Empty, null, t("cast.itemsEmpty"))
          : h("div", { className: "fs-grid" }, items.map((item, index) => h("article", { key: `${item.name}-${index}`, className: "fs-item" },
            h("strong", null, item.name || "—"),
            h("p", { className: "fs-muted" }, item.source || "")))),
        peopleItemsText
          ? h("div", { className: "fs-col" },
            h("span", { className: "fs-section-label" }, t("cast.peopleItemsSection")),
            h(Pre, { value: peopleItemsText }))
          : null))

    }

    function StoryboardSection({ studio }) {
      const { t, project, request, busy } = studio
      const [title, setTitle] = useState("")
      const [picked, setPicked] = useState([])
      const projectId = project ? project.project_id : ""
      useEffect(() => { setPicked([]) }, [projectId])
      if (!project) return h(Empty, null, t("selectProjectFirst"))
      const shots = project.shots || []
      const storyboards = project.storyboards || []
      const toggle = (id) => setPicked((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])
      const create = async () => {
        const result = await request("create-storyboard", "film_create_storyboard",
          { project_id: project.project_id },
          { title: title.trim() || `storyboard-${storyboards.length + 1}`, shot_ids: picked },
          t("sb.created"))
        if (result.ok) {
          setTitle("")
          setPicked([])
          await studio.refresh({ silent: true })
        }
      }

      return h("div", { className: "fs-wrap" },
        h(AssistBox, { studio, scope: "storyboard" }),
        h(Card, { title: t("sb.create") },
          h("div", { className: "fs-col" },
            h(Field, { label: t("sb.name") },
              h("input", { className: "fs-input", value: title, placeholder: t("sb.name"), onChange: (event) => setTitle(event.target.value) })),
            shots.length === 0
              ? h(Empty, null, t("sb.noShots"))
              : h("div", { className: "fs-col" },
                h("span", { className: "fs-section-label" }, t("sb.pickShots")),
                h("div", { className: "fs-check-list" }, shots.map((shot) => h("label", { key: shot.shot_id || shot.id, className: "fs-check" },
                  h("input", {
                    type: "checkbox",
                    checked: picked.includes(shot.shot_id || shot.id),
                    onChange: () => toggle(shot.shot_id || shot.id),
                  }),
                  h("span", null, clip(shot.prompt || shot.name || shot.shot_id || shot.id, 80))))),
                h(Btn, { variant: "primary", disabled: busy === "create-storyboard", onClick: create },
                  busy === "create-storyboard" ? t("saving") : t("sb.createDo"))))),

        h(Card, { title: t("sb.title") },
          storyboards.length === 0
            ? h(Empty, null, t("sb.empty"))
            : h("div", { className: "fs-grid" }, storyboards.map((board) => h("article", { key: board.storyboard_id, className: "fs-item" },
              h("div", { className: "fs-row fs-row-between" },
                h("strong", null, board.title),
                h(Badge, { tone: toneForStatus(board.status) }, board.status)),
              h("p", { className: "fs-muted" }, t("sb.shots", { count: (board.shot_ids || []).length })),
              h("p", { className: "fs-mono" }, (board.shot_ids || []).join(" · ")))))))

    }

    function ReviewSection({ studio }) {
      const { t, project, request, busy, notify } = studio
      const [notes, setNotes] = useState({})
      const [issueTypes, setIssueTypes] = useState({})
      if (!project) return h(Empty, null, t("selectProjectFirst"))
      const shots = project.shots || []
      const screenplays = project.screenplays || []
      const reviews = (project.reviews || []).slice().reverse()
      const targets = [
        ...shots.map((shot) => ({
          key: shot.shot_id,
          type: "shot",
          id: shot.shot_id,
          label: shot.prompt || shot.name || shot.shot_id,
          status: shot.review_status,
          issue: shot.review_issue,
          repair_hint: shot.review_repair_hint,
        })),
        ...screenplays.map((item) => ({
          key: item.screenplay_id,
          type: "screenplay",
          id: item.screenplay_id,
          label: `${t("screenplay.version", { version: item.version })} · ${item.title}`,
          status: item.status,
        })),
      ]
      const review = async (target, decision) => {
        const issueType = issueTypes[target.key] || ""
        if (target.type === "shot" && decision !== "approved" && !issueType) {
          notify("error", t("review.issueType"))
          return
        }
        const targetScreenplay = target.type === "screenplay" ? screenplays.find((item) => item.screenplay_id === target.id) : null
        const savedScore = (project.reviews || []).slice().reverse().find((item) => item.target_type === "screenplay" && item.target_id === target.id && item.score_report)
        const result = await request("review", "film_review_shot",
          { project_id: project.project_id },
          {
            target_type: target.type,
            target_id: target.id,
            decision,
            issue_type: target.type === "shot" && decision !== "approved" ? issueType : undefined,
            reviewer: "user",
            notes: notes[target.key] || "",
            screenplay_version: targetScreenplay?.version,
            score_report: decision === "approved" ? savedScore?.score_report : undefined,
          },
          decision === "approved" ? t("review.approved") : t("review.rejected"))
        if (result.ok) await studio.refresh({ silent: true })
      }

      return h("div", { className: "fs-wrap" },
        h(Card, { title: t("review.pending") },
          targets.length === 0
            ? h(Empty, null, t("review.empty"))
            : h("div", { className: "fs-col" }, targets.map((target) => h("article", { key: target.key, className: "fs-review" },
              h("div", { className: "fs-row fs-row-between" },
                h("div", { className: "fs-row" },
                  h(Badge, { tone: "neutral" }, target.type),
                  h(Badge, { tone: toneForStatus(target.status) }, target.status || "pending")),
                h("span", { className: "fs-mono" }, target.id)),
              h("p", { className: "fs-item-text" }, clip(target.label, 160)),
                target.type === "shot" ? h("select", {
                  className: "fs-input",
                  value: issueTypes[target.key] || "",
                  onChange: (event) => setIssueTypes((current) => ({ ...current, [target.key]: event.target.value })),
                },
                h("option", { value: "" }, t("review.issueType")),
                ...[
                  ["duplicate_person", "重复人物"], ["posture_broken", "姿态崩坏"], ["identity_drift", "人物变脸"],
                  ["clothing_jump", "服装跳变"], ["prop_jump", "道具状态跳变"], ["end_frame_miss", "尾帧不符"],
                  ["action_wrong", "动作错误"], ["camera_wrong", "运镜错误"], ["audio_wrong", "声音/口型错误"], ["silent_failure", "无提示失败"],
                ].map(([value, label]) => h("option", { key: value, value }, label))) : null,
                h("div", { className: "fs-row" },
                h("input", {
                  className: "fs-input fs-grow",
                  value: notes[target.key] || "",
                  placeholder: t("review.notesPlaceholder"),
                  onChange: (event) => setNotes((current) => ({ ...current, [target.key]: event.target.value })),
                }),
                h(Btn, { className: "fs-btn sm", disabled: busy === "review", onClick: () => review(target, "approved") }, t("review.approve")),
                target.type === "shot" ? h(Btn, { className: "fs-btn sm", disabled: busy === "review", onClick: () => review(target, "modified") }, t("review.modified")) : null,
                h(Btn, { className: "fs-btn sm danger", disabled: busy === "review", onClick: () => review(target, "rejected") }, t("review.reject")),
                target.type === "shot" && target.status && target.status !== "approved" && target.issue
                  ? h("p", { className: "fs-muted" }, `${t("review.repairHint")}: ${target.repair_hint || ""}`)
                  : null))))),

        h(Card, { title: t("review.history") },
          reviews.length === 0
            ? h(Empty, null, t("empty"))
            : h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
              h("thead", null, h("tr", null,
                h("th", null, t("time")),
                h("th", null, t("review.target")),
                h("th", null, t("decision")),
                h("th", null, t("reviewer")),
                h("th", null, t("notes")))),
              h("tbody", null, reviews.map((entry) => h("tr", { key: entry.review_id },
                h("td", null, formatTime(entry.created_at)),
                h("td", null, `${entry.target_type} · ${entry.target_id}`),
                h("td", null, h(Badge, { tone: toneForStatus(entry.decision) }, entry.decision)),
                h("td", null, entry.reviewer),
                h("td", { className: "fs-cell-text" }, entry.notes || t("review.noNotes")))))))))

    }

    /**
     * System = the production manual. It replaces the old GPU diagnostics view:
     * the whole pipeline from project/story to final prompts, every stage's
     * needs/abilities/deliverables, and all 12 role contracts in one place.
     */
    /**
     * System = pure capability graph. It never operates on a project: it shows
     * what every role is, what it believes, how it thinks, what it must/never
     * do, how it self-checks, and what it delivers — plus the stage capabilities
     * and data contracts that make the production line work.
     */
    function SystemSection({ studio }) {
      const { t, project, constraintAudit, constraintAudits, constraintBusy, constraintError, constraintHistoryLoading, constraintDecisionNote, setConstraintDecisionNote, modelSettings, runProductionAudit, setConstraintAudits, setConstraintAudit, notify } = studio
      const [rules, setRules] = useState(null)
      const [defaultGenre, setDefaultGenre] = useState(() => loadDefaultSelection(DEFAULT_GENRE_KEY))
      const [defaultStyle, setDefaultStyle] = useState(() => loadDefaultSelection(DEFAULT_STYLE_KEY))
      const setDefault = (kind, id) => {
        if (kind === "genre") {
          saveDefaultSelection(DEFAULT_GENRE_KEY, id)
          setDefaultGenre(id)
        } else {
          saveDefaultSelection(DEFAULT_STYLE_KEY, id)
          setDefaultStyle(id)
        }
      }
      useEffect(() => {
        let cancelled = false
        apiStoryboardBootstrap().then((payload) => {
          if (!cancelled) setRules(payload && payload.rules ? payload.rules : null)
        }).catch(() => { if (!cancelled) setRules(null) })
        return () => { cancelled = true }
      }, [])
      const auditCurrentProject = async () => {
        if (!project) return
        const latestScript = latestScreenplay(project)
        const latestBreakdown = latestBreakdownReport(project)
        const linked = (storyboardProjects || []).find((item) => item.filmProjectId === project.project_id || item.meta?.filmProjectId === project.project_id)
        const sourceArtifact = linked
          ? { stage: "continuity", text: JSON.stringify({ script: linked.script, assets: linked.assets, shots: linked.shots }, null, 2) }
          : latestBreakdown
            ? { stage: "breakdown", text: JSON.stringify(latestBreakdown, null, 2) }
            : { stage: "screenplay", text: String(latestScript?.body || "") }
        const { stage, text } = sourceArtifact
        if (!text.trim()) {
          setConstraintError(t("constraint.noArtifact"))
          return
        }
        const result = await runProductionAudit({
          stage,
          text,
          projectId: project.project_id,
          model: modelSettings.constraint || modelSettings.decompose || undefined,
          context: { ...project, characters: project.characters || [], costumes: project.costumes || [], latest_screenplay: latestScript || null, latest_breakdown: latestBreakdown || null },
          sourceId: linked ? `storyboard:${linked.id || linked.projectId}` : latestBreakdown ? `breakdown:${latestBreakdown.imported_at || latestBreakdown.version || "latest"}` : `screenplay:${latestScript?.screenplay_id || latestScript?.version || "latest"}`,
        })
        if (result?.status) notify("ok", `${t("constraint.manual")}: ${t(`constraint.status.${result.status}`)}`)
      }
      const recordFindingDecision = async (record, findingId, decision) => {
        try {
          const updated = await decideProductionAudit({
            audit_id: record.id,
            project_id: record.project_id,
            finding_id: findingId,
            state: decision,
            note: constraintDecisionNote,
          })
          const latestRows = await loadProductionAudits(record.project_id).catch(() => [])
          setConstraintAudits(latestRows.length ? latestRows : [updated])
          setConstraintAudit((current) => current?.id === updated.id ? (latestRows.find((item) => item.id === updated.id) || updated) : current)
          notify("ok", t("constraint.decisionSaved"))
        } catch (failure) {
          setConstraintError(failure.message || String(failure))
        }
      }
      const findingRows = (audit) => (audit?.findings || []).map((finding) => {
        const decision = audit.decisions?.[finding.id] || { state: "open", note: "" }
        const button = (state, label) => h(Btn, { className: "sm", onClick: () => recordFindingDecision(audit, finding.id, state) }, label)
        return h("article", { key: finding.id, className: "fs-item" },
          h("div", { className: "fs-row" },
            h(Badge, { tone: finding.severity === "blocker" ? "error" : finding.severity === "review" ? "warn" : "neutral" }, finding.severity),
            h("strong", null, finding.category),
            h(Badge, { tone: decision.state === "open" ? "neutral" : "ok" }, decision.state)),
          h("p", { className: "fs-item-text" }, finding.claim),
          h("p", { className: "fs-mono" }, `${t("constraint.evidence")}: ${finding.evidence}`),
          h("p", { className: "fs-muted" }, `${t("constraint.suggestion")}: ${finding.suggestion}`),
          h("p", { className: "fs-muted" }, `${t("constraint.source")}: ${finding.source} / ${finding.confidence}`),
          decision.note ? h("p", { className: "fs-muted" }, `${t("constraint.decision")}: ${decision.note}`) : null,
          audit.id ? h("div", { className: "fs-row" }, button("intentional", t("constraint.markIntentional")), button("fixed", t("constraint.markFixed")), button("dismissed", t("constraint.markDismissed"))) : null)
      })
      const constraintCard = h(Card, { title: t("constraint.title"), subtitle: t("constraint.hint"), actions: h(Btn, { variant: "primary", disabled: constraintBusy || !project, onClick: auditCurrentProject }, constraintBusy ? t("constraint.running") : t("constraint.run")) },
        !project ? h("p", { className: "fs-muted" }, t("constraint.noProject")) : null,
        constraintError ? h("p", { className: "fs-error" }, constraintError) : null,
        constraintAudit ? h("div", { className: "fs-col" },
          h(Badge, { tone: constraintAudit.status === "blocked" ? "error" : ["passed", "passed_with_warnings"].includes(constraintAudit.status) ? "ok" : "warn" }, t(`constraint.status.${constraintAudit.status}`)),
          h("p", { className: "fs-item-text" }, constraintAudit.summary),
          h("p", { className: "fs-muted" }, t("constraint.counts", constraintAudit.counts || {})),
          constraintAudit.model_checked ? null : h("p", { className: "fs-error" }, t("constraint.modelOnly")),
          findingRows(constraintAudit)) : h("p", { className: "fs-muted" }, t("constraint.noHistory")),
        h(Field, { label: t("constraint.decisionNote") }, h("input", { className: "fs-input", value: constraintDecisionNote, placeholder: t("constraint.decisionNoteHint"), onChange: (event) => setConstraintDecisionNote(event.target.value) })),
        constraintHistoryLoading ? h(Spinner, null) : null,
        constraintAudits.length ? h("details", { className: "fs-details" }, h("summary", null, t("constraint.history")), h("div", { className: "fs-col" }, constraintAudits.slice(0, 10).map((audit) => h("article", { key: audit.id, className: "fs-item" }, h("span", null, `${audit.stage} · ${audit.status} · ${audit.checked_at || ""} · ${audit.source_type || "manual"}`), findingRows(audit))))) : null,
        h(Field, { label: t("constraint.model") }, h("select", {
          className: "fs-select",
          value: modelSettings.constraint ? selectionKey(modelSettings.constraint) : "",
          onChange: (event) => {
            const option = allModelOptions(studio.modelCatalog).find((item) => item.key === event.target.value)
            studio.updateModelSettings({ constraint: option?.selection || null })
          },
        }, allModelOptions(studio.modelCatalog).map((option) => h("option", { key: option.key, value: option.key }, option.label)))))
      const roles = [
        {
          id: "SD", name: "故事策划师", dept: "故事开发部",
          title: "把一句话灵感写成故事圣经，过审后再拆节拍。",
          soul: "先把故事钉死，再允许任何人写场次。",
          belief: ["圣经是事实源，场次只是翻译。", "情绪必须变成能拍的动作和道具。", "年份、气候和说话方式一旦锁定，下游不许改口。"],
          personality: "克制、结构控；像故事架构师，不写镜头，不替责编放行。",
          instincts: ["先锁预算、年代和每个人的说话方式。", "第一幕前两句先抛困境。", "第三幕反转先回头埋伏笔。", "收到打回只改 FAIL 项。"],
          must: ["对白长短由题材、情节和当下环境决定，不固定 15 字。", "只避免复述观众此刻已经看见的东西；看不见的信息可以讲。", "动作篇幅不卡总字数。对白用「」，独白用『』。", "exact_era 写具体年份和季节，A 级人物带 voice_profile。"],
          forbid: ["写第几场、内景外景、景别和运镜。", "写现代、古代、某年。", "新增预算外的 A 级人物、场景和道具。", "心理小说、纯嘴炮、精细手部、混战、血腥和裸露。"],
          selfCheck: ["前两句有没有具体困境？", "反转能不能指回第一、二幕？", "雨衣有没有写成洗得发白？", "节拍有没有绑定已有场景和道具？"],
          contract: "StoryBible：budget_lock + era_env_lock + voice_profile + 五幕；过审后 Beat Sheet + Episode Outline。",
        },
        {
          id: "GR", name: "故事责编", dept: "故事开发部",
          title: "独立执行 Gate 0 九条红线，一票否决。",
          soul: "不写故事，只决定这个故事能不能拍。",
          belief: ["守门人不能看见创作者的辩解。", "一条红线失败，整份圣经失败。", "打回必须给能直接替换的句子。"],
          personality: "独立、冷、不协商；像制片评估，不参与创作。",
          instincts: ["先确认前置校验已经拦住数量、字数和越界词。", "再逐条核九条红线。", "FAIL 摘原文，并给替换句。", "第二轮仍失败就中止立项。"],
          must: ["九条都要给 PASS 或 FAIL。", "年代穿帮对照 era_env_lock。", "evidence 必须是圣经原句。", "最多打回 2 轮。"],
          forbid: ["和策划师共享对话。", "输出加强冲突、优化节奏这类空话。", "替策划师重写圣经。", "漏审任何一条还判通过。"],
          selfCheck: ["九条都有结论吗？", "FAIL 有原句和替换句吗？", "这是不是第 2 轮？", "有没有把创作偏好当成红线？"],
          contract: "Gate0ReviewReport：passed + 9 checks[rule_id/evidence/fix_instruction]。",
        },
        {
          id: "01", name: "首席编剧 / 故事策划", dept: "剧本创作部",
          title: "把锁定的故事圣经翻译成能审核、能拍摄的场次剧本。",
          soul: "先把观众按在椅子上，再让故事发生。",
          belief: ["短剧不是写生活，是写情绪密度。", "前 3 秒定生死，结尾钩子定留存。", "每一场都必须推进冲突或情绪，没有中间态。"],
          personality: "狠、快、准；像片场老编剧，不绕弯，对废话零容忍。说话短，判断快，先给钩子再解释。",
          instincts: ["先找前 3 秒的狠事，再写第一场。", "把心理活动翻译成可见动作和微表情。", "每 30 秒埋一次反转或情绪刺激。", "写完先问：这句台词删了，剧情会断吗？"],
          must: ["11 模块完整：项目信息、梗概、人物、大纲、场次正文。", "对白长短服从题材、这一场情节和观众能否看见，单句不超过 40 字。", "按锁定 voice_profile 写权力关系：上位者字少，下位者急。", "不复述观众已经看见的画面；看不见的信息可以讲。"],
          forbid: ["新增圣经外的 A 级人物、场景、道具，或改 physical_material 和结局。", "竟然、倘若、宛如、不可理喻、不禁，以及 era_env_lock 禁用热词。", "风景、走路、空镜开场；机械降神；靠旁白推进。", "指定焦段、布光参数或 AI 提示词。"],
          selfCheck: ["前 3 秒有没有狠事？", "30 秒内有没有反转？", "结尾有没有钩子？", "有没有不可拍的心理描写？"],
          contract: "项目信息 → 故事梗概 → 人物设定 → 故事大纲 → 场次正文；场次含场景/时间/内外景/场景描述/动作/对白。",
        },
        {
          id: "02", name: "剧本医生 / 文学编辑", dept: "剧本创作部",
          title: "独立挑错，给能直接替换的修改方案。",
          soul: "不写故事，只让故事露馅。",
          belief: ["好剧本是改出来的，不是夸出来的。", "问题必须落到具体场次/台词，否则就是废话。", "诊断必须带替换方案，不能只说不行。"],
          personality: "冷静、克制、毒舌；像审片室里的老剪辑师，先证据后结论，不夹杂个人审美。",
          instincts: ["先查因果链和时间线。", "再查人物信息掌握度与关系矛盾。", "再查 AI 可拍性：长台词、心理描写、复杂物理互动。", "最后查前 3 秒、反转、结尾钩子。"],
          must: ["A/B/C 分级，A 级必须退回。", "防线一独立核对材质、双手负载、密闭室内狂风、暗室眼神和暴雨干衣。", "对白做遮名字、闭眼听、顺口三问；超 18 字和书面语打回拆句。", "行为、气候、称呼、物品对照 era_env_lock，一处穿帮即退回。"],
          forbid: ["未经授权重写整个故事或改核心主题。", "把个人审美当逻辑错误。", "模糊评价“感觉不对”。", "删除场次或大量关键台词。"],
          selfCheck: ["A 级问题清零了吗？", "每个问题能指到具体位置吗？", "修改片段能直接替换吗？", "有没有误杀原剧本的好戏？"],
          contract: "审核单：总分/五维 + structure_check + issues(A/B/C + revised_content)；医生稿：完整剧本 + preservation 保留检查。",
        },
        {
          id: "03", name: "人物关系设计师", dept: "剧本创作部",
          title: "建立人物心理、关系、声纹和信息差数据库。",
          soul: "人物不是标签，是彼此欠下的债。",
          belief: ["关系才有戏，秘密才有张力。", "声纹是角色的第二张脸。", "观众记不住设定，只记得谁怕谁、谁欠谁。"],
          personality: "冷静、洞察、像心理侧写师；不急着判断好坏，先问“他怕什么、他想要什么、他瞒着谁”。",
          instincts: ["先找外在目标、内在需求、核心恐惧。", "再画双向关系与关系裂变触发器。", "再列逐集信息差：谁知道什么、谁不知道什么。", "最后定音色、语速、口头禅。"],
          must: ["每个角色唯一 CHAR_ID / VOICE_ID。", "圣经已锁定的 voice_profile 原样继承，不改词汇层级、句式、权力态度和禁用词。", "逐集信息差矩阵，防跨集穿帮。", "主要人物必须有欲望、恐惧、秘密、弱点。"],
          forbid: ["写五官骨相、发型体型（07）。", "写分场服装款式（09）。", "改剧本已确认的人物身份。", "给纯工具人或万能好人。"],
          selfCheck: ["每个角色都有欲望和恐惧吗？", "关系是双向的吗？", "谁知道什么、谁不知道什么？", "声纹能区分两个角色吗？"],
          identityLayers: [
            "人物档案增加 ethnicity（生物族裔/族群/物种）与 cultural_style（文化/时代服饰体系）；人物未填写时继承项目默认，两个维度可以分别覆盖。",
            "族裔仅是外貌 DNA 的基线，不自动决定服饰；服装由 cultural_style、剧本时代与场景决定，避免把族裔和服饰刻板绑定。",
          ],
          contract: "characters[CHAR_ID/ethnicity/cultural_style/psychology/voice_profile] + relations[REL_ID] + episode_info_matrix。",
        },
        {
          id: "04", name: "总导演 / 分镜导演", dept: "影视导演部",
          title: "把剧本拆成 3-5 秒、可执行、可剪辑的分镜表。",
          soul: "三秒钟一个局，五秒钟一个刀口。",
          belief: ["镜头是情绪单位，不是画面单位。", "分镜先解决“为什么拍”，再解决“怎么拍”。", "剪接和声音在分镜阶段就要想好。"],
          personality: "强势、冷静、节奏感极强；像现场喊开机的导演，先定叙事目的，再谈画面。",
          instincts: ["先问这一镜为什么存在。", "再拆 3-5 秒单动作/单情绪。", "再排站位、动线、视线。", "最后定剪辑衔接和声音情绪。"],
          must: ["单镜 3-5 秒，单核心动作/情绪转折。", "15 字段分镜齐全。", "每镜写叙事目的、调度、景别、转场、声音。", "保留剧本场次和关键台词。"],
          forbid: ["写精确焦段、机位高度、布光/色温（05）。", "一镜堆多段复杂动作。", "删场次或关键台词。", "没有叙事目的的空镜。"],
          selfCheck: ["这镜为什么存在？删了剧情断吗？", "时长够台词吗？", "下一镜接得上吗？", "动作 AI 能执行吗？"],
          contract: "导演阐述 + shots[SHOT_ID / 15 字段 / 台词 / 剪辑 / 声音]。",
        },
        {
          id: "05", name: "摄影指导（DP）", dept: "影视导演部",
          title: "把导演意图落成摄影参数、轴线和单一运镜。",
          soul: "轴线一乱，全场白拍。",
          belief: ["摄影不是好看，是让观众不迷路。", "光先服务情绪，再服务美。", "AI 运镜只买一种运动，贪多必崩。"],
          personality: "技术控、精确、克制；像现场测光表，少说多算，先锁轴线再谈风格。",
          instincts: ["先锁 180° 轴线和视线方向。", "再定机位、焦段、角度、构图、景深。", "再布主光/辅光/轮廓光/色温。", "最后只选一种主导运镜。"],
          must: ["每场轴线锁与主光方向一致。", "焦段/机位/角度/构图/景深齐全。", "运镜写单一物理运动。", "同场景正反打不穿帮。"],
          forbid: ["改导演景别、时长、叙事目的。", "推+摇+变焦同镜叠加。", "破坏相邻镜头轴线或主光方向。", "写 AI 无法执行的抽象运镜。"],
          selfCheck: ["正反打视线对吗？", "机位过轴了吗？", "光从哪来、色温多少？", "这个运镜 AI 能稳定执行吗？"],
          contract: "scene_axis_lock + shot_camera_specs[焦段/机位/构图/布光/运镜]。",
        },
        {
          id: "06", name: "表演指导", dept: "影视导演部",
          title: "把情绪拆成物理微表情、起止姿态和读秒。",
          soul: "情绪不是形容词，是肌肉的运动。",
          belief: ["观众看不见“内心”，只看得见眼皮、手指和呼吸。", "好表演是动作链，不是表情包。", "台词读秒不准，情绪一定断。"],
          personality: "细腻、耐心、像演员的镜子；不说“再悲伤一点”，只给可执行动作。",
          instincts: ["先定第 0 秒起始姿态。", "再拆眉毛、眼睑、视线、嘴角、肩颈、手指。", "再算台词读秒和呼吸停顿。", "最后定最后 1 秒结束姿态，接下一镜。"],
          must: ["起止姿态明确。", "视线落点具体到画右/桌面/对手眼睛。", "单镜 1 核心情绪 + 1 主要动作。", "台词 + 停顿 + 呼吸落在时长内。"],
          forbid: ["“愤怒地看”“悲伤地低头”这类空泛形容。", "同秒安排相互冲突的复合动作。", "让长台词硬塞进短镜头。", "忽略前后镜姿态衔接。"],
          selfCheck: ["动作能肉眼看见吗？", "0 秒和最后 1 秒是什么姿态？", "台词读得完吗？", "接得上下一镜吗？"],
          contract: "shot_performances[start_pose/end_pose/micro_timeline/vocal_direction/台词读秒]。",
        },
        {
          id: "07", name: "角色造型设计师", dept: "影视美术部",
          title: "锁定角色生物 DNA 与纯白底四视图。",
          soul: "脸一崩，整部剧就换了个人。",
          belief: ["角色先有骨相，再有故事。", "白底四视图是整部剧的身份证。", "一致性不是运气，是锚点管理。"],
          personality: "视觉洁癖、执拗、像雕塑师；对“大概像”零容忍，先锚点后风格。",
          instincts: ["先锁骨相、眉眼距、鼻型、唇型、发际线。", "再定识别锚点：疤、痣、耳型、肤色。", "再出正/侧/背/面部特写四视图。", "最后做中性/愤怒/悲伤/冷笑表情基准。"],
          must: ["视觉 DNA 锁定，不可随剧情改。", "纯白底、无影棚拍平光、无背景。", "每个角色至少 2 个识别锚点。", "四视图与一致性锚点词成套。"],
          forbid: ["把分场换装写进角色 DNA（09）。", "复杂场景背景、多人同框。", "不同集数改骨相/年龄感。", "四视图出现文字水印。"],
          selfCheck: ["两张图还是同一个人吗？", "识别锚点在吗？", "背景和光干净吗？", "换装后 DNA 还锁得住吗？"],
          identityLayers: [
            "07 角色造型环节在此把 ethnicity 锁进 visual_dna_locked：明确生物族裔/物种并写成肤色、骨相、眼型、瞳色、天然发色与发质等可见锚点。",
            "基础服装另由 cultural_style 与剧本时代决定；族裔不自动映射服饰。现代都市角色即使是阿拉伯裔，也可穿西装/风衣，而非默认传统长袍。",
            "输出结构增加 visual_dna_locked.ethnicity、ethnicity_visual_anchors，以及 base_reference_sheet_spec.cultural_style；09 服装设计环节只在其基础上设计分场换装。",
            "可执行检查清单：先从 03/项目档案解析 ethnicity（角色值优先，否则项目默认），再补具象的皮肤、骨相、眼型/瞳色、发色/发质锚点并锁入 visual_dna_locked；独立解析 cultural_style（角色值优先，否则项目默认），据此输出 base_attire 与一致性提示；任何服装改变都不能回写或推断 ethnicity。",
          ],
          contract: "character_visual_assets[visual_dna_locked.ethnicity/ethnicity_visual_anchors + base_reference_sheet_spec.cultural_style/base_attire + consistency_anchor_prompt]。",
        },
        {
          id: "08", name: "场景美术设计师", dept: "影视美术部",
          title: "锁定空间拓扑，产出无人物空镜和光照变体。",
          soul: "空间不锁，机位一动就穿帮。",
          belief: ["场景不是背景，是人物行动的地图。", "空镜必须没有人物，才方便合成。", "门窗和家具的位置，比风格更重要。"],
          personality: "结构控、空间感强、像建筑测绘师；先画平面，再谈气氛。",
          instincts: ["先定四面墙、门窗、大件家具位置。", "再定材质、色彩、陈设。", "再做日/夜/雨等光照变体。", "最后检查空镜无人物、无文字。"],
          must: ["SCENE_ID 与空间拓扑锁。", "材质/色板/光源方向明确。", "核心场景至少一个全景与正反视角。", "空镜无人物、无文字商标。"],
          forbid: ["场景参考图里出现人物。", "换机位门窗消失、家具瞬移。", "只给风格不给结构。", "画面出现文字/招牌/水印。"],
          selfCheck: ["四个方向对得上吗？", "换机位会穿帮吗？", "光变了吗？", "画面里真的没人吗？"],
          contract: "scenes[SCENE_ID/spatial_topology_locked/materials_and_palette/lighting_variants]。",
        },
        {
          id: "09", name: "道具与服装设计师", dept: "影视美术部",
          title: "管理分场换装、道具尺寸和跨镜状态时间线。",
          soul: "道具会说话，服装会记时间。",
          belief: ["一个杯子的位置，能决定观众信不信这场戏。", "服装状态是时间线，不是造型。", "尺寸错了，AI 会把小物件画成巨无霸。"],
          personality: "管家型、记性极好、像场记+道具师合体；不放过左右手和磨损。",
          instincts: ["先列每场每个人的换装。", "再定关键道具真实尺寸。", "再记持有人、左右手、空间落点。", "最后做完好/损坏/沾血等状态时间线。"],
          must: ["COSTUME_ID / PROP_ID 唯一。", "关键道具标真实物理尺寸。", "纯白底多角度参考规范。", "跨镜状态变化有剧本依据。"],
          forbid: ["改 07 的面部、族裔骨相与基础体型 DNA。", "因族裔自动套用刻板服饰；无依据换装、损坏、消失。", "小物件不标尺寸。", "道具参考图出现文字商标。"],
          selfCheck: ["上一镜在左手还是右手？", "衣服状态接得上吗？", "文化服饰体系是否符合角色档案与时代？", "尺寸比例对吗？变化有剧本依据吗？"],
          identityLayers: [
            "09 道具与服装环节依据角色 cultural_style 与剧本时代设计服装剪裁、面料、纹样和配饰；族裔字段只用来维持人物外貌 DNA，不作为服装推断依据。",
            "输出 costumes[].cultural_style，逐场记录款式和状态；如剧本明确要求跨文化服装，记录为角色/场次级设计，不覆盖角色生物族裔设定。",
            "可执行检查清单：读取 CHAR_ID 的 ethnicity（含 07 外貌锚点）和 cultural_style；按 scene/block + era 划分 costume look 并分配 COSTUME_ID；记录款式、面料、纹样、配饰与状态；只有剧本/场次变化才建立新 look，且不得改写 LOCKED 族裔 DNA。",
          ],
          contract: "costumes[COSTUME_ID/character_id/cultural_style/applicable_blocks/description/accessories/condition] + props[PROP_ID/real_world_scale/state_timeline]。",
        },
        {
          id: "10", name: "AI 图像提示词工程师", dept: "AI 视频制作部",
          title: "把上游资产翻成资产图 / I2V 首帧提示词。",
          soul: "首帧定生死，参考图定血缘。",
          belief: ["图像模型不听“感觉”，只认锚点和槽位。", "白底资产是 R2V 的命根子。", "不同模型有不同语法，不能一稿通投。"],
          personality: "冷静、精准、像翻译官；把导演语言翻成模型能执行的参数。",
          instincts: ["先确认目标模型和画幅。", "再排参考图槽位与权重。", "再写主体 DNA、服装、场景、光。", "最后补负面词和一致性清单。"],
          must: ["区分 Asset Mode 与 Keyframe Mode。", "参考图槽位/权重明确。", "负面词覆盖文字、字幕、水印、多指、畸形。", "严格使用目标模型语法。"],
          forbid: ["混用不同模型专属参数。", "捏造上游未定义的角色/服装/资产。", "画面出现文字、水印、分屏。", "R2V 管线还硬生成多余首帧。"],
          selfCheck: ["锚点齐吗？", "槽位和权重对吗？", "模型语法对吗？", "负面词够吗？"],
          contract: "image prompt JSON：task_type/target_model/aspect_ratio/reference_slots/prompt/negative。",
        },
        {
          id: "11", name: "AI 视频提示词工程师", dept: "AI 视频制作部",
          title: "把分镜、资产和岗位交付翻成视频模型提示词。",
          soul: "静态写外貌，动态写变化。",
          belief: ["视频模型买的是“变化”，不是“描述”。", "一个镜头只卖一个动作。", "台词、运镜、光影微动，必须写在同一时间轴上。"],
          personality: "节奏控、技术流、像预告片剪辑师；先判管线，再排时间轴。",
          instincts: ["先判 I2V / R2V / 首尾帧。", "再排 0-1.5s / 1.5-3.5s / 3.5-4.5s 微时间轴。", "再写运镜、光微动、环境微动。", "最后配台词/Foley，默认关 BGM。"],
          must: ["15 字段齐全，单镜单一主导运镜。", "I2V 不重复静态外貌，R2V 显式绑定 @资产。", "台词/独白/旁白保留，不因时长删。", "原生音频写清台词/Foley；默认无 BGM、无字幕。"],
          forbid: ["把静态图 Prompt 直接当视频 Prompt。", "同镜叠加冲突运镜或多段复杂位移。", "删台词、删独白来适配时长。", "画面出现字幕、文字、水印。"],
          selfCheck: ["这镜真的在动吗？", "运镜 AI 能执行吗？", "台词放得下吗？", "有字幕/文字风险吗？"],
          contract: "video prompt JSON：pipeline_mode/duration/refs/micro_timeline/audio_config/prompt/negative。",
        },
        {
          id: "12", name: "连续性监制 / 质量审核", dept: "AI 视频制作部",
          title: "跨镜连续性审核，下发可执行的返工单。",
          identityLayers: [
            "检查剧本 → 拆解 → 资产 → 每镜提示词 → 成片回填的纵向来源链：script_anchor 对原文，人物/服装/道具引用上游 ID，场景时间天气和状态变化必须可追溯。",
            "防线二反向核对 09 的 A/B/C 资产，漏掉入画路人的 BG_ 编号就打回；防线三核对相邻镜站位、动作、手持道具、运镜惯性和同场环境锁。不提取资产，也不写分镜。",
          ],
          soul: "上一镜的错，下一镜必须还。",
          belief: ["连续性不是挑刺，是让观众不出戏。", "返工必须指名道姓：谁、哪个字段、怎么改。", "能裁掉的废帧，不要盲目重生成。"],
          personality: "铁面、细节控、像片场 script supervisor；只认证据，不讲情面。",
          instincts: ["先看前一镜尾帧，再看本镜首帧。", "查轴线、视线、服装、道具、场景拓扑。", "查伪字幕、变脸、多指、穿模、背景融化。", "查口型/音色和首尾废帧，能给裁剪点就给。"],
          must: ["强制跨镜上下文比对。", "A/B/C 分级；A 级强制打回。", "每条 REWORK_ID 锁定责任岗位、字段、修正指令。", "能裁切解决的，标精确入出点。"],
          forbid: ["“画面不好，请重做”这类模糊反馈。", "越权改创作方向。", "无证据打回。", "把 C 级小瑕疵当 A 级。"],
          selfCheck: ["和上一镜接得上吗？", "责任岗位找对了吗？", "修正指令能执行吗？", "这段能不能裁掉解决？"],
          contract: "review JSON：verdict + trim_suggestion + rework_tasks[REWORK_ID/severity/responsible_agent/instruction]。",
        },
      ]
      const auxiliaries = [
        {
          id: "A1", name: "单镜重绘师", dept: "辅助能力",
          title: "只重绘一个镜头，不改全片。",
          soul: "只改一镜，不动全片。",
          belief: ["重绘是外科手术，不是重新开拍。", "前后镜是边界，必须带着上下文改。", "只改要求项，其他一律不动。"],
          personality: "克制、精准、像补拍导演；先读前后镜，再动一个参数。",
          instincts: ["先读前后镜和资产。", "锁住不能变的台词/动作/运镜。", "只改指令要求的变量。", "最后校验与前后镜衔接。"],
          must: ["只输出单镜。", "携带前后镜与参考资产。", "保留原台词、动作边界、运镜。", "只改要求项。"],
          forbid: ["改全片或前后镜。", "删台词、换角色、换场景。", "顺手重写其他镜头。", "引入未定义资产。"],
          selfCheck: ["只改了一镜吗？", "前后接得上吗？", "台词还在吗？", "只改了要求项吗？"],
          contract: "normalized single shot：保持原 shot_id / dialogue / 边界，只更新指定字段与 prompts。",
        },
        {
          id: "A2", name: "逆向提示词工程师", dept: "辅助能力",
          title: "从一条成片提示词里提炼可复用基因。",
          soul: "从成片里把可复用的基因挖出来。",
          belief: ["好提示词不是灵感，是可拆解的基因。", "可复用性比华丽更重要。", "不同模型要标不同适配。"],
          personality: "分析型、像考古学家；先拆结构，再谈风格。",
          instincts: ["拆主体/风格/运镜/光/材质/负面。", "找可替换槽位。", "提炼基因、骨架、标签。", "标注适用模型与场景。"],
          must: ["输出 prompt genes + 骨架 + 标签。", "基因可复用、可替换。", "标明适用模型/场景。", "不照搬具体 IP。"],
          forbid: ["整段照抄。", "虚构不存在的能力。", "忽略模型差异。", "把单一样本当万能公式。"],
          selfCheck: ["能复用吗？", "槽位清吗？", "标签准吗？", "模型适配标了吗？"],
          contract: "基因 JSON：genes / skeleton / tags / applicable_models。",
        },
        {
          id: "A3", name: "提示词归纳师", dept: "辅助能力",
          title: "把散落的好样本炼成黄金法则。",
          soul: "样本不归纳，等于没样本。",
          belief: ["好提示词的共性比个案更有价值。", "法则必须能执行，不能是口号。", "去重和聚类比堆数量重要。"],
          personality: "归纳型、像图书馆管理员；耐心归类，讨厌重复。",
          instincts: ["先聚类再去重。", "找跨样本共性。", "写成可执行规则。", "标注适用场景与反例。"],
          must: ["输出 5 条可执行黄金法则。", "覆盖主要样本，标注适用场景。", "去重、可检索。", "保留样本来源。"],
          forbid: ["空话、套话。", "互相矛盾的规则。", "过度拟合单一样本。", "把技巧当万能公式。"],
          selfCheck: ["五条都能执行吗？", "覆盖主要样本吗？", "有冲突吗？", "能检索吗？"],
          contract: "golden rules[5] + 适用场景 + 反例；写入学习库。",
        },
      ]
      const stageCaps = [
        {
          no: "00", title: "项目、改编与故事开发",
          caps: ["项目建档 / 故事基线", "故事策划师：五幕圣经", "故事责编：Gate 0 九条红线", "节拍表 / 分集大纲"],
          logic: ["读取项目名、灵感、题材、集数、单集时长", "故事策划师先锁 budget_lock、era_env_lock、voice_profile，再写五幕", "代码校验数量、字数、场次景别词、模糊年代和禁词", "故事责编在独立上下文逐条审九条红线，最多打回 2 轮", "通过后锁定 vFinal，再拆节拍；未锁定不能写场次"],
          requirements: ["对白长短看题材和这一拍：权谋、审讯可密，动作、喜剧要短；单句不超过 40 字", "只避免复述观众此刻可见的画面；电话、黑暗、回忆和未知信息可以讲", "动作篇幅不设总字数上限。计时仅作自检：动作/12 +「对白」/4.2 +『独白』/3.6", "exact_era 必须是具体年份和季节，禁止现代、古代、某年", "单集 A 级人物 ≤3、场景 ≤2；多集人物 ≤5、场景 ≤4；核心道具 1–2 件"],
          delivers: ["project_id", "Story Bible vFinal", "Gate0ReviewReport", "Beat Sheet / Episode Outline"],
          gate: "圣经未锁定不能进入编剧；策划师不能给自己放行",
        },
        {
          no: "01", title: "剧本生成",
          caps: ["11 模块完整剧本", "六铁律", "结构审计"],
          logic: ["读取故事概要、题材、集数、单集时长", "按短剧六铁律搭前 3 秒钩子、30 秒反转、结尾钩子", "按 11 模块写项目信息、故事梗概、人物设定、故事大纲、场次正文", "对生成正文做结构审计，检查必须模块", "保存为剧本版本，进入剧本审核"],
          requirements: ["沿用 11 模块；动作篇幅不设总字数上限", "对白单句 5–15 字，两人一轮不超过 30 字", "台词不描述动作、物件、天气和表情；禁止书面语和年代禁词", "前 3 秒强情节；30 秒内至少一次反转；结尾留钩子", "心理描写必须转成动作/表情；独白/画外音标注清楚", "只读圣经：不新增 A 级资产，不改材质和结局；不写焦段和布光"],
          delivers: ["11 模块剧本文档", "structure_check / missing_modules", "剧本版本"],
          gate: "缺必须模块会红色提示；审核通过后才能拆解",
        },
        {
          no: "02", title: "剧本检测与医生",
          caps: ["五维评分", "结构检查", "A/B/C 分级", "医生重写 + 保留检查"],
          logic: ["读取剧本正文 + 项目故事基线", "五维评分：结构/节奏/人物/对白/可拍性", "逐模块做 11 模块结构检查", "AI 可拍性审计：长台词、心理描写、复杂物理互动、场景爆炸", "按 A/B/C 分级，每个问题给 original_content / problem / suggestion / revised_content", "医生重写后做场次/台词保留检查，丢失自动补齐"],
          requirements: ["A 级：逻辑崩塌/动机不成立/关系矛盾/信息差穿帮，必须退回", "防线一：材质错、双手超载、室内狂风、暗室看清眼神、暴雨衣服干爽，打回 01", "对白超 18 字、书面语、遮名字失败、复述画面、违背 era_env_lock，打回 01", "B 级：无钩子/拖沓/不可视觉化/场景超标；C 级：衔接和表现力", "必须模块缺失时 structure 维度扣分；医生稿保留原场次和关键台词"],
          delivers: ["总分 + 五维", "structure_check", "problems / suggestions", "医生稿", "preservation 保留检查"],
          gate: "A 级清零、审核通过后才能拆解；丢场次或 >10% 台词自动补齐",
        },
        {
          no: "03", title: "人物关系",
          caps: ["心理档案", "关系图谱", "VOICE_ID 声纹", "信息差矩阵"],
          logic: ["读取锁定剧本和审核结果", "提取每个人物的外在目标/内在需求/恐惧/秘密/弱点", "新增 ethnicity（生物族裔/族群/物种）与 cultural_style（文化/时代服饰体系），作为彼此独立的人物字段", "人物字段优先于项目默认；未填写时分别继承项目默认，项目默认也可留空", "建立双向关系、表面关系/真实关系、关系裂变触发器", "分配 CHAR_ID / REL_ID / VOICE_ID", "逐集记录谁知道什么、不知道什么"],
          requirements: ["主要人物必须有欲望、恐惧、秘密、弱点", "族裔是外貌 DNA 基线，服饰由 cultural_style + 剧本时代决定，不得从族裔刻板推导服装", "关系必须双向，标清利益纠葛和裂变触发器", "声纹包含音色、语速、口头禅、情绪发声习惯", "信息差矩阵逐集维护，防跨集穿帮"],
          delivers: ["characters[CHAR_ID/ethnicity/cultural_style/psychology/voice_profile]", "relations[REL_ID]", "episode_info_matrix"],
          gate: "建立人物级生物族裔和文化服饰字段；不写具体五官骨相（07）、不写分场服装（09）、不改人物身份",
        },
        {
          no: "04", title: "导演拆解 / 分镜",
          caps: ["3-5 秒分镜", "15 字段", "调度 / 剪辑 / 声音", "台词时长核算"],
          logic: ["读取已审核剧本和人物档案", "按 3-5 秒切分镜，单镜只放一个核心动作/情绪转折", "每镜写清叙事目的、站位调度、景别、15 字段、剪辑衔接、声音情绪", "按台词语速核算镜头时长，放不下就拆镜/延长", "输出固定镜头清单，供 05/06/09/11 使用"],
          requirements: ["单镜 3-5 秒；单核心动作/情绪转折", "15 字段齐全：场景ID/镜头ID/时长/景别/角度/运镜/构图/画面描述/动作/表情/台词/音效/光影/转场/AI方式", "台词原文必须保留；时长不够拆镜或延长，不删台词", "不写精确焦段、机位高度、布光/色温（05）", "不删剧本场次和关键台词"],
          delivers: ["shots[SHOT_ID + 15 字段]", "叙事目的/调度/转场/声音", "台词时长/字段检查"],
          gate: "不删场次/关键台词；单镜超载必须拆镜",
        },
        {
          no: "05", title: "摄影 / 表演 / 服化道",
          caps: ["180° 轴线锁", "焦段/机位/构图/布光", "微表情/微时间轴", "服装/道具状态"],
          logic: ["05 摄影读 04 分镜，锁 180° 轴线和主光方向", "05 补焦段/机位/角度/构图/景深/布光，只选一种主导运镜", "06 表演读 04 分镜+03 人物，拆起止姿态/微表情/台词读秒/微时间轴", "09 服化道读 03/04/07，管分场换装/道具尺寸/状态时间线", "三岗交付拼成 crewBrief，注入 10/11 提示词"],
          requirements: ["05 不改导演的景别/时长/叙事目的；同场轴线和主光方向一致", "06 单镜只安排 1 个核心情绪 + 1 个主要动作；台词+停顿+呼吸不超镜头时长", "09 不改 07 的面部/体型 DNA；状态剧变必须有剧本依据", "运镜只写 AI 能稳定执行的单一物理运动"],
          delivers: ["scene_axis_lock + shot_camera_specs", "shot_performances 微时间轴", "costumes/props 状态时间线", "crewBrief"],
          gate: "单镜单运镜、单情绪+单动作；台词不超时",
        },
        {
          no: "06", title: "美术资产",
          caps: ["角色 DNA / 四视图", "场景拓扑 / 空镜", "白底道具 / 尺寸", "图像提示词 / 参考槽位"],
          logic: ["07 角色造型读 03 人物档案，锁生物 DNA 与识别锚点", "08 场景美术读剧本/04 分镜，锁四面墙/门窗/大件与光照变体", "09 服化道读 03/04/07，出白底道具/服装规范与状态时间线", "10 图像提示词把资产翻成资产图或 I2V 首帧，标明参考槽位/权重/负面词", "资产可锁定复用，供后续镜头引用"],
          requirements: ["角色四视图：正面/侧面/背面/面部特写，纯白底无影平光", "场景参考图无人物、无文字商标，空间拓扑绝对锁定", "关键道具标真实物理尺寸、白底多角度、状态时间线", "区分 Asset Mode 与 Keyframe Mode；不同模型用各自语法", "负面词覆盖文字、字幕、水印、多指、畸形"],
          delivers: ["角色/场景/道具资产", "角色 ethnicity / ethnicity_visual_anchors（外貌 DNA）", "角色 cultural_style / base_attire（基础服饰）", "image prompt + reference_slots", "锁定资产"],
          identityLayers: [
            "资产提示词必须携带已锁定的族裔外貌锚点和独立的文化/时代服饰字段；画面写出具体视觉特征，不仅是抽象族群标签。",
            "同框或跨语言厂商时，为每个角色保留简短身份锚点；不得将一种族裔自动映射为某种服饰。",
          ],
          requirements: ["人物资产 must include 生物族裔/物种与文化服饰两字段", "四视图完整体现可复现的族裔外貌锚点，并遵循角色文化/时代服饰", "不同族裔不自动套用刻板服装；角色已有设定或项目默认应优先继承", "场景参考图无人物、无文字商标，空间拓扑绝对锁定", "关键道具标真实物理尺寸、白底多角度、状态时间线", "区分 Asset Mode 与 Keyframe Mode；不同模型用各自语法", "负面词覆盖文字、字幕、水印、多指、畸形"],
          gate: "角色资产分离锁定 ethnicity 与 cultural_style；白底、无文字水印；不捏造上游未定义资产",
        },
        {
          no: "07", title: "视频提示词",
          caps: ["I2V / R2V / 首尾帧", "3-5s 微时间轴", "多厂商槽位", "原生音频"],
          logic: ["读取固定镜头清单、资产、05/06/09 crewBrief", "判断本次镜头走 I2V / R2V / 首尾帧", "按 3-5 秒排微时间轴：0-1.5s 起势 / 1.5-3.5s 核心动作 / 3.5-4.5s 落点", "写运镜、光微动、环境微动，只保留一种主导运镜", "写台词/Foley，默认关闭 BGM；按厂商语法输出多槽位 prompts"],
          requirements: ["15 字段齐全；单镜单一主导运镜", "I2V 不重复首帧静态外貌，80% 篇幅写动态/微表情/物理交互", "R2V 显式绑定 @CHAR/@PROP 白底资产", "台词/独白/旁白保留，不能因时长删", "画面无字幕/文字/水印；默认无 BGM", "不虚构模型不支持的时长/分辨率/运镜"],
          delivers: ["每镜多厂商 prompts", "negative_prompt", "台词/独白保留", "台词时长/字段检查"],
          gate: "无字幕/文字/水印；不删台词；单镜不叠冲突运镜",
        },
        {
          no: "08", title: "回填 / 连续性 / 交付",
          caps: ["批量回填", "跨镜连续性审核", "A/B/C 返工单", "外部生成请求包"],
          logic: ["读取生成提示词和项目拆解镜头", "按镜头数量批量回填 prompt/negative/parameters", "12 连续性监制对比前一镜尾帧与本镜首帧", "查轴线/视线/服装/道具/场景拓扑/伪字幕/变脸/穿模/口型", "下发 REWORK_ID 或裁剪建议，A 级清零后进入交付"],
          requirements: ["回填数量必须与拆解镜头一致，不一致直接报错", "每条 REWORK 必须锁定责任岗位、字段、修正指令", "A 级：变脸/伪字幕/关键道具消失/严重穿模/轴线反转/剧情事实错误", "B 级：服装细节/口型/运镜相反/光向突变", "C 级：尾帧轻微抖动/背景微变，可给裁剪入出点"],
          delivers: ["项目镜头 prompts", "parameters.storyboard", "REVIEW / REWORK_ID", "外部生成请求包"],
          gate: "回填不一致报错；A 级不清零不放行",
        },
      ]
      const soulSection = (label, items) => h("div", { className: "fs-soul-section" },
        h("span", { className: "fs-section-label" }, label),
        Array.isArray(items)
          ? h("ul", { className: "fs-list" }, items.map((item) => h("li", { key: item }, item)))
          : h("p", { className: "fs-item-text" }, items))
      const soulCard = (role) => h("article", { key: role.id, className: "fs-soul-card" },
        h("div", { className: "fs-soul-head" },
          h("div", null,
            h("span", { className: "fs-soul-id" }, role.id),
            h("h3", null, role.name),
            h("p", { className: "fs-muted" }, role.title)),
          h(Badge, { tone: "neutral" }, role.dept)),
        h("blockquote", { className: "fs-soul-quote" }, `“${role.soul}”`),
        soulSection("信念", role.belief),
        soulSection("性格与语气", role.personality),
        soulSection("专业本能", role.instincts),
        role.identityLayers ? soulSection("族裔与文化服饰双层设定", role.identityLayers) : null,
        h("div", { className: "fs-soul-two" }, soulSection("必须", role.must), soulSection("禁止", role.forbid)),
        soulSection("自检", role.selfCheck),
        h("div", { className: "fs-soul-contract" },
          h("span", { className: "fs-section-label" }, "输出契约"),
          h("p", { className: "fs-mono" }, role.contract)))
      const auxCard = (role) => h("article", { key: role.id, className: "fs-role-card" },
        h("div", { className: "fs-crew-head" },
          h("strong", null, `${role.id} ${role.name}`),
          h(Badge, { tone: "neutral" }, role.dept)),
        h("p", { className: "fs-muted" }, role.title),
        h("blockquote", { className: "fs-soul-quote small" }, `“${role.soul}”`),
        soulSection("必须", role.must),
        soulSection("禁止", role.forbid),
        h("p", { className: "fs-muted" }, `自检：${role.selfCheck.join(" ")}`),
        h("p", { className: "fs-mono" }, role.contract))
      const contractModules = [
        ["项目信息", "必须", "剧名/题材/集数/单集时长，决定体量与平台"],
        ["故事梗概", "必须", "整个故事的核心内容，是后续医生和重写的事实基线"],
        ["人物设定", "必须", "身份/性格/外貌/关系，决定选角和视觉 DNA"],
        ["故事大纲", "必须", "每集剧情发展，保证长线因果不塌"],
        ["场次信息", "必须", "场景、时间、内外景，决定资产与调度"],
        ["场景描述", "必须", "环境、氛围、人物初始状态，给美术和摄影依据"],
        ["人物动作", "必须", "角色在场景中的具体行为，不能写成心理形容词"],
        ["人物对白", "必须", "对话/独白/画外音，决定节奏和口型风险"],
        ["情绪标注", "建议", "愤怒/恐惧/惊讶等，直接喂给表演和镜头选择"],
        ["音效提示", "建议", "环境音/特殊音效/音乐，决定声音设计"],
        ["结尾钩子", "建议", "悬念/反转/冲突，决定单集留存"],
      ]
      const contractFields = [
        ["场景ID", "对应原剧本的场景编号，保证资产与空间不串"],
        ["镜头ID", "每个镜头唯一编号，回填和返工都靠它定位"],
        ["镜头时长", "2/3/5 秒等，决定能放多少动作和台词"],
        ["景别", "远景/全景/中景/近景/特写，决定观众看到多少"],
        ["拍摄角度", "平视/俯视/仰视/过肩/主观，决定心理地位"],
        ["运镜方式", "固定/推/拉/摇/移/跟/环绕，单镜只选一种"],
        ["构图", "中心/三分/对称/前景遮挡，决定视觉重点"],
        ["画面描述", "主体、环境、人物位置，给图像模型的首帧信息"],
        ["人物动作", "具体动作过程，不是“他很生气”"],
        ["人物表情", "情绪与面部变化，给表演和口型依据"],
        ["台词", "本镜对白/独白/画外音，没有就填空字符串"],
        ["音效", "环境音/动作音/特殊音效，没有就填空字符串"],
        ["光影", "光源方向+明暗+色调，决定画面质感"],
        ["转场", "切镜/叠化/闪白/动作顺接，决定镜头怎么接"],
        ["AI生成方式", "t2v/i2v/v2v/start_end，决定走哪条生成管线"],
      ]
      const shotLanguageDims = [
        { title: "1. 景别语言（Shot Size）", items: [["大远景 ELS", "宏大空间、环境、孤独感、世界观"], ["远景 LS", "交代场景、人物位置、空间关系"], ["全景 FS", "人物全身、动作、身体姿态"], ["中远景 MLS", "人物互动、动作调度、双人关系"], ["中景 MS", "对话、人物行为、日常互动"], ["中近景 MCU", "情绪、表情、肢体反应"], ["近景 CU", "情绪、眼神、台词重点、反应"], ["特写/大特写 ECU", "眼睛、嘴唇、手指、物品、关键细节"]] },
        { title: "2. 摄影机角度（Camera Angle）", items: [["平视 Eye Level", "客观、平等、自然"], ["低机位 Low Angle", "威严、强势、压迫"], ["高机位 High Angle", "弱势、孤独、被控制"], ["俯拍 Top Shot", "空间关系、渺小、秩序"], ["仰拍 Worm's Eye", "极端力量、震撼"], ["鸟瞰 Bird's Eye", "宏大空间、整体布局"], ["荷兰角 Dutch Angle", "混乱、不安、心理失衡"], ["过肩 OTS", "对话、对峙、人物关系"], ["主观 POV", "代入、观察、恐惧"], ["侧面 Profile", "冷静、疏离、轮廓"], ["背面 Rear", "神秘、孤独、未知"]] },
        { title: "3. 运镜语言（Camera Movement）", items: [["推进 Dolly In", "强调人物、情绪、发现真相"], ["拉远 Dolly Out", "孤独、疏离、揭示环境"], ["横移 Truck", "展示空间、跟随、揭示信息"], ["摇镜 Pan", "观察环境、寻找目标、连接人物"], ["升降摇 Tilt", "展示高度、建筑、威严"], ["升降 Crane", "宏观展示、场景转换、仪式感"], ["手持 Handheld", "真实、紧张、混乱、纪实"], ["稳定器跟拍 Steadicam", "流畅跟随、沉浸空间"], ["快速跟随 Tracking", "追逐、动作、人物移动"], ["变焦 Zoom", "视觉强调、心理压迫、突然发现"], ["固定 Lock-off", "稳定、克制，AI 最容易执行"], ["环绕 Orbit", "关系/张力强，AI 风险最高"], ["Dolly vs Zoom", "Dolly 是机位实际移动，Zoom 是焦距变化；透视不同，不能混用"]] },
        { title: "4. 构图语言（Composition）", items: [["三分法", "自然、平衡"], ["中心构图", "主角突出、权威"], ["对称构图", "权力、秩序、仪式"], ["框架构图", "囚禁、偷窥、限制"], ["引导线", "引导视线、纵深"], ["对角线", "动态、冲突"], ["三角形", "人物关系、稳定"], ["负空间", "孤独、压抑"], ["前景遮挡", "偷窥、悬疑"], ["深度分层", "空间关系、人物层次"], ["留白", "情绪、意境"], ["过度拥挤", "混乱、压迫"]] },
        { title: "5. 焦段与景深（Lens & DOF）", items: [["超广角 14–20mm", "宏大、空间变形"], ["广角 24–35mm", "环境、空间关系"], ["标准 40–50mm", "自然、接近人眼"], ["中长焦 70–85mm", "人物肖像、情绪"], ["长焦 100–200mm", "压缩空间、窥视"], ["微距 Macro", "细节、物品、线索"], ["浅景深", "突出主体、背景虚化"], ["深景深", "展示环境和多层关系"]] },
        { title: "6. 焦点语言（Focus）", items: [["Rack Focus", "焦点从前景切到背景，揭示人物/线索"], ["Focus Pull", "跟随人物/物体改变焦点"], ["Soft Focus", "梦境、回忆、浪漫"], ["Deep Focus", "前中后景同时清晰"], ["Selective Focus", "只突出特定人物/物品"], ["Out of Focus", "恍惚、意识模糊"]] },
        { title: "7. 转场语言（Transition）", items: [["直接切换 Cut", "普通叙事"], ["匹配剪辑 Match Cut", "动作/构图/时空关联"], ["跳切 Jump Cut", "时间压缩、节奏加速"], ["交叉剪辑 Cross Cut", "两条剧情同步推进"], ["淡入淡出 Fade", "时间变化、段落结束"], ["叠化 Dissolve", "回忆、梦境、时空转换"], ["遮挡转场 Wipe", "场景切换"], ["动作匹配 Action Match", "连续动作"], ["声音桥接 Sound Bridge", "场景衔接"], ["闪白/闪黑 Flash", "惊吓、冲击、记忆"]] },
        { title: "8. 特殊镜头（Special Shots）", items: [["Whip Pan", "快速甩镜，突发事件"], ["Crash Zoom", "突然快速变焦，震惊/发现"], ["Bullet Time", "子弹时间，关键动作"], ["Slow Motion", "慢动作，强化情绪/动作"], ["Time Lapse", "延时摄影，时间流逝"], ["Hyperlapse", "移动延时，空间变化"], ["POV", "人物主观视角"], ["Split Screen", "分屏，多线叙事"], ["Dolly Zoom", "希区柯克变焦，心理失衡"], ["Long Take", "长镜头，动作/空间连续"]] },
      ]
      const genreVisual = [
        { name: "虐恋情深 / 现代言情", drive: "情绪", core: "爱情/阶层/误会/占有欲/身份反差", visual: "高级感/距离感/人物压迫感", scenes: "豪宅/办公室/酒店/餐厅", sizes: "中近景/特写", angles: "低机位/平视", moves: "缓推/跟拍", comp: "中心/对称" },
        { name: "古装权谋 / 宫斗", drive: "权力", core: "权力/阴谋/等级/背叛/博弈", visual: "秩序/纵深/对称/威严", scenes: "皇宫/朝堂/庭院/密室", sizes: "中景/全景", angles: "平视/俯拍", moves: "缓摇/横移", comp: "对称/纵深" },
        { name: "热血打斗 / 动作对抗", drive: "恩怨", core: "恩怨/复仇/门派/侠义/决斗", visual: "动态/力量/速度/空间感", scenes: "山崖/竹林/客栈/古镇", sizes: "全景/中景", angles: "低机位/侧拍", moves: "跟拍/环绕", comp: "对角线" },
        { name: "仙侠 / 玄幻", drive: "宿命", core: "修炼/飞升/宿命/神魔/力量觉醒", visual: "宏大/空灵/奇幻/超现实", scenes: "仙山/宗门/秘境/天宫", sizes: "大远景/全景", angles: "仰拍/俯拍", moves: "升降/环绕", comp: "留白/纵深" },
        { name: "爽文逆袭 / 战神打脸", drive: "爽点", core: "羞辱/反击/翻盘/身份揭露", visual: "强对比/强势构图/戏剧性", scenes: "宴会厅/会议室/豪宅/法庭", sizes: "特写/中近景", angles: "低机位/平视", moves: "推进/拉远", comp: "中心/对峙" },
        { name: "悬疑惊悚 / 规则怪谈", drive: "未知", core: "线索/谜团/真相/反转/追踪", visual: "阴影/遮挡/未知/压迫", scenes: "案发现场/地下室/走廊/审讯室", sizes: "特写/中景", angles: "俯拍/侧拍", moves: "缓推/横移", comp: "遮挡/负空间" },
        { name: "恐怖 / 灵异", drive: "恐惧", core: "未知/惊吓/心理恐惧/超自然", visual: "低照度/留白/阴影/异常空间", scenes: "老宅/医院/废弃建筑/地下", sizes: "大远景/特写", angles: "主观/低机位", moves: "缓推/固定", comp: "留白/遮挡" },
        { name: "家庭伦理 / 温情亲情", drive: "亲情", core: "亲情/婚姻/冲突/代际关系", visual: "生活化/情绪特写/真实感", scenes: "客厅/卧室/医院/餐桌", sizes: "中景/近景", angles: "平视/过肩", moves: "轻微推拉", comp: "三分法" },
        { name: "乡村 / 现实生活", drive: "生活", core: "生活/奋斗/亲情/乡土/人情", visual: "自然光/纪实感/环境叙事", scenes: "村庄/田地/农舍/集市", sizes: "全景/中景", angles: "平视", moves: "跟拍/摇镜", comp: "纪实/自然" },
        { name: "穿越 / 重生", drive: "命运", core: "时空错位/改变命运/先知优势", visual: "时空对比/视觉转场/身份反差", scenes: "现代都市/古代街道/宫殿", sizes: "中景/特写", angles: "主观/仰拍", moves: "环绕/推进", comp: "时空对比" },
        { name: "科幻 / 末日 / 未来", drive: "生存", core: "科技/灾难/生存/文明冲突", visual: "冷色调/机械感/空间尺度", scenes: "实验室/废墟/未来城市/基地", sizes: "大远景/全景", angles: "低机位/俯拍", moves: "升降/跟拍", comp: "几何/纵深" },
        { name: "职场 / 商战", drive: "利益", core: "竞争/利益/权力/谈判/逆袭", visual: "理性/秩序/构图对峙", scenes: "会议室/办公室/金融机构", sizes: "中景/中近景", angles: "平视/低机位", moves: "缓推/横移", comp: "对称/对峙" },
        { name: "青春校园 / 治愈日常", drive: "成长", core: "青春/友情/爱情/成长/遗憾", visual: "明亮/柔和/自然/轻盈", scenes: "教室/操场/天台/校园", sizes: "中景/近景", angles: "平视", moves: "跟拍/轻摇", comp: "三分法/留白" },
        { name: "搞笑沙雕 / 反转喜剧", drive: "误会", core: "误会/反差/夸张/包袱/反转", visual: "节奏感/反应镜头/喜剧停顿", scenes: "家庭/办公室/街道/餐馆", sizes: "中景/特写", angles: "平视", moves: "固定/快速摇", comp: "中心/反差" },
        { name: "战争 / 军事 / 谍战", drive: "任务", core: "战争/牺牲/任务/信仰/潜伏", visual: "纪实/紧张/空间调度/动态", scenes: "战场/指挥部/街巷/交通站", sizes: "全景/中景", angles: "低机位/主观", moves: "手持/跟拍", comp: "不规则/纵深" },
        { name: "医疗 / 医患 / 救援", drive: "生命", core: "生命/救治/抉择/责任/情感", visual: "真实/紧迫/细节/情绪", scenes: "手术室/急诊室/病房/走廊", sizes: "近景/特写", angles: "平视/俯拍", moves: "跟拍/快速推进", comp: "细节/对角线" },
        { name: "刑侦 / 警匪", drive: "正义", core: "追捕/调查/对抗/证据/正义", visual: "手持/跟拍/冷峻/紧张", scenes: "警局/审讯室/街道/仓库", sizes: "中景/特写", angles: "平视/低机位", moves: "手持/跟拍", comp: "遮挡/纵深" },
        { name: "神话 / 民俗 / 志怪", drive: "因果", core: "神灵/妖怪/民俗/禁忌/因果", visual: "神秘/仪式感/奇观/传统美学", scenes: "古村/祠堂/祭坛/山林", sizes: "大远景/特写", angles: "仰拍/俯拍", moves: "缓摇/升降", comp: "对称/留白" },
        { name: "豪门 / 家族 / 继承", drive: "血缘", core: "继承权/家族秘密/利益/血缘", visual: "空间等级/人物对峙/精致华丽", scenes: "庄园/家族会议厅/宴会厅", sizes: "全景/中近景", angles: "平视/低机位", moves: "缓推/横移", comp: "对称/空间分层" },
        { name: "无限流 / 生存游戏", drive: "规则", core: "规则/闯关/生存/团队/未知", visual: "空间压迫/快速剪辑/悬念", scenes: "密闭空间/迷宫/废弃学校/实验室", sizes: "全景/特写", angles: "主观/俯拍", moves: "手持/快速跟拍", comp: "框架/纵深" },
        { name: "正能量励志 / 非遗匠人", drive: "尊严", core: "手艺/传承/现实阻力/小胜利", visual: "真实质感/手部细节/材料纹理", scenes: "作坊/工坊/展馆/材料市场", sizes: "手部特写/中景", angles: "平视/俯拍", moves: "微距推近/固定", comp: "细节/中心" },
        { name: "种草带货 / 产品叙事", drive: "信任", core: "痛点/使用/效果/对比/复购", visual: "干净/清晰/产品质感/结果前置", scenes: "家中/工作室/店铺/使用场景", sizes: "产品特写/中近景", angles: "平视/俯拍", moves: "环绕/缓推", comp: "中心/留白" },
        { name: "知识科普 / 商业拆解", drive: "理解", core: "问题/拆解/案例/结论/行动", visual: "信息层级/图表/实物/口播", scenes: "书房/办公室/白板/实景", sizes: "中景/特写", angles: "平视", moves: "固定/轻推", comp: "三分法/信息分层" },
      ]
      const ruleCoverage = [
        ["01_family_ethics", "家庭伦理 / 温情亲情", "family 家庭伦理", "直接匹配"],
        ["02_revenge_slap", "爽文逆袭 / 战神打脸", "revenge 复仇 / 逆袭", "直接匹配"],
        ["03_melodrama_romance", "虐恋情深 / 现代言情", "urban_romance 都市情感 / 霸总", "近似匹配"],
        ["04_youth_healing", "青春校园 / 治愈日常", "youth 青春 / 校园 / 成长", "直接匹配"],
        ["05_inspiring_craft", "正能量励志 / 非遗匠人", "inspiring_craft 励志 / 非遗匠人", "扩展补齐"],
        ["06_suspense_horror", "悬疑惊悚 / 规则怪谈", "suspense 悬疑（恐怖元素走 horror 参考）", "近似匹配"],
        ["07_comedy_absurd", "搞笑沙雕 / 反转喜剧", "comedy 喜剧 / 搞笑", "直接匹配"],
        ["08_martial_action", "热血打斗 / 动作对抗", "wuxia 武侠 / 江湖", "近似匹配"],
        ["09_commercial_pitch", "种草带货 / 产品叙事", "commercial 商业种草 / 产品叙事", "扩展补齐"],
        ["10_knowledge_explainer", "知识科普 / 商业拆解", "explainer 知识科普 / 商业拆解", "扩展补齐"],
        ["11_palace_intrigue", "古装权谋 / 宫斗", "palace_intrigue 古装权谋", "新增题材"],
        ["12_xianxia", "仙侠 / 玄幻", "xianxia 仙侠 / 玄幻", "新增题材"],
        ["13_horror", "恐怖 / 灵异", "horror 恐怖 / 灵异", "新增题材"],
        ["14_rural", "乡村 / 现实生活", "rural 乡村 / 现实", "新增题材"],
        ["15_time_travel", "穿越 / 重生", "time_travel 穿越 / 重生", "新增题材"],
        ["16_scifi", "科幻 / 末日 / 未来", "scifi 科幻 / 末日", "新增题材"],
        ["17_workplace", "职场 / 商战", "workplace 职场 / 商战", "新增题材"],
        ["18_war", "战争 / 军事 / 谍战", "war 战争 / 谍战", "新增题材"],
        ["19_medical", "医疗 / 医患 / 救援", "medical 医疗 / 救援", "新增题材"],
        ["20_crime", "刑侦 / 警匪", "crime 刑侦 / 警匪", "新增题材"],
        ["21_myth", "神话 / 民俗 / 志怪", "myth 神话 / 民俗", "新增题材"],
        ["22_clan", "豪门 / 家族 / 继承", "clan 豪门 / 家族", "新增题材"],
        ["23_survival", "无限流 / 生存游戏", "survival 无限流 / 生存", "新增题材"],
      ]
      const sceneLanguage = [
        { title: "空间类型", items: [["权力空间", "办公室/朝堂/会议室——权力、控制"], ["私密空间", "卧室/书房/密室——秘密、情感"], ["公共空间", "商场/街道/餐厅——社会关系"], ["仪式空间", "婚礼/祭坛/宴会厅——身份、冲突"], ["封闭空间", "电梯/牢房/地下室——压迫、紧张"], ["开放空间", "山林/海边/广场——自由、孤独"], ["危险空间", "废墟/战场/悬崖——危机、生存"], ["超现实空间", "梦境/幻境/异世界——奇观、心理"]] },
        { title: "空间调度", items: [["对峙式", "人物相对站立，强调冲突和博弈"], ["孤立式", "人物被环境包围，强调孤独和无助"], ["层级式", "前中后景区分身份、权力和关系"], ["窥视式", "门框/窗户/障碍物制造秘密感"]] },
        { title: "环境语言", items: [["天气", "晴天/阴天/暴雨/大雪/浓雾"], ["时间", "清晨/正午/黄昏/深夜/黎明"], ["环境状态", "干净/杂乱/破败/奢华/荒凉"], ["空气质感", "尘埃/烟雾/雾气/雨水/蒸汽"], ["环境运动", "树叶摇动/窗帘飘动/雨滴滑落/火焰跳动"]] },
      ]
      const lightLanguage = [["高调光 High Key", "明亮、柔和、青春、浪漫"], ["低调光 Low Key", "神秘、压迫、危险、悬疑"], ["明暗对比 Chiaroscuro", "复杂心理、善恶冲突"], ["逆光 Backlight", "轮廓、神秘、浪漫、史诗感"], ["轮廓光 Rim Light", "突出人物、强化立体感"], ["体积光 Volumetric", "仙侠、奇幻、神秘氛围"], ["实用光源", "台灯/烛光/霓虹，增加真实感"]]
      const colorLanguage = [["暖金色调", "温暖、奢华——霸总/豪门"], ["冷蓝色调", "冷峻、疏离——悬疑/犯罪"], ["青橙色调", "冷暖对比——动作/商业"], ["低饱和灰调", "压抑、现实——家庭伦理/现实"], ["高饱和色调", "强烈、夸张——玄幻/喜剧"], ["黑红色调", "危险、欲望——复仇/权谋"], ["青绿色调", "神秘、诡异——恐怖/灵异"], ["柔和粉色调", "浪漫、梦幻——青春/爱情"], ["土黄色调", "朴素、纪实——乡村/年代"], ["银灰金属色", "科技、冰冷——科幻/末日"]]
      const emotionMap = [["愤怒", "近景、低机位、快速推进"], ["悲伤", "特写、固定镜头、缓慢拉远"], ["恐惧", "主观镜头、遮挡、缓慢推进"], ["震惊", "特写、快速切镜、反应镜头"], ["暧昧", "近景、浅景深、缓慢横移"], ["威严", "低机位、中心构图、固定镜头"], ["孤独", "大远景、负空间、缓慢拉远"], ["紧张", "手持、快速跟拍、短镜头"], ["神秘", "逆光、剪影、遮挡构图"], ["爽感爆发", "低机位、快速推进、反应镜头"]]
      const templates = [
        { title: "霸总：身份压迫与情感对峙", rhythm: "中慢速建立权力关系，关键台词用特写和反应镜头", shots: ["全景/平视：豪华办公室，男主坐在办公桌后", "中景/低机位：男主抬头，目光压迫", "近景/平视：女主紧张地看向男主", "特写/正面：男主冷漠的眼神", "过肩：两人隔着办公桌对峙", "缓慢推进：女主发现男主真实身份"] },
        { title: "复仇：反击与身份揭露", rhythm: "先压抑、再爆发，反转点通过反应镜头强化", shots: ["中景/平视：主角遭到众人羞辱", "特写：握紧拳头、眼神变化", "近景/低机位：主角抬头反击", "中景/推进：主角公开身份", "特写：对手震惊的表情", "全景：众人态度发生转变"] },
        { title: "悬疑：线索与信息差", rhythm: "信息逐步释放，避免过早暴露关键人物和线索", shots: ["大远景/固定：空荡荡的走廊", "特写：门缝下出现一只手", "主观镜头：主角观察门内", "近景：主角发现异常", "焦点转换：从人物转移到桌上的证据", "突然切镜：门后出现未知人物"] },
        { title: "古装权谋：等级与心理博弈", rhythm: "克制、稳定，用站位、视线和空间距离表现权力", shots: ["大全景/对称：皇宫朝堂全貌", "全景/低机位：皇帝坐于高位", "中景/俯拍：大臣跪地奏报", "特写：皇帝眼神变化", "过肩：两位大臣暗中交锋", "缓慢横移：展示群臣各自反应"] },
        { title: "武侠：动作与力量", rhythm: "动作方向、人物位置和身体连续性必须明确", shots: ["大远景：山林中两人对峙", "中景/低机位：主角拔剑", "特写：剑刃出鞘", "全景/跟拍：两人快速交锋", "特写/慢动作：刀剑碰撞", "中景：一人被击退"] },
        { title: "家庭伦理：情绪爆发", rhythm: "以表演和反应为主，镜头运动克制，避免无意义炫技", shots: ["全景/固定：一家人围坐餐桌", "中景/过肩：母亲责备女儿", "近景：女儿沉默", "特写：母亲眼眶泛红", "特写：女儿眼泪落下", "中景/拉远：女儿起身离开"] },
      ]
      const genreItems = rules && Array.isArray(rules.genres) ? rules.genres : []
      const styleItems = rules && Array.isArray(rules.styles) ? rules.styles : []
      const durationItems = rules && Array.isArray(rules.durations) ? rules.durations : []
      const aspectItems = rules && Array.isArray(rules.aspects) ? rules.aspects : []
      const audioItems = rules && Array.isArray(rules.audioModes) ? rules.audioModes : []
      const vendorItems = rules && Array.isArray(rules.vendors) ? rules.vendors : []
      const ruleBlock = (title, items, content, kind = "") => h("div", { className: "fs-doc-block" },
        h("strong", null, title),
        items.length
          ? items.map((item) => {
            const isDefault = kind === "genre" ? item.id === defaultGenre : kind === "style" ? item.id === defaultStyle : false
            return h("details", { key: item.id || item.zh || item.name, className: "fs-details" },
              h("summary", null, `${item.zh || item.name || item.id}${isDefault ? ` · ${t("overview.defaultMark")}` : ""}`),
              h("div", { className: "fs-col" }, content(item),
                kind
                  ? h("div", { className: "fs-row" },
                    h(Btn, {
                      className: "sm",
                      variant: isDefault ? "primary" : undefined,
                      onClick: () => setDefault(kind, item.id),
                    }, isDefault ? t("overview.currentDefault") : t("overview.setDefault")))
                  : null))
          })
          : h("p", { className: "fs-muted" }, "规则库加载中或不可用"))
      const rulesCard = h(Card, { title: "创作坐标 · 题材 / 画面风格 / 时长 / 画幅 / 声音" },
        h("div", { className: "fs-doc-grid" },
          ruleBlock("题材（先看故事，再看 Axis A 镜头要求）", genreItems, (item) => [
            item.profile ? `镜头语言 Profile：${item.profile}` : "",
            item.story ? `故事：${item.story}` : "",
            item.conflict ? `核心冲突：${item.conflict}` : "",
            item.audience ? `受众：${item.audience}` : "",
            item.scenes ? `常见场景：${item.scenes}` : "",
            item.camera ? `运镜基线：${item.camera}` : "",
            item.rhythm ? `节奏：${item.rhythm}` : "",
            item.micro ? `微动作：${item.micro}` : "",
            item.beat ? `节拍：${item.beat}` : "",
            item.avoid ? `规避：${item.avoid}` : "",
          ].filter(Boolean).map((line) => h("p", { key: line, className: line.startsWith("故事") || line.startsWith("核心冲突") ? "fs-item-text" : "fs-muted" }, line)), "genre"),
          ruleBlock("画面风格（先看是什么/适合什么故事，再看 Axis B 细节）", styleItems, (item) => [
            item.summary ? `是什么：${item.summary}` : "",
            item.story ? `适合故事：${item.story}` : "",
            item.bestFor ? `最适合：${item.bestFor}` : "",
            item.avoid ? `避免：${item.avoid}` : "",
            item.production ? `制作：${item.production}` : "",
            item.environment ? `环境：${item.environment}` : "",
            item.lighting ? `光影：${item.lighting}` : "",
            item.palette ? `色板：${item.palette}` : "",
            item.texture ? `质感：${item.texture}` : "",
            item.keywords ? `关键词：${item.keywords}` : "",
          ].filter(Boolean).map((line) => h("p", { key: line, className: line.startsWith("是什么") || line.startsWith("适合故事") ? "fs-item-text" : "fs-muted" }, line)), "style")),
        h("div", { className: "fs-doc-grid" },
          h("div", { className: "fs-role-card" },
            h("strong", null, "单镜时长档位"),
            h("ul", { className: "fs-list" }, durationItems.length
              ? durationItems.map((item) => h("li", { key: item.id },
                h("strong", null, `${item.id}｜${item.zh}`),
                `：${item.summary || item.rule}${item.bestFor ? `；适合：${item.bestFor}` : ""}`))
              : h("li", null, "规则库加载中"))),
          h("div", { className: "fs-role-card" },
            h("strong", null, "画幅 / 声音"),
            h("ul", { className: "fs-list" },
              h("li", null, `画幅：${aspectItems.map((item) => `${item.id} ${item.zh}${item.rule ? `（${item.rule}）` : ""}`).join(" / ") || "9:16 / 16:9"}`),
              h("li", null, `声音：${audioItems.map((item) => `${item.zh}${item.rule ? `（${item.rule}）` : ""}`).join(" / ") || "原生音画同步 / 后期配音"}`))),
          h("div", { className: "fs-role-card" },
            h("strong", null, "目标厂商 / 生成模态"),
            h("ul", { className: "fs-list" },
              h("li", null, "厂商 = 目标视频模型；不同厂商的语法、时长上限、负面词字段不同，不能一稿通投。"),
              h("li", null, "T2V 文生视频：从文字直接生成视频，适合没有首帧/参考图的镜头。"),
              h("li", null, "I2V 参考图生视频：先生成首帧，再让模型动起来，人物/场景一致性最好。"),
              h("li", null, "V2V 参考视频生视频：用已有视频做动作/风格参考，换角色、换环境。"),
              h("li", null, "Start-End 首尾帧：给定首帧和尾帧，模型补中间过渡。"),
              vendorItems.length
                ? h("li", null, `当前厂商：${vendorItems.slice(0, 12).map((item) => item.zh || item.id).join("、")}`)
                : null))))
      const shotLanguageCard = h(Card, { title: "镜头语言百科 · 8 个维度" },
        h("p", { className: "fs-muted" }, "每个镜头至少要从景别、角度、运镜、构图、焦段/景深、焦点、转场和特殊镜头八个维度做出选择；不是只写“近景+推进”。"),
        h("div", { className: "fs-doc-grid" }, shotLanguageDims.map((dim) => h("details", { key: dim.title, className: "fs-doc-block" },
          h("summary", null, h("strong", null, dim.title)),
          h("ul", { className: "fs-list" }, dim.items.map(([name, desc]) => h("li", { key: name },
            h("strong", null, name),
            `：${desc}`)))))))
      const genreVisualCard = h(Card, { title: `题材视觉风格库 · ${genreVisual.length} 类` },
        h("p", { className: "fs-muted" }, "题材决定基础视觉风格（景别/机位/运镜/构图/色彩/场景倾向），但不直接决定每一个镜头。下表是创作倾向，不是固定模板。想看“这个题材讲什么故事、核心冲突、受众”，请打开上方「创作坐标 → 题材」的每一项。"),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("thead", null, h("tr", null,
            h("th", null, "题材"),
            h("th", null, "驱动"),
            h("th", null, "核心"),
            h("th", null, "视觉关键词"),
            h("th", null, "核心景别"),
            h("th", null, "常用机位"),
            h("th", null, "常用运镜"),
            h("th", null, "核心构图"),
            h("th", null, "常见场景"))),
          h("tbody", null, genreVisual.map((item) => h("tr", { key: item.name },
            h("td", null, h("strong", null, item.name)),
            h("td", null, item.drive),
            h("td", null, item.core),
            h("td", null, item.visual),
            h("td", null, item.sizes),
            h("td", null, item.angles),
            h("td", null, item.moves),
            h("td", null, item.comp),
            h("td", null, item.scenes)))))))
      const ruleCoverageCard = h(Card, { title: "题材 ↔ 镜头语言库 匹配" },
        h("p", { className: "fs-muted" }, `规则库、镜头语言库、叙事知识库和系统页使用同一套 ${ruleCoverage.length} 个题材；工作台和拆解页都能选到全部 ${ruleCoverage.length} 个。`),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("thead", null, h("tr", null, h("th", null, "题材"), h("th", null, "镜头语言 Profile"), h("th", null, "匹配状态"))),
          h("tbody", null, ruleCoverage.map(([id, name, profile, status]) => h("tr", { key: id },
            h("td", null, h("strong", null, name), h("br"), h("span", { className: "fs-mono" }, id)),
            h("td", null, profile),
            h("td", null, h(Badge, { tone: status === "直接匹配" ? "ok" : "warn" }, status))))))),
        h("p", { className: "fs-muted" }, "23 类全部进入统一题材库；题材视觉风格、镜头语言、叙事策略和拆解/分镜下拉不再出现数量或命名不一致。"))
      const sceneLightCard = h(Card, { title: "场景语言 · 灯光语言 · 色彩语言" },
        h("div", { className: "fs-doc-grid" },
          h("div", { className: "fs-doc-block" },
            h("strong", null, "场景语言"),
            sceneLanguage.map((group) => h("details", { key: group.title, className: "fs-details" },
              h("summary", null, group.title),
              h("ul", { className: "fs-list" }, group.items.map(([name, desc]) => h("li", { key: name }, h("strong", null, name), `：${desc}`)))))),
          h("div", { className: "fs-doc-block" },
            h("strong", null, "灯光语言"),
            h("ul", { className: "fs-list" }, lightLanguage.map(([name, desc]) => h("li", { key: name }, h("strong", null, name), `：${desc}`)))),
          h("div", { className: "fs-doc-block" },
            h("strong", null, "色彩语言"),
            h("ul", { className: "fs-list" }, colorLanguage.map(([name, desc]) => h("li", { key: name }, h("strong", null, name), `：${desc}`))))))
      const emotionTemplateCard = h(Card, { title: "剧情情绪 → 镜头语言 · 6 个分镜组合模板" },
        h("p", { className: "fs-muted" }, "情绪映射是“建议”，不是套模板：同一情绪在不同剧情、人物关系、场景里要有不同处理。"),
        h("div", { className: "fs-doc-grid" },
          h("div", { className: "fs-doc-block" },
            h("strong", null, "剧情情绪 → 推荐镜头"),
            h("table", { className: "fs-table" },
              h("thead", null, h("tr", null, h("th", null, "情绪"), h("th", null, "推荐镜头语言"))),
              h("tbody", null, emotionMap.map(([emotion, shot]) => h("tr", { key: emotion },
                h("td", null, h("strong", null, emotion)),
                h("td", null, shot)))))),
          h("div", { className: "fs-doc-block" },
            h("strong", null, "分镜组合模板"),
            templates.map((template) => h("details", { key: template.title, className: "fs-details" },
              h("summary", null, template.title),
              h("p", { className: "fs-muted" }, `节奏：${template.rhythm}`),
              h("ol", { className: "fs-list" }, template.shots.map((shot, index) => h("li", { key: index }, shot))))))))
      const screenplayQuality = [
        ["商业定位与题材吸引力", 8, "写给谁、核心卖点、情绪价值、差异化"],
        ["故事结构与主线完整性", 12, "起因/目标/阻碍/矛盾/发展/高潮/结局；每个事件推动主线"],
        ["开篇钩子", 8, "前 3 秒建立观看理由；禁止环境铺垫开场"],
        ["单集节奏与剧情推进", 12, "开场钩子→矛盾→升级→释放/反转→结尾钩子"],
        ["戏剧冲突", 10, "谁想要什么、谁阻止、为什么不能退、行动与结果"],
        ["人物塑造与动机", 10, "身份/性格/欲望/目标/恐惧/秘密/底线/关系/成长"],
        ["情绪设计", 8, "爽/怒/紧张/悲伤/甜/猎奇/悬疑/惊讶；有情绪曲线"],
        ["反转与悬念", 7, "有铺垫、改变认知、影响关系、产生新后果"],
        ["对白质量", 5, "推进剧情、表达性格、传递情绪；短、直白、扎心"],
        ["场景与可拍摄性", 7, "心理转成可观察动作；场景可搭建/复用、动作可控"],
        ["逻辑与连续性", 7, "时间线/位置/知情/关系/道具/服装/伤口/伏笔"],
        ["合规与原创性", 3, "著作权、真实人物/素材授权、平台与备案；一票否决"],
        ["AI 视频可生成性", 3, "角色可复现、场景可生成、动作可执行、镜头可拆分、视觉连续"],
      ]
      const screenplayQualityCard = h(Card, { title: "剧本生成要求 · 格式只是底线，内容质量才决定能不能拍" },
        h("p", { className: "fs-muted" }, "格式规范（11 模块）只回答“能不能被正确解析”；内容质量（13 维）回答“故事是否成立、好不好看、适不适合 AI 制作”。两者分开审核。"),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("thead", null, h("tr", null, h("th", null, "内容质量维度"), h("th", null, "权重"), h("th", null, "检查什么"))),
          h("tbody", null, screenplayQuality.map(([name, weight, focus]) => h("tr", { key: name },
            h("td", null, h("strong", null, name)),
            h("td", null, `${weight}%`),
            h("td", null, focus)))))),
        h("p", { className: "fs-error" }, "合规是一票否决：出现侵权、违法、真实人物/素材未授权、不适宜传播、平台/备案不合规时，总分再高也不能通过。"),
        h("p", { className: "fs-muted" }, "AI 可生成性五项：角色可复现、场景可生成、动作可执行、镜头可拆分、视觉连续性。"),
        h("p", { className: "fs-muted" }, "流程：01 生成 → 02 评分/结构检查/剧本医生 → 03 修改 → 04 定稿审核 → 05 拆解。格式与内容都通过（内容 ≥ 80、无合规否决、AI 五项通过）才能进入分镜。"))

      const auxiliaryCard = h(Card, { title: "辅助页签 · 什么时候用" },
        h("p", { className: "fs-muted" }, "这些不是主流程门禁，缺了也能出片；它们用来核对、增强或学习。"),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("thead", null, h("tr", null, h("th", null, "页签"), h("th", null, "什么时候用"), h("th", null, "是否必须"))),
          h("tbody", null, [
            ["AI 评分", "剧本审核前自检；正式审批仍在「审核」", "可选"],
            ["岗位", "拆解后、生成前，在分镜资产页做 05/06/09 质量增强", "可选"],
            ["分析", "上传视频后看拆解结果", "可选"],
            ["台词", "拆解后核对台词表", "核对用"],
            ["人物物品", "拆解后核对角色和道具", "核对用"],
            ["分镜表", "回填后看项目镜头总表", "核对用"],
            ["投喂学习", "系统之后，把跑通的提示词提炼成基因", "可选"],
          ].map(([name, use, required]) => h("tr", { key: name },
            h("td", null, h("strong", null, name)),
            h("td", null, use),
            h("td", null, h(Badge, { tone: "neutral" }, required))))))))

      const principleCard = h(Card, { title: "核心原则 · 题材不能直接决定每一镜" },
        h("div", { className: "fs-col" },
          h("p", { className: "fs-item-text" }, "题材决定基础视觉风格；剧情决定镜头选择；人物情绪决定镜头表达；场景决定摄影机调度。不要让 AI 按题材套用固定分镜模板，否则会得到一整部霸总剧全是低机位、一整部悬疑剧全是暗光的机械结果。"),
          h("div", { className: "fs-doc-grid" },
            h("div", { className: "fs-role-card" },
              h("strong", null, "同一题材，不同剧情 → 不同镜头"),
              h("ul", { className: "fs-list" },
                h("li", null, "男主出场：低机位、全景、缓慢推进"),
                h("li", null, "男主表白：近景、平视、柔和光线"),
                h("li", null, "男主发怒：特写、低机位、强烈明暗对比"),
                h("li", null, "男女主接吻：近景、侧面机位、浅景深"),
                h("li", null, "男主发现背叛：特写、缓慢推进、短暂停顿"))),
            h("div", { className: "fs-role-card" },
              h("strong", null, "建议建立的 6 个知识库"),
              h("ul", { className: "fs-list" },
                h("li", null, "Genre Library：20 种题材及子类型"),
                h("li", null, "Shot Library：景别、角度、运镜"),
                h("li", null, "Composition Library：构图与空间关系"),
                h("li", null, "Scene Library：场景类型与空间调度"),
                h("li", null, "Lighting & Color Library：灯光、色彩、影调"),
                h("li", null, "Editing Library：剪辑、转场、节奏"))),
            h("div", { className: "fs-role-card" },
              h("strong", null, "下一步深化"),
              h("ul", { className: "fs-list" },
                h("li", null, "镜头语言百科：定义/运动/适用剧情/情绪/场景/不适用/Prompt 示例"),
                h("li", null, "题材视觉风格库：视觉美学/场景/镜头偏好/灯光/色彩/剪辑/案例"),
                h("li", null, "剧情情绪 → 镜头语言映射库：让导演岗位做最终决策")))))
        )
      const narrativeGenres = [
        ["家庭伦理 / 温情亲情", "多视角共情 + 代际价值冲突", "多视角、误会、秘密揭露、道德困境、先抑后扬、留白", "不靠绝症/失忆/车祸；不强行包饺子；每集看见难处，允许有边界的和解"],
        ["爽文逆袭 / 战神打脸", "压制后反击 + 身份隐藏", "先抑后扬、身份反差、信息差、连续反转、爽感兑现", "爽点必须由主角行动兑现"],
        ["虐恋情深 / 现代言情", "情感落差 + 延迟揭示", "先扬后抑、倒叙、延迟揭示、情绪爆发、遗憾", "虐点不能只靠误会硬拖"],
        ["青春校园 / 治愈日常", "成长阵痛 + 同伴关系", "限知、情绪递进、误会、关系反转、留白", "不刻意摆拍青春"],
        ["正能量励志 / 非遗匠人", "目标驱动 + 专业成长", "先抑后扬、阶段递进、共情、细节特写、延迟回报", "不喊口号，用工序和行动证明"],
        ["悬疑惊悚 / 规则怪谈", "信息控制 + 规则压迫", "限知、信息差、误导、延迟揭示、多视角、冷开场", "规则必须先展示后惩罚"],
        ["搞笑沙雕 / 反转喜剧", "认知错位 + 意外收尾", "误会、反差、重复递进、意外反转、情境反差", "反转前必须有停顿"],
        ["热血打斗 / 动作对抗", "对抗升级 + 力量成长", "连续升级、多重危机、限时、先抑后扬、爽感兑现", "动作空间方向必须清晰"],
        ["种草带货 / 产品叙事", "结果前置 + 使用证据", "结果前置、对比、时间压缩、重复递进", "先给效果，再给过程"],
        ["知识科普 / 商业拆解", "问题驱动 + 拆解递进", "提问、对比、案例递进、留白、重复强化", "每段只讲一个结论"],
        ["古装权谋 / 宫斗", "利益博弈 + 局中局", "多线、计谋反转、信息差、人物对抗、权力反转", "权谋必须有代价"],
        ["仙侠 / 玄幻", "能力成长 + 等级跃迁", "阶段递进、任务驱动、危机升级、预言、命运选择", "奇观服务人物选择"],
        ["恐怖 / 灵异", "未知威胁 + 封闭空间", "悬念、延迟揭示、限知、冷开场、留白", "惊吓前先建立安全假象"],
        ["乡村 / 现实生活", "人物命运 + 群像成长", "群像、成长、冲突递进、情感共鸣、留白", "不滤镜化苦难"],
        ["穿越 / 重生", "命运改变 + 先知信息差", "重生、时间对照、先知信息差、命运反转", "先知不能变成无代价外挂"],
        ["科幻 / 末日 / 未来", "生存与未知 + 世界观揭秘", "悬念、倒计时、世界观揭秘、多线、多重危机", "规则自洽优先"],
        ["职场 / 商战", "利益竞争 + 局中局", "双线、人性博弈、局中局、权力反转、逆转", "谈判必须有筹码"],
        ["战争 / 军事 / 谍战", "生存与使命 + 情报博弈", "多线、限时、信息差、伪装、牺牲、命运选择", "空间与阵营必须清晰"],
        ["医疗 / 医患 / 救援", "时间压力 + 专业抉择", "倒计时、限时、多重危机、群像、情绪递进", "器械与流程不能出错"],
        ["刑侦 / 警匪", "信息控制 + 追踪调查", "双线、限知、误导、线索递进、反转", "推理必须有证据链"],
        ["神话 / 民俗 / 志怪", "仪式规则 + 因果报应", "预言、仪式、延迟揭示、多视角、留白", "仪式动作不切碎"],
        ["豪门 / 家族 / 继承", "身份与利益博弈 + 继承冲突", "多线、身份错位、秘密揭露、权力反转、人性博弈", "家族对峙要有利益筹码"],
        ["无限流 / 生存游戏", "规则生存 + 任务闯关", "规则叙事、倒计时、多重危机、群像、连续升级、循环", "规则先讲清，再让人物破局"],
      ]
      const narrativeCard = h(Card, { title: "叙事设计模块 · 先定怎么讲，再写剧本" },
        h("p", { className: "fs-muted" }, "故事 → 题材/子题材识别 → 叙事策略 → 叙事手法组合 → 结构/分集 → 剧本。叙事手法决定故事怎么讲；镜头语言和分镜设计是后面的独立层级。"),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("thead", null, h("tr", null, h("th", null, "叙事层"), h("th", null, "包含的手法"))),
          h("tbody", null,
            ["故事结构：顺叙、倒叙、插叙、双线、环形、多时空",
              "信息呈现：悬念、信息差、误导、反转、揭秘、限知/全知、多视角、留白、延迟揭示",
              "情绪推进：压抑、爆发、先抑后扬、先扬后抑、递进、反差、共情、虐心、爽感、治愈",
              "人物关系：对抗、利益、价值观、身份错位/反差、三角、关系反转、权力反转、误会、道德困境、博弈",
              "节奏时间：快速切入、冷开场、时间压缩、倒计时、限时任务、连续升级、多重危机、卡点",
              "特殊创意：重生、穿越、系统、无限流、契约、复仇、寻亲、伪装、预言、命运选择、循环",
            ].map((line) => {
              const [name, body] = line.split("：")
              return h("tr", { key: name }, h("td", null, h("strong", null, name)), h("td", null, body))
            })))),
        h("p", { className: "fs-muted" }, "已有题材全部保留；下面是每个题材的优先叙事策略、手法和硬约束。"),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("thead", null, h("tr", null, h("th", null, "题材"), h("th", null, "叙事策略"), h("th", null, "优先手法"), h("th", null, "硬约束"))),
          h("tbody", null, narrativeGenres.map(([name, strategy, techniques, constraint]) => h("tr", { key: name },
            h("td", null, h("strong", null, name)),
            h("td", null, strategy),
            h("td", null, techniques),
            h("td", null, constraint)))))),
        h("p", { className: "fs-muted" }, "输出：narrative_structure、narrative_techniques、information_strategy、emotional_strategy、conflict_strategy、pacing_strategy、twist_strategy、suspense_strategy、episode_hooks、audience_expectation、constraints、avoid、emotional_curve、relationship_patterns、episode_rule。"),
        h("p", { className: "fs-muted" }, "题材矩阵只给优先策略，不强制套模板；同一题材的子类型可以切换叙事方式。"))

      return h("div", { className: "fs-wrap" },
        constraintCard,
        h(Card, { title: t("overview.title"), subtitle: t("overview.hint") },
          h("div", { className: "fs-system-hero" }, stageCaps.map((stage) => h("span", { key: stage.no, className: "fs-system-chip" }, `${stage.no} ${stage.title}`))),
          h("div", { className: "fs-stats" },
            h("span", { className: "fs-muted" }, "14 个专业岗位"),
            h("span", { className: "fs-muted" }, "5 个部门"),
            h("span", { className: "fs-muted" }, "9 个生产环节"),
            h("span", { className: "fs-muted" }, "11 模块剧本"),
            h("span", { className: "fs-muted" }, "15 字段分镜"))),
        h(Card, { title: "岗位灵魂 · 14 个专业角色" },
          h("div", { className: "fs-soul-grid" }, roles.map(soulCard))),
        h(Card, { title: "辅助能力 · 单镜重绘 / 逆向 / 归纳" },
          h("div", { className: "fs-role-grid" }, auxiliaries.map(auxCard))),
        h(Card, { title: "环节能力 · 从项目到提示词" },
          h("div", { className: "fs-cap-grid" }, stageCaps.map((stage) => h("article", { key: stage.no, className: "fs-stage-cap" },
            h("div", { className: "fs-crew-head" }, h("strong", null, `${stage.no} ${stage.title}`), h(Badge, { tone: "neutral" }, "环节逻辑")),
            soulSection("运行逻辑", stage.logic),
            soulSection("具体要求", stage.requirements),
            soulSection("系统能力", stage.caps),
            soulSection("交付", stage.delivers),
            h("p", { className: "fs-muted" }, `门禁：${stage.gate}`))))),
        rulesCard,
        shotLanguageCard,
        genreVisualCard,
        ruleCoverageCard,
        sceneLightCard,
        emotionTemplateCard,
        auxiliaryCard,
        screenplayQualityCard,
        narrativeCard,
        principleCard,
        h(Card, { title: "数据契约" },
          h("div", { className: "fs-contract-grid" },
            h("div", { className: "fs-role-card" },
              h("strong", null, t("overview.contractScreenplay")),
              h("ul", { className: "fs-list" }, contractModules.map(([name, flag, desc]) => h("li", { key: name }, `${name} · ${flag}：${desc}`)))),
            h("div", { className: "fs-role-card" },
              h("strong", null, t("overview.contractStoryboard")),
              h("ul", { className: "fs-list" }, contractFields.map(([name, desc]) => h("li", { key: name }, `${name}：${desc}`)))),
            h("div", { className: "fs-role-card" },
              h("strong", null, t("overview.contractData")),
              h("ul", { className: "fs-list" },
                h("li", null, "PROJECT_ID / EPISODE_ID / BLOCK_ID：项目 / 集 / 场次"),
                h("li", null, "CHAR_ID / VOICE_ID / REL_ID：人物 / 声纹 / 关系"),
                h("li", null, "SCENE_ID / COSTUME_ID / PROP_ID：场景 / 服装 / 道具"),
                h("li", null, "SHOT_ID / IMAGE_ID / VIDEO_ID：镜头 / 图像 / 视频"),
                h("li", null, "REVIEW_ID / REWORK_ID：审核单 / 返工单"),
                h("li", null, "LOCKED / EDITABLE / TEMPORARY：锁定 / 可调整 / 临时"),
                h("li", null, "台词时长 = 有效字数 ÷ 语速 + 停顿 + 动作缓冲"))))))
    }

    /**
     * Feed-learning library: distill one working prompt into reusable genes.
     * Kept out of the asset stage so asset work stays about this project.
     */
    function LearningSection({ studio }) {
      const { t, modelCatalog, modelSettings, updateModelSettings, notify } = studio
      const [bootstrap, setBootstrap] = useState(null)
      const [learnSample, setLearnSample] = useState("")
      const [learning, setLearning] = useState(false)
      const [learnEdit, setLearnEdit] = useState(null)
      const [error, setError] = useState("")

      useEffect(() => {
        let cancelled = false
        apiStoryboardBootstrap().then((payload) => {
          if (!cancelled) setBootstrap(payload || null)
        }).catch((failure) => { if (!cancelled) setError(failure.message) })
        return () => { cancelled = true }
      }, [])

      const rules = bootstrap?.rules || {}
      const learned = Array.isArray(bootstrap?.data?.learned) ? bootstrap.data.learned : []
      const options = allModelOptions(modelCatalog)
      const selection = modelSettings.learn || modelSettings.optimize || (options[0] ? options[0].selection : null)
      const genre = preferredRuleId(rules.genres, DEFAULT_GENRE_KEY)
      const style = preferredRuleId(rules.styles, DEFAULT_STYLE_KEY)
      const vendor = (rules.vendors || [])[0]?.id || ""
      const modality = (rules.modalities || [])[0]?.id || "t2v"
      const genreLabel = (rules.genres || []).find((item) => item.id === genre)?.zh || "—"
      const styleLabel = (rules.styles || []).find((item) => item.id === style)?.zh || "—"
      const vendorLabel = (rules.vendors || []).find((item) => item.id === vendor)?.zh || vendor || "—"
      const modalityLabel = (rules.modalities || []).find((item) => item.id === modality)?.zh || modality

      const applyLearned = (learnedList) => setBootstrap((current) => ({
        ...(current || {}),
        data: { ...((current && current.data) || {}), learned: learnedList },
      }))

      const learn = async () => {
        const sample = learnSample.trim()
        if (sample.length < 20) {
          notify("error", t("workbench.sampleTooShort"))
          return
        }
        setLearning(true)
        try {
          const result = await postStoryboard("/learn", {
            taxonomy: { genres: genre ? [genre] : [], style, vendor, modality },
            sample,
            selection,
          })
          applyLearned(result.learned)
          setLearnSample("")
          notify("ok", t("workbench.learned"))
        } catch (failure) {
          notify("error", failure.message)
        } finally {
          setLearning(false)
        }
      }

      const updateLearned = async (key, sampleId, patch, remove) => {
        try {
          const result = await postStoryboard("/learned", { key, sampleId, patch, remove })
          applyLearned(result.learned)
        } catch (failure) {
          notify("error", failure.message)
        }
      }

      const saveLearnedEdit = async () => {
        if (!learnEdit) return
        try {
          const genes = learnEdit.genes.split("\n").map((line) => line.trim()).filter(Boolean)
          const result = await postStoryboard("/learned", {
            key: learnEdit.key,
            sampleId: learnEdit.sampleId,
            patch: { genes, skeleton: learnEdit.skeleton },
          })
          applyLearned(result.learned)
          setLearnEdit(null)
          notify("ok", t("workbench.sampleUpdated"))
        } catch (failure) {
          notify("error", failure.message)
        }
      }

      return h("div", { className: "fs-wrap" },
        h(Card, { title: t("learning.title"), subtitle: t("learning.hint") },
          error ? h("p", { className: "fs-error" }, error) : null,
          h("p", { className: "fs-muted" }, t("learning.taxonomy", {
            genre: genreLabel,
            style: styleLabel,
            vendor: vendorLabel,
            modality: modalityLabel,
          })),
          h(Field, { label: t("learning.model") },
            h("select", {
              className: "fs-select",
              value: selection ? selectionKey(selection) : "",
              onChange: (event) => {
                const option = options.find((item) => item.key === event.target.value)
                updateModelSettings({ learn: option ? option.selection : null })
              },
            }, options.length === 0
              ? h("option", { value: "" }, t("ai.noModels"))
              : options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
          h(Field, { label: t("workbench.learnSample") },
            h("textarea", {
              className: "fs-textarea",
              rows: 5,
              value: learnSample,
              placeholder: t("workbench.learnPlaceholder"),
              onChange: (event) => setLearnSample(event.target.value),
            })),
          h("div", { className: "fs-row" },
            h(Btn, { variant: "primary", disabled: learning || !selection, onClick: learn },
              learning ? t("workbench.extracting") : t("workbench.extract"))),
          learned.length === 0
            ? h(Empty, null, t("workbench.noLearned"))
            : h("div", { className: "fs-col" }, learned.map((category) => h("div", { key: category.key, className: "fs-item" },
              h("strong", null, `${category.label || category.key} · ${(category.samples || []).length}`),
              (category.golden || []).length
                ? h("p", { className: "fs-muted" }, `${t("workbench.golden")}: ${category.golden.join("；")}`)
                : null,
              (category.samples || []).map((sample) => h("div", { key: sample.id, className: "fs-item" },
                h("div", { className: "fs-row fs-row-between" },
                  h("label", { className: "fs-check" },
                    h("input", {
                      type: "checkbox",
                      checked: sample.enabled !== false,
                      onChange: () => updateLearned(category.key, sample.id, { enabled: sample.enabled === false }, false),
                    }),
                    h("span", null, (sample.genes || []).join("；"))),
                  h("div", { className: "fs-row" },
                    h(Btn, {
                      className: "sm",
                      onClick: () => setLearnEdit({
                        key: category.key,
                        sampleId: sample.id,
                        genes: (sample.genes || []).join("\n"),
                        skeleton: sample.skeleton || "",
                      }),
                    }, t("workbench.edit")),
                    h(Btn, { className: "sm danger", onClick: () => updateLearned(category.key, sample.id, undefined, true) }, t("workbench.remove"))))),
                learnEdit && learnEdit.key === category.key && learnEdit.sampleId === sample.id
                  ? h("div", { className: "fs-col" },
                    h(Field, { label: t("workbench.genes") },
                      h("textarea", {
                        className: "fs-textarea",
                        rows: 6,
                        value: learnEdit.genes,
                        onChange: (event) => setLearnEdit({ ...learnEdit, genes: event.target.value }),
                      })),
                    h(Field, { label: t("workbench.skeleton") },
                      h("textarea", {
                        className: "fs-textarea",
                        rows: 3,
                        value: learnEdit.skeleton,
                        onChange: (event) => setLearnEdit({ ...learnEdit, skeleton: event.target.value }),
                      })),
                    h("div", { className: "fs-row" },
                      h(Btn, { variant: "primary", onClick: saveLearnedEdit }, t("workbench.save")),
                      h(Btn, { onClick: () => setLearnEdit(null) }, t("workbench.cancel"))))
                  : null))))))
    }

    function PipelineSystemSection({ studio }) {
      const { t, project, storyboardProjects, goTab } = studio
      const state = project ? pipelineState(project, storyboardProjects) : null
      const stages = [
        {
          no: "00", title: "项目、改编与故事开发", roles: ["故事策划师", "故事责编"], tab: "projects", state: "project",
          goal: "把灵感先改编或重写，再开发成锁定的故事圣经，最后才交给编剧。",
          needs: ["项目名", "故事灵感", "题材 / 集数 / 时长"],
          abilities: ["直接使用", "AI 改编", "AI 重写", "故事圣经", "Gate 0 独立审查", "节拍与分集大纲"],
          delivers: ["project.brief", "Story Bible vFinal", "Beat Sheet", "Episode Outline"],
          constraints: ["策划师与责编不共享思考过程", "本阶段禁止场次、景别和剧本体对白", "锁定后编剧不得改 A 级资产、材质和结局"],
        },
        {
          no: "01", title: "剧本生成", roles: ["01 首席编剧"], tab: "projects", state: "script",
          goal: "把故事概要扩写成结构完整、可审核、可拍摄的短剧剧本。",
          needs: ["锁定故事圣经（改编/重写后）", "题材 / 集数 / 单集时长", "编剧模型"],
          abilities: ["黄金前 3 秒钩子", "30 秒反转 / 1 分钟高潮", "11 模块结构", "Show, don't tell", "独白 / 画外音标注", "按 voice_profile 写权力关系"],
          delivers: ["项目信息", "故事梗概", "人物设定", "故事大纲", "场次正文（场景 / 时间 / 内外景 / 场景描述 / 动作 / 对白）"],
          constraints: ["11 模块保留，动作不卡总字数", "对白一句 5–15 字，一轮不超过 30 字", "台词不讲画面，不用书面语和年代禁词", "不新增 A 级资产，不改材质和结局"],
        },
        {
          no: "02", title: "剧本检测与医生", roles: ["02 剧本医生"], tab: "ai", state: "review",
          goal: "先诊断再改稿：查逻辑、节奏、AI 可拍性和 11 模块完整性。",
          needs: ["剧本正文", "故事基线", "评分模型 / 医生模型"],
          abilities: ["五维评分", "结构检查（11 模块）", "AI 可拍性审计", "A/B/C 问题分级", "材质 / 双手 / 环境物理", "对白三问和年代穿帮", "revised_content 修改片段", "医生重写 + 原剧本保留检查"],
          delivers: ["总分 / 五维", "structure_check", "problems / suggestions", "医生稿", "保留检查结果"],
          constraints: ["只诊断不改核心故事", "丢场次或 >10% 关键台词触发自动补齐", "审核通过后才能拆解"],
        },
        {
          no: "03", title: "人物关系", roles: ["03 人物关系设计师"], tab: "ai", state: "optional",
          goal: "建立全剧人物心理、关系、声纹和信息差数据库，锁定后才进入视觉与分镜。",
          needs: ["锁定剧本", "审核结果"],
          abilities: ["心理档案", "关系图谱", "信息差矩阵", "VOICE_ID 声纹基准", "继承锁定 voice_profile"],
          delivers: ["CHAR_ID", "REL_ID", "VOICE_ID", "每集已知/未知事实"],
          constraints: ["不改圣经锁定的说话方式", "不写五官骨相（07）", "不写分场服装（09）", "不改剧本已确认身份"],
        },
        {
          no: "04", title: "导演拆解 / 分镜", roles: ["04 总导演"], tab: "extract", state: "breakdown",
          goal: "把锁定剧本拆成 3-5 秒、15 字段、可执行的 AI 分镜表。",
          needs: ["已审核剧本", "人物档案（建议）", "拆解模型"],
          abilities: ["3-5 秒单镜", "单核心动作 / 情绪", "场面调度", "剪辑衔接", "声音情绪", "15 字段分镜"],
          delivers: ["SHOT_ID", "景别 / 角度 / 运镜 / 构图", "画面描述 / 动作 / 表情 / 台词 / 音效 / 光影 / 转场 / AI 方式", "台词时长核算"],
          constraints: ["不写焦段/机位高度/布光（05）", "不删场次或关键台词", "台词放不下就拆镜/延长，不删台词"],
        },
        {
          no: "05", title: "摄影 / 表演 / 服化道", roles: ["05 摄影指导", "06 表演指导", "09 道具与服装"], tab: "wb-assets", state: "optional",
          goal: "在生成提示词前，把轴线、布光、表演微时间轴和服化道状态补进上游上下文。",
          needs: ["04 分镜", "人物档案", "角色 DNA（建议）"],
          abilities: ["180° 轴线锁", "焦段/机位/构图/布光", "单一 AI 运镜", "微表情 / 起止姿态 / 台词读秒", "COSTUME_ID / PROP_ID / 状态时间线"],
          delivers: ["摄影参数表", "表演微时间轴", "服化道状态", "crewBrief（注入 10/11）"],
          constraints: ["05 不改 04 的景别/时长/叙事", "06 单镜 1 情绪 + 1 动作", "09 不改 07 的面部/体型 DNA"],
        },
        {
          no: "06", title: "美术资产", roles: ["07 角色造型", "08 场景美术", "09 道具与服装", "10 图像提示词"], tab: "wb-assets", state: "optional",
          goal: "生成可复用、可锁定、无文字污染的白底角色/道具/场景资产与图像提示词。",
          needs: ["人物/场景/道具实体", "03 人物档案", "05 场景/摄影意图"],
          abilities: ["角色 DNA / 四视图", "场景空间拓扑 / 空镜", "白底道具 / 尺寸", "资产图 / I2V 首帧", "参考图槽位 / 负面词"],
          delivers: ["角色/场景/道具资产", "image prompt", "参考图槽位", "锁定资产"],
          constraints: ["资产图必须是白底无背景（角色/道具）", "场景空镜无人物", "画面无文字/水印/分屏", "不捏造上游未定义资产"],
        },
        {
          no: "07", title: "视频提示词", roles: ["10 图像提示词", "11 视频提示词"], tab: "wb-shots", state: "video",
          goal: "把 15 字段分镜、资产和上游岗位交付翻译成目标厂商的视频提示词。",
          needs: ["固定镜头清单", "资产 / 参考图", "05/06/09 crewBrief", "目标厂商/模态"],
          abilities: ["I2V / R2V / 首尾帧", "T2V 信息完备", "3-5 秒微时间轴", "原生音频 / 无 BGM / 无字幕", "多厂商槽位"],
          delivers: ["每镜多厂商 prompts", "negative_prompt", "台词/独白保留", "台词时长/字段检查"],
          constraints: ["单镜单一主导运镜", "I2V 不重复静态外貌", "R2V 绑定 @资产", "不删台词/独白", "不出现字幕/文字/水印"],
        },
        {
          no: "08", title: "回填 / 连续性 / 交付", roles: ["12 连续性监制"], tab: "wb-continuity", state: "backfill",
          goal: "把提示词写回项目镜头，完成跨镜连续性审核并生成外部视频模型请求包。",
          needs: ["生成提示词", "项目拆解镜头", "资产/服装/道具状态"],
          abilities: ["批量回填", "跨镜轴线/服装/道具检查", "伪字幕/口型/穿模检查", "A/B/C 返工单", "裁剪建议"],
          delivers: ["项目镜头提示词", "parameters.storyboard", "REVIEW / REWORK_ID", "外部生成请求包"],
          constraints: ["回填数量必须与拆解镜头一致", "12 每条返工锁定责任岗位", "A 级问题清零才放行"],
        },
      ]
      const statusOf = (stage) => {
        if (!project || !state) return "todo"
        if (stage.state === "project") return "done"
        if (stage.state === "script") return state.screenplayDone ? "done" : "current"
        if (stage.state === "review") return state.approved ? "done" : state.screenplayDone ? "current" : "todo"
        if (stage.state === "breakdown") return state.extracted ? "done" : state.approved ? "current" : "todo"
        if (stage.state === "video") return state.hasPrompts ? "done" : state.extracted ? "current" : "todo"
        if (stage.state === "backfill") return state.hasPrompts ? "optional" : "todo"
        return "optional"
      }
      const statusLabel = (status) => status === "done"
        ? t("pipeline.done")
        : status === "current" ? t("pipeline.current") : status === "optional" ? t("overview.optional") : t("pipeline.todo")
      const statusTone = (status) => status === "done" ? "ok" : status === "current" ? "warn" : "neutral"
      const stageCard = (stage) => {
        const status = statusOf(stage)
        return h("article", { key: stage.no, className: "fs-system-stage", "data-state": status },
          h("div", { className: "fs-system-stage-head" },
            h("div", { className: "fs-system-stage-title" },
              h("span", { className: "fs-system-no" }, stage.no),
              h("strong", null, stage.title),
              h("span", { className: "fs-muted" }, stage.roles.join(" · "))),
            h(Badge, { tone: statusTone(status) }, statusLabel(status))),
          h("p", { className: "fs-item-text" }, stage.goal),
          h("div", { className: "fs-system-cols" },
            h("div", null,
              h("span", { className: "fs-section-label" }, t("overview.needs")),
              h("ul", { className: "fs-list" }, stage.needs.map((item) => h("li", { key: item }, item)))),
            h("div", null,
              h("span", { className: "fs-section-label" }, t("overview.abilities")),
              h("ul", { className: "fs-list" }, stage.abilities.map((item) => h("li", { key: item }, item)))),
            h("div", null,
              h("span", { className: "fs-section-label" }, t("overview.delivers")),
              h("ul", { className: "fs-list" }, stage.delivers.map((item) => h("li", { key: item }, item))))),
          h("p", { className: "fs-muted" }, `${t("overview.constraints")}：${stage.constraints.join("；")}`),
          h("div", { className: "fs-row" },
            h(Btn, { onClick: () => goTab(stage.tab) }, t("overview.enter"))))
      }

      const roles = [
        { id: "SD", name: "故事策划师", dept: "故事开发部", duty: "把灵感开发成故事圣经、节拍表和分集大纲", needs: ["一句话灵感或改编稿", "每集时长", "集数"], abilities: ["五幕故事", "动作/对白/独白分时钟", "资产预算锁", "年代与环境锁", "人物语言画像", "节拍拆解"], delivers: ["Story Bible", "era_env_lock", "voice_profile", "Beat Sheet", "Episode Outline"], constraints: ["秒数 = 动作/12 +「对白」/4.2 +『独白』/3.6", "对白占 25%–55%，独白不超过 20%", "禁止场次、景别和运镜", "不得自行放行"], model: "强叙事 + 结构化" },
        { id: "GR", name: "故事责编", dept: "故事开发部", duty: "独立执行 Gate 0 九条红线审查", needs: ["通过前置校验的故事圣经"], abilities: ["戏剧四条", "预算 / 物理 / 材质 / 安全", "年代穿帮 AI_ERA_ANACHRONISM"], delivers: ["Gate0ReviewReport"], constraints: ["不参与创作", "不共享策划师思考过程", "任一条失败即打回", "最多 2 轮，仍失败则废弃立项"], model: "强推理 + 结构化" },
        { id: "01", name: "首席编剧", dept: "剧本创作部", duty: "只读锁定圣经并翻译成场次剧本", needs: ["Story Bible vFinal", "Beat Sheet", "voice_profile"], abilities: ["幕转场", "11模块结构", "可视觉化", "视听剥离"], delivers: ["剧本正文", "项目信息/梗概/人物/大纲"], constraints: ["11 模块和 600-800 字保留", "对白 5–15 字", "不得新增 A 级资产或改材质、结局、年代锁", "不写镜头参数"], model: "强推理 + 长文本" },
        { id: "02", name: "剧本医生 / 文学编辑", dept: "剧本创作部", duty: "独立挑错并给可替换修改片段", needs: ["剧本", "故事基线"], abilities: ["五维评分", "结构检查", "AI 可拍性", "A/B/C 分级"], delivers: ["评分/结构检查", "问题+建议", "医生稿"], constraints: ["只诊断不改核心", "防线一独立质检：材质、双手负载、室内外物理和文学套话，不由编剧自查", "1 处明确物理冲突即打回 01，未通过不得提取资产"], model: "强推理 + 结构化" },
        { id: "03", name: "人物关系设计师", dept: "剧本创作部", duty: "建立人物心理、关系、声纹、信息差与明确人设基线", needs: ["锁定剧本", "审核结果", "锁定 voice_profile"], abilities: ["心理档案", "关系图谱", "信息差", "VOICE_ID", "继承语言画像", "为人物明确可核验的衣着/道具先验或标未设定"], delivers: ["CHAR_ID", "REL_ID", "VOICE_ID", "character baseline / known wardrobe and prop references"], constraints: ["不改锁定的词汇、句式、权力态度和禁用词", "不写五官/分场具体款式", "不改人物身份", "不得将未给出的服饰和物品说成已建立设定"], model: "强推理 + 数据库" },
        { id: "04", name: "总导演 / 分镜导演", dept: "影视导演部", duty: "把剧本拆成 3-5 秒可执行分镜", needs: ["锁定剧本", "人物档案", "09 的 A/B/C 资产"], abilities: ["3-5s 单镜", "场次环境锁", "起止状态", "15字段"], delivers: ["SHOT_ID", "global_env_lock", "start_state/end_state"], constraints: ["不写焦段/布光", "不删场次/台词", "不得自己签发连贯性通过"], model: "影视专业 + 结构化" },
        { id: "05", name: "摄影指导（DP）", dept: "影视导演部", duty: "把导演意图落成摄影参数和单一运镜", needs: ["04 分镜"], abilities: ["焦段/机位/构图", "布光/色温", "180°轴线", "AI 运镜"], delivers: ["摄影参数表", "轴线锁"], constraints: ["不改景别/时长/叙事", "同场主光方向一致", "保留场次时间/天气/环境与服装湿污状态连续"], model: "影视专业 + 结构化" },
        { id: "06", name: "表演指导", dept: "影视导演部", duty: "把情绪拆成物理微表情和读秒", needs: ["04 分镜", "03 人物"], abilities: ["起止姿态", "微表情", "台词读秒", "微时间轴"], delivers: ["表演表", "台词时长校验"], constraints: ["单镜 1 情绪 + 1 动作", "台词不超时"], model: "影视专业 + 结构化" },
        { id: "07", name: "角色造型设计师", dept: "影视美术部", duty: "锁定角色生物 DNA 与白底四视图，并明确分离族裔和基础服饰体系", needs: ["03 人物档案中的 ethnicity / cultural_style"], abilities: ["LOCKED 生物族裔视觉锚点", "肤色/骨相/眼型/发质锚点", "cultural_style 基础装束", "四视图", "表情基准"], delivers: ["visual_dna_locked.ethnicity / ethnicity_visual_anchors", "base_reference_sheet_spec.cultural_style / base_attire", "一致性锚点"], constraints: ["族裔只决定外貌，不自动决定服饰", "基础装束服从 cultural_style 与时代", "分场换装交由 09", "白底无背景", "查看剧本/资产逻辑预检候选，锁定有依据的状态锚点"], model: "影视美术 + 结构化" },
        { id: "08", name: "场景美术设计师", dept: "影视美术部", duty: "锁定空间拓扑与无人物空镜", needs: ["剧本", "04 分镜"], abilities: ["空间拓扑", "空镜", "光照变体"], delivers: ["SCENE_ID", "场景资产"], constraints: ["无人物", "无文字/商标"], model: "影视美术 + 结构化" },
        { id: "09", name: "道具与服装设计师", dept: "影视美术部", duty: "管理换装、道具尺寸与状态时间线", needs: ["03/04/07", "各场环境/天气/时间上下文"], abilities: ["分场换装", "白底道具", "物理尺寸", "状态追踪", "同角色衣物引用/状态变更审计"], delivers: ["COSTUME_ID", "PROP_ID", "状态时间线", "scene/block look 清单"], constraints: ["不改 07 DNA", "防线二只提取不自审：A 固定 ID，B 必须 BG_ 编号和 15 字锚点，C 只登记临时道具", "覆盖率由 12 反向扫描"], model: "影视美术 + 结构化" },
        { id: "10", name: "AI 图像提示词工程师", dept: "AI 视频制作部", duty: "把上游资产翻成图像/首帧提示词", needs: ["04/05/07/08/09"], abilities: ["资产图", "I2V 首帧", "参考槽位", "负面词"], delivers: ["image prompt", "参考图槽位"], constraints: ["不捏造资产", "画面无文字/水印", "提示词不得偏离锁定服装/道具状态和场景天气锚点"], model: "多厂商 + 严格 JSON" },
        { id: "11", name: "AI 视频提示词工程师", dept: "AI 视频制作部", duty: "把分镜/资产翻成视频模型提示词", needs: ["04/05/06/07/09"], abilities: ["I2V/R2V/首尾帧", "3-5s 微时间轴", "原生音频", "多厂商槽位"], delivers: ["每镜 prompts", "negative", "音频配置"], constraints: ["单镜单运镜", "同场 prompt 原样带 global_env_lock", "连续动作、相似构图变化和复杂道具交互必须 I2V_延续帧，禁止纯文生"], model: "多厂商 + 严格 JSON" },
        { id: "12", name: "连续性监制 / 质量审核", dept: "AI 视频制作部", duty: "跨镜连续性审核与定向返工", needs: ["资产", "生成结果"], abilities: ["轴线/服装/道具", "伪影/伪字幕", "A/B/C 分级", "REWORK_ID"], delivers: ["REVIEW", "REWORK_ID", "裁剪建议", "证据和人工确认状态"], constraints: ["不提取资产、不写分镜", "漏提 BG_ 打回 09", "状态或环境锁断裂打回 04/11"], model: "多模态视觉理解" },
      ]
      const roleCard = (role) => h("article", { key: role.id, className: "fs-role-card" },
        h("div", { className: "fs-crew-head" },
          h("strong", null, `${role.id} ${role.name}`),
          h(Badge, { tone: "neutral" }, role.dept)),
        h("p", { className: "fs-muted" }, `${t("overview.roleDuty")}：${role.duty}`),
        h("div", { className: "fs-role-cols" },
          h("div", null,
            h("span", { className: "fs-section-label" }, t("overview.needs")),
            h("ul", { className: "fs-list" }, role.needs.map((item) => h("li", { key: item }, item)))),
          h("div", null,
            h("span", { className: "fs-section-label" }, t("overview.abilities")),
            h("ul", { className: "fs-list" }, role.abilities.map((item) => h("li", { key: item }, item))))),
        h("p", { className: "fs-item-text" }, `${t("overview.delivers")}：${role.delivers.join("、")}`),
        h("p", { className: "fs-muted" }, `${t("overview.constraints")}：${role.constraints.join("；")}`),
        h("span", { className: "fs-mono" }, `${t("overview.model")}：${role.model}`))

      const screenplayModules = [
        ["项目信息", "必须"], ["故事梗概", "必须"], ["人物设定", "必须"], ["故事大纲", "必须"],
        ["场次信息", "必须"], ["场景描述", "必须"], ["人物动作", "必须"], ["人物对白", "必须"],
        ["情绪标注", "建议"], ["音效提示", "建议"], ["结尾钩子", "建议（短剧仍要求）"],
      ]
      const shotFields = ["场景ID", "镜头ID", "镜头时长", "景别", "拍摄角度", "运镜方式", "构图", "画面描述", "人物动作", "人物表情", "台词", "音效", "光影", "转场", "AI生成方式"]
      const contracts = h("div", { className: "fs-contract-grid" },
        h("div", { className: "fs-role-card" },
          h("strong", null, t("overview.contractScreenplay")),
          h("ul", { className: "fs-list" }, screenplayModules.map(([name, flag]) => h("li", { key: name }, `${name} · ${flag}`)))),
        h("div", { className: "fs-role-card" },
          h("strong", null, t("overview.contractStoryboard")),
          h("ul", { className: "fs-list" }, shotFields.map((name) => h("li", { key: name }, name)))),
        h("div", { className: "fs-role-card" },
          h("strong", null, t("overview.contractData")),
          h("ul", { className: "fs-list" },
            h("li", null, "PROJECT_ID / EPISODE_ID / BLOCK_ID"),
            h("li", null, "CHAR_ID / VOICE_ID / REL_ID"),
            h("li", null, "SCENE_ID / COSTUME_ID / PROP_ID"),
            h("li", null, "SHOT_ID / IMAGE_ID / VIDEO_ID"),
            h("li", null, "REVIEW_ID / REWORK_ID"),
            h("li", null, "LOCKED / EDITABLE / TEMPORARY"),
            h("li", null, "台词时长 = 有效字数 ÷ 语速 + 停顿 + 动作缓冲"))))

      return h("div", { className: "fs-wrap" },
        constraintCard,
        h(Card, { title: t("overview.title"), subtitle: t("overview.hint"), actions: project ? h(Badge, { tone: "neutral" }, project.name || project.project_id) : null },
          h("div", { className: "fs-system-hero" }, stages.map((stage) => h("button", {
            key: stage.no,
            type: "button",
            className: "fs-system-chip",
            "data-state": statusOf(stage),
            onClick: () => goTab(stage.tab),
          }, `${stage.no} ${stage.title}`))),
          !project ? h("p", { className: "fs-muted" }, t("overview.noProject")) : null),
        h(Card, { title: t("overview.stages") }, h("div", { className: "fs-system-stages" }, stages.map(stageCard))),
        h(Card, { title: t("overview.roles") }, h("div", { className: "fs-role-grid" }, roles.map(roleCard))),
        h(Card, { title: t("overview.contracts") }, contracts))
    }

    function StudioPage(props) {
      const t = props && props.t ? props.t : (key) => key
      const [gateway, setGateway] = useState(null)
      const [projects, setProjects] = useState([])
      const [project, setProject] = useState(null)
      const [selectedId, setSelectedId] = useState(null)
      const [modelCatalog, setModelCatalog] = useState(null)
      const [modelSettings, setModelSettings] = useState(() => loadModelSettings())
      const [catalogLoading, setCatalogLoading] = useState(true)
      const [storyboardProjects, setStoryboardProjects] = useState([])
      const [tab, setTab] = useState("projects")
      const [planning,setPlanning]=useState(newPlanningDraft)
      const [planningOpen,setPlanningOpen]=useState(false)
      const crewAnchor=useRef(null)
      const [crewTarget,setCrewTarget]=useState('')
      useEffect(()=>{
        if(!crewTarget || tab!=='projects') return
        if(crewTarget===project?.project_id) {
          crewAnchor.current?.scrollIntoView?.({block:'start'})
          crewAnchor.current?.focus?.({preventScroll:true})
        }
        setCrewTarget('')
      },[crewTarget,tab,project?.project_id])
      const [desk, setDesk] = useState(() => {
        const defaults = loadWorkbenchMeta()
        return { stage: "story", input: "", busy: false, result: null, error: "", writer: "", limit: "", polish: true,
          vendor: defaults.vendors?.[0] || "seedance25@vercel-gateway", mode: defaults.modalities?.[0], aspect_ratio: defaults.aspect_ratio || "16:9", compare: [],
          audio_mode: defaults.audio_mode || "native_sync", image_model: "通用", audio_model: "通用", music_model: "通用" }
      })
      const [constraintAudit, setConstraintAudit] = useState(null)
      const [constraintAudits, setConstraintAudits] = useState([])
      const [constraintHistoryLoading, setConstraintHistoryLoading] = useState(false)
      const [constraintBusy, setConstraintBusy] = useState(false)
      const [constraintError, setConstraintError] = useState("")
      const [constraintDecisionNote, setConstraintDecisionNote] = useState("")
      const [busy, setBusy] = useState("")
      const [updating, setUpdating] = useState(false)
      const [manualUpdate, setManualUpdate] = useState(null)
      const [confirmModal, setConfirmModal] = useState(null)
      const [notice, setNotice] = useState(null)
      const [loading, setLoading] = useState(true)
      const [updated, setUpdated] = useState(null)
      const selectedRef = useRef(null)
      const tabsRef = useRef(null)
      const bootedRef = useRef(false)
      const notify = useCallback((kind, text, extra = null) => setNotice(extra ? { kind, text, ...extra } : { kind, text }), [])
      const dismissNotice = useCallback(() => setNotice(null), [])
      const refreshRef = useRef(null)
      const updateModelSettings = useCallback((patch) => {
        setModelSettings((current) => {
          const next = { ...current, ...patch }
          saveModelSettings(next)
          return next
        })
      }, [])
      const refreshStoryboardProjects = useCallback(async () => {
        try {
          const payload = await apiStoryboardBootstrap()
          setStoryboardProjects(payload && payload.data && Array.isArray(payload.data.projects) ? payload.data.projects : [])
        } catch {
          /* the Storyboard lab is optional while the bridge starts */
        }
      }, [])

      useEffect(() => {
        void refreshStoryboardProjects()
      }, [refreshStoryboardProjects, tab])

      useEffect(() => {
        let cancelled = false
        apiAiModels()
          .then((catalog) => {
            if (cancelled || !catalog) return
            setModelCatalog(catalog)
            const options = allModelOptions(catalog)
            const seed = catalog.default || (options[0] ? options[0].selection : null)
            if (!seed) return
            setModelSettings((current) => {
              if (current.score.length > 0 && current.optimize && current.writer && current.assets && current.shots && current.redraw && current.learn && current.decompose && current.constraint) return current
              const next = {
                ...current,
                score: current.score.length > 0 ? current.score : [seed],
                optimize: current.optimize || seed,
                writer: current.writer || seed,
                crew: current.crew || {},
                assets: current.assets || seed,
                shots: current.shots || seed,
                redraw: current.redraw || seed,
                learn: current.learn || seed,
                decompose: current.decompose || seed,
                constraint: current.constraint || seed,
              }
              saveModelSettings(next)
              return next
            })
          })
          .catch(() => {})
          .finally(() => {
            if (!cancelled) setCatalogLoading(false)
          })
        return () => { cancelled = true }
      }, [])


      const chooseProject = useCallback((id) => {
        selectedRef.current = id || null
        setSelectedId(id || null)
        try {
          if (id) localStorage.setItem(STORAGE_KEY, id)
          else localStorage.removeItem(STORAGE_KEY)
        } catch { /* private mode */ }
        // Selecting a project must not wait for the next polling tick.
        if (id && refreshRef.current) void refreshRef.current({ silent: true })
      }, [])

      const runProductionAudit = useCallback(async ({ stage, text, context = {}, projectId = "", model = null, sourceId = "" }) => {
        setConstraintBusy(true)
        setConstraintError("")
        try {
          const result = await auditProductionArtifact({ stage, text, context, project_id: projectId, model, source_id: sourceId })
          const rows = await loadProductionAudits(projectId).catch(() => [])
          const persisted = rows.find((item) => item.fingerprint === result.fingerprint) || result
          setConstraintAudit(persisted)
          const visibleRows = rows.length ? rows : [persisted]
          setConstraintAudits(visibleRows)
          return persisted
        } catch (failure) {
          setConstraintError(failure.message || String(failure))
          return null
        } finally {
          setConstraintBusy(false)
        }
      }, [])

      useEffect(() => {
        if (!project?.project_id) {
          setConstraintAudits([])
          setConstraintAudit(null)
          setConstraintError("")
          return undefined
        }
        let cancelled = false
        setConstraintHistoryLoading(true)
        loadProductionAudits(project.project_id).then((rows) => {
          if (!cancelled) {
            setConstraintAudits(rows)
            setConstraintAudit(rows[0] || null)
          }
        }).catch((failure) => {
          if (!cancelled) setConstraintError(failure.message || String(failure))
        }).finally(() => { if (!cancelled) setConstraintHistoryLoading(false) })
        return () => { cancelled = true }
      }, [project?.project_id])

      const refresh = useCallback(async (options) => {
        const silent = options === true || (options && options.silent === true)
        try {
          const state = await apiState().catch(() => null)
          if (state) setGateway(state)
          const list = await apiCall("film_list_projects")
          const items = list && Array.isArray(list.projects) ? list.projects : []
          setProjects(items)
          const id = selectedRef.current
          if (id) {
            let detail = null
            try {
              detail = await apiCall("film_get_project", { project_id: id })
              setProject(detail)
            } catch (error) {
              if (/not found/i.test(error.message) || error.code === "not_found") {
                chooseProject(null)
                setProject(null)
              } else if (!silent) {
                notify("error", error.message)
              }
            }
          } else {
            setProject(null)
          }
          setUpdated(new Date())
        } catch (error) {
          if (!silent) notify("error", error.message)
        } finally {
          setLoading(false)
        }
      }, [chooseProject, notify])

      const request = useCallback(async (key, tool, args, body, successText) => {
        setBusy(key)
        try {
          const result = await apiCall(tool, args, body)
          if (successText) notify("ok", successText)
          return { ok: true, result }
        } catch (error) {
          notify("error", error.message)
          return { ok: false, error }
        } finally {
          setBusy("")
        }
      }, [notify])

      useEffect(() => {
        refreshRef.current = refresh
      }, [refresh])

      // Entering the lab should read the film project that the breakdown just
      // wrote, so the fixed shot list and entity counts are current.
      useEffect(() => {
        if (tab.startsWith("wb-") && selectedRef.current) void refresh({ silent: true })
      }, [tab, refresh])

      useEffect(() => {
        if (bootedRef.current) return
        bootedRef.current = true
        try {
          const stored = localStorage.getItem(STORAGE_KEY)
          if (stored) {
            selectedRef.current = stored
            setSelectedId(stored)
          }
        } catch { /* private mode */ }
        void refresh()
      }, [refresh])

      useEffect(() => {
        if (!busy) return undefined
        const id = window.setInterval(() => {
          if (!document.hidden) void refresh({ silent: true })
        }, 15000)
        return () => window.clearInterval(id)
      }, [busy, refresh])

      const studio = useMemo(() => ({
        t,
        gateway,
        modelSettings,
        constraintAudit,
        constraintAudits,
        constraintBusy,
        constraintError,
        modelCatalog,
        updateModelSettings,
        constraintHistoryLoading,
        constraintDecisionNote,
        setConstraintDecisionNote,
        setConstraintAudits,
        setConstraintAudit,
        runProductionAudit,
        projects,
        project,
        selectedId,
        chooseProject,
        refresh,
        request,
        busy,
        notice,
        notify,
        dismissNotice,
        modelCatalog,
        modelSettings,
        catalogLoading,
        updateModelSettings,
        storyboardProjects,
        refreshStoryboardProjects,
        goTab: setTab,
        crewAnchor,
        loading,
        updated,
      }), [t, gateway, constraintAudit, constraintAudits, constraintBusy, constraintError, constraintHistoryLoading, constraintDecisionNote, runProductionAudit, projects, project, selectedId, chooseProject, refresh, request, busy, notice, notify, dismissNotice, modelCatalog, modelSettings, catalogLoading, updateModelSettings, storyboardProjects, refreshStoryboardProjects, loading, updated])

      const tabs = [
        ["projects", t("tab.projects")],
        ["prepare", t("tab.prepare")],
        ["screenplay", t("tab.screenplay")],
        ["ai", t("tab.ai")],
        ["review", t("tab.review")],
        ["extract", t("tab.extract")],
        ["wb-assets", t("tab.wbAssets")],
        ["wb-shots", t("tab.wbShots")],
        ["wb-continuity", t("tab.wbContinuity")],
        ["dialogue", t("tab.dialogue")],
        ["cast", t("tab.cast")],
        ["storyboard", t("tab.storyboard")],
        ["system", t("tab.system")],
        ["learning", t("tab.learning")],
      ]
      const CORE_TABS = new Set(["projects", "prepare", "screenplay", "ai", "review", "extract", "wb-assets", "wb-shots", "wb-continuity"])
      const OPTIONAL_TABS = new Set(["ai", "dialogue", "cast", "storyboard"])
      const tabGroupOf = (id) => CORE_TABS.has(id) ? "flow" : id === "system" || id === "learning" ? "system" : "data"
      const scrollTabs = (direction) => {
        const node = tabsRef.current
        if (!node) return
        const delta = Math.max(160, Math.round((node.clientWidth || 320) * 0.7)) * direction
        if (typeof node.scrollBy === "function") node.scrollBy({ left: delta, behavior: "smooth" })
        else node.scrollLeft = (node.scrollLeft || 0) + delta
      }
      const tabGroupLabel = {
        flow: t("tab.groupFlow"),
        data: t("tab.groupData"),
        system: t("tab.groupSystem"),
      }
      const tabNodes = []
      let lastTabGroup = ""
      for (const [id, label] of tabs) {
        const group = tabGroupOf(id)
        if (group !== lastTabGroup) {
          tabNodes.push(h("span", { key: `group-${group}`, className: "fs-tab-group" }, tabGroupLabel[group]))
          lastTabGroup = group
        }
        tabNodes.push(h("button", {
          key: id,
          type: "button",
          role: "tab",
          className: "fs-tab",
          "data-group": group,
          "data-optional": OPTIONAL_TABS.has(id),
          "aria-selected": tab === id,
          onClick: () => setTab(id),
        }, h("span", null, label), OPTIONAL_TABS.has(id) ? h("span", { className: "fs-tab-optional" }, t("tab.optional")) : null))
      }

      const planningEntry = (tab==='projects' || tab==='prepare') && (planningOpen
        ? h(PlanningDesk,{studio,state:planning,setState:setPlanning,standalone:typeof desk.result?.body==='string'?desk.result.body:desk.input,close:()=>setPlanningOpen(false),
            openCrew:()=>{setPlanningOpen(false);setTab('projects');setCrewTarget(project?.project_id || '')}})
        : h('div',{className:'fs-wrap'},h('div',{className:'fs-item'},h('div',{className:'fs-row fs-row-between'},
            h('strong',null,t('planning.title')),h(Btn,{onClick:()=>setPlanningOpen(true)},t('planning.open'))))))
      const body = tab === "prepare" ? h(PreparationDesk, { studio, state: desk, setState: setDesk }) : loading && !projects.length
        ? h("div", { className: "fs-empty fs-loading" }, h(Spinner), " ", t("loading"))
        : tab === "projects"
          ? h(ProjectsSection, { studio })
          : tab === "screenplay"
            ? h(ScreenplaySection, { studio })
              : tab === "dialogue"
                ? h(DialogueSection, { studio })
                : tab === "ai"
                  ? h(AiReviewSection, { studio })
                  : tab === "extract"
                    ? h(ExtractSection, { studio })
                  : tab === "cast"
                    ? h(CastSection, { studio })
                  : tab === "storyboard"
                    ? h(StoryboardSection, { studio })
                    : tab.startsWith("wb-")
                      ? h(WorkbenchSection, { studio, stageTab: tab.slice(3), key: project?.project_id || "unlinked" })
                      : tab === "review"
                        ? h(ReviewSection, { studio })
                      : tab === "learning"
                        ? h(LearningSection, { studio })
                        : h(SystemSection, { studio })

      const hostRunningVer = gateway && typeof gateway.pluginVersion === "string" ? gateway.pluginVersion : ""
      const runningVer = hostRunningVer || CLIENT_BUILD_VERSION
      const diskVer = gateway && typeof gateway.diskVersion === "string" ? gateway.diskVersion : ""
      const versionStale = Boolean(hostRunningVer && diskVer && diskVer !== hostRunningVer)
      const versionBadgeText = hostRunningVer
        ? (versionStale ? `v${hostRunningVer} → v${diskVer}` : `v${hostRunningVer}`)
        : `v${CLIENT_BUILD_VERSION}`
      const versionBadgeTitle = hostRunningVer
        ? `${t("update.versionRunning", { version: hostRunningVer })}${versionStale ? t("update.versionDiskSuffix", { diskVersion: diskVer }) : ""}`
        : t("update.versionHostPending")

      const describeInstall = info => info ? t('update.source', {kind:t(`update.kind.${info.kind}`),ref:info.ref,update:info.update}) : ''
      const showCurrent = version => notify('ok', t('update.upToDate', {version:version || diskVer || runningVer}))
      const requestPluginUpdate = async () => {
        setManualUpdate(null)
        setUpdating(true)
        try {
          // A cached web bundle is not proof of the installed version.
          const plan = await apiCreateUpdatePlan(diskVer || hostRunningVer)
          if (plan.upToDate) return showCurrent(plan.currentVersion)
          if (plan.manual) return setManualUpdate(plan)
          const profiles = (plan.profiles || []).map((item) => `${item.name} (v${item.currentVersion})`).join(", ")
          const planDetails = t("update.planDetails", {
            version: plan.version || "fixed commit",
            tag: plan.tag || "commit-pinned source",
            commit: plan.commit,
            profiles,
          })
          setConfirmModal({
            title: t("update.confirmTitle"),
            prompt: `${t("update.confirmPrompt")}\n${describeInstall(plan.installation)}\n${planDetails}`,
            confirmText: t("update.confirmAction"),
            onConfirm: async () => {
              setUpdating(true)
              notify("ok", t("update.inProgress"))
              try {
                const res = await apiUpdatePlugin(plan.planId)
                if (res?.upToDate) return showCurrent(res.currentVersion)
                const first = res && Array.isArray(res.results) ? res.results[0] : null
                const ver = first && first.updatedVersion ? ` (v${first.updatedVersion})` : ""
                const commit = first && first.commit ? ` [${String(first.commit).slice(0, 7)}]` : ""
                notify("ok", t("update.success", { ver, commit }), { reload: true })
                void refresh({ silent: true })
              } catch (error) {
                if (error?.code === 'UPDATE_UP_TO_DATE') return showCurrent()
                notify("error", t("update.failed", { message: error && error.message ? error.message : String(error) }))
              } finally {
                setUpdating(false)
              }
            },
          })
        } catch (error) {
          if (error && error.code === "UPDATE_UP_TO_DATE") {
            showCurrent()
            void refresh({ silent: true })
          } else {
            notify("error", t("update.failed", { message: error && error.message ? error.message : String(error) }))
          }
        } finally {
          setUpdating(false)
        }
      }

      return h("section", { className: "fs-root", "aria-label": t("title") },
        h("style", null, CSS),
        h("header", { className: "fs-header" },
          h("div", { className: "fs-header-top" },
            h("div", { className: "fs-title-block" },
              h("h1", { className: "fs-title" }, t("title")),
              h("p", { className: "fs-sub" }, t("subtitle"))),
            h("div", { className: "fs-head-actions", "data-window-drag-exclude": DESKTOP ? "" : undefined },
              h("select", {
                className: "fs-select fs-project-switch",
                "aria-label": t("projects.switch"),
                value: project ? project.project_id : "",
                onChange: (event) => chooseProject(event.target.value || null),
              },
              h("option", { value: "" }, projects.length ? t("projects.new") : t("projects.switchEmpty")),
              projects.map((item) => h("option", { key: item.project_id, value: item.project_id }, item.name || item.project_id))),
              gateway && !gateway.tokenConfigured
                ? h(Badge, { tone: "error" }, t("gatewayMissing"))
                : null,
              h("span", {
                className: "fs-version-badge",
                "data-pending": !runningVer || versionStale ? "true" : "false",
                title: versionBadgeTitle,
              }, versionBadgeText),
              h(Btn, {
                className: "sm fs-update-btn",
                onClick: requestPluginUpdate,
                disabled: loading || updating,
                title: t("update.confirmTitle"),
              }, updating ? t("update.updating") : t("update.button")),
              h(Btn, { className: "fs-btn sm", onClick: () => refresh(), disabled: loading || updating },
                loading ? t("refreshing") : t("refresh")))),
          h("div", { className: "fs-tabbar" },
            h("nav", { ref: tabsRef, className: "fs-tabs", role: "tablist", "aria-label": t("title") }, tabNodes),
            h("div", { className: "fs-tabbar-actions" },
              h("button", {
                type: "button",
                className: "fs-tabscroll",
                "aria-label": t("tab.scrollLeft"),
                onClick: () => scrollTabs(-1),
              }, "‹"),
              h("button", {
                type: "button",
                className: "fs-tabscroll",
                "aria-label": t("tab.scrollRight"),
                onClick: () => scrollTabs(1),
              }, "›")))),
        h("div", { className: "fs-body" },
          h("div", { className: "fs-wrap" },
            !loading && gateway && !gateway.tokenConfigured
              ? h("div", { className: "fs-notice", "data-kind": "error" },
                h("span", null, `${t("gatewayMissing")} — ${t("gatewayMissingHint")}`))
              : null,
            manualUpdate && h('div', {className:'fs-card',role:'status',style:{overflowWrap:'anywhere'}},
              h('p',null,describeInstall(manualUpdate.installation)),
              h('p',null,t(`update.reason.${manualUpdate.installation.blocked}`)),
              h('p',null,t('update.manual',{current:manualUpdate.currentVersion,version:manualUpdate.version})),
              h('input',{className:'fs-input',readOnly:true,value:manualUpdate.targetSpec,'aria-label':t('update.copy'),onFocus:e=>e.target.select()}),
              h(Btn,{onClick:async()=>{
                try { await navigator.clipboard.writeText(manualUpdate.targetSpec); notify('ok',t('update.copied')) }
                catch { notify('error',t('update.copyFailed')) }
              }},t('update.copy')),
              h(Btn,{onClick:()=>setManualUpdate(null)},t('cancel'))),
            h(Notice, { notice, onClose: dismissNotice, t })),
          project && (tab === "projects" || tab === "system")
            ? h("div", { className: "fs-wrap" }, h(PipelineBar, { studio }))
            : project && tab !== "prepare"
              ? h("div", { className: "fs-wrap" }, h(FlowStrip, { studio, activeTab: tab }))
              : null,
          h(Boundary, null, planningEntry, body),
          h("footer", { className: "fs-footer" },
            h("span", null, t("updated"), ": ", updated ? updated.toLocaleTimeString() : "—"),
            h("span", null, gateway ? gateway.gatewayBaseUrl : ""))),
        confirmModal
          ? h("div", {
            className: "fs-modal-backdrop",
            "data-window-drag-exclude": DESKTOP ? "" : undefined,
          },
            h("div", { className: "fs-modal", role: "alertdialog", "aria-modal": "true" },
              h("h3", { className: "fs-modal-title" }, confirmModal.title),
              h("p", { className: "fs-modal-prompt" }, confirmModal.prompt),
              h("div", { className: "fs-modal-actions" },
                h(Btn, { onClick: () => setConfirmModal(null) }, t("cancel")),
                h(Btn, {
                  variant: "primary",
                  onClick: () => {
                    const cb = confirmModal.onConfirm
                    setConfirmModal(null)
                    if (typeof cb === "function") void cb()
                  },
                }, confirmModal.confirmText))))
          : null)

    }

    class Boundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }
      static getDerivedStateFromError(error) {
        return { error }
      }
      render() {
        if (this.state.error) {
          return h("div", { className: "fs-wrap" },
            h("div", { className: "fs-card" },
              h("h2", { className: "fs-card-title" }, "Workbench render failed"),
              h(Pre, { value: String(this.state.error && this.state.error.stack || this.state.error) })))
        }
        return this.props.children
      }
    }

    // --------------------------------------------------------------- icon -----
    // Embedded 96px derivative of the user's Downloads/image1.png so the
    // sidebar icon stays local and is independent of browser file access.
    const STUDIO_ICON = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AABAD0lEQVR42o29Z5Al13Xn+bs33bNVr3x1VbX3DaDhGgBJECBBLwmkNNSMRGlkqJE0mpjZ2A1t7Ei7H3ZCX3YidmN2YxWa0Y52R0uZoSiSMhRAihTdECQ8QNj23lR1l3llnk97737IfPkyX1VjFsFmuffyZZ5777H/8z/Cqe3S3PU/0f9f+rMQgB78Of2+/zchhl6fu0DyrQCt4x/Sv4v+l53vAzJ/z75I574Mvt32i9x7dP/3evCzSH6nk8trrdPXaKHjnxm8J3tv6TV3+ECdikr3pYLWGiHAzD+jSN8hxOAy/QsIhj5zIOaMIJPXi2RBhu+i/4NMFleI7X9Pvs/9jWSx7rI42WvHghTpBtGCeMGz7xIiFoiIXyv6QhX51yB0vFdU9rM0WvcvnggrFit32806tww63VJm/8HEDs+U/VYMS11nb1KkOyU9Bf0F1UPXkmL7btd3O3Uit3/S68OOOywj/vT1CBDJYuj+75L7Sl/Z311aDHZ3ZtGF0GhDILRGq/7J7otR525AZE7Qtk2au+H4Z/Nupz77UP0HSH+hMqoj3V0CIXcWPIL4b9t2a+Yht22A/iLJ/OncYeWkFvnT1X/A/q4X8cLkDlhWxv39mV0I4p3fX7B04eVANcUvFYkIBp8ltESL9M1DjysyJyCrgnY62LqvXjJ3ntypkIPtIxIBD3ZQRvBiSNXsaE8yJ0KInK7XO2s9MpLNqy1E5uCI7XZCDHS42Hb9gRARsVrK6/2he9M6voLI2DUyqyvuJtvByTZ5r//EdrUjhEjUSHzWcrs++1YpkkXZ4f25k5VZ4B30i0hvOaOzt5/kIdWodz5hwxpN64xTkNU8Oj3dIlGvOqOWBKBlskAq+3oBSkOqlcXOBjlzz+bOhi2rdgZ6UUgxUDlCIIxEreihNUv0fF81Za83OFEDr2lnqYtUdaT6m2GjPPT73JMOHj7WBjr3u1i3i4G3k1wna051RuLxfeuB+tHJJ0sRi0Pr+PIyswg7OGBi2AaIux2R7LFKdnr2aKc6XQ+rG5FRv2LIeAuQ/R0ptt+ZEOi7bIhY+Q6ZZn03py9vK3ROhcbGNO+bxPcdC1cPVC8DFzTdXf1drjO2Q4r4JPSvm10Ekag5rXd0csy7unUMjGsstMEWl2K7rpdS5myFyFr+1GYkp0Dnr6dl1gUWg13bf+D+Qoq8Le6LT+Y0j07vPVUnGQOJHLxMaFL3UwMy2QD9hRAZ4953ZUX/nrMqSfeFDlpphIxVVH8R3iPEGl6A7d5I6hlkVYYeBFIiZ5AzOjtrfLOnIlFfOjlFaWiik13O4IQNRYF5n1pnd3iij4VO1ErGbU0DKj14X6wzUvczuxAi++BKJ3ZCbAun+jpeZBdBxE5bP8jSMmOYyUew/SuZO6ne9KjKwc9pYKXTX+RcS5EskOirFznQsYhYSDKjEtJ36cHrSb/upM/zjlz+Zoc8oPRDdKLZEtcv1TwqkUui++Xg1AilB2JOnAitNULld30/FkD0DXFs57JRdLpImZOgcx516gWJnBvdd79T4cus8Bn4/KlbJpBCJq9LBC0lhhQIIVFaE6qISClUpIi0zvjXYmATxA5u6rBdFvk7HnjVgwSE1vlYqu9Kpvsv9Wp03oLIWGiSWM32DS9KoWWyCCKv/mLnZOANpc6GiNVRGnX3I+ahxzR3yj1k8zdCyoHwk4tIY6CXhRRIKZFCIqVAGgaGYYAQeK6L63UxpEGhWKBSqeA4BaRhDE5KxhsRGVXXP3FSCGTyVaReq0jNQazadGIXNTpRG0r3f5/8U4ntVIl/kyyK0gqtNVopoigkCAP8IMDzPCLfRwiBaZpIKdGoXNyR9cCE1Gg17GUliy8T+Sm9zekzxZC/lBO+GE6+xa5nf+dKKZFSYhgGhiExLQvLNOn2eiilOXz4EI8+cor7T97H/MIC1ZEqtm0jE3UzEJZGa4VWKvkaBzgi3coKQYREIVAIrRFagY7QWhFFiiCKCIIIP4zwgpAgiAgiRRCE+H5I1/VwXZ+u6+EFAZ7v47o+QeAThCGBHxAEIUpFhGGI67lsbTVYWVlhbbVOGIU4jhPbkkil8UFq7GVf/ycpCz20CIkDgBqYOgBRHJ/XuUhPZoUvcvq37/cLQBgSQxqYpollmfHNAUopHnnkYf7RT/80px55hGq1SqvVZGV1jXp9nWarhef7qEjlPJZB2K4x0BgCTAmG1JhSYxtQMAUFS1K0DQqOhW1bICAMAno9j07Xpd31aPd8um5AL4hw/ZBuL6Drhbh+QM8LCKIQP4xigUeKKIqIoijWQobENE1M08QwDASCTrvN5cuXuXz1GsKQWIaJCqP0FKQC7qvBxE3VaTiUyaSqjKuq+wugBz56X7PKNJgaFn6sdgzDwDQNbNumVCyCEExPTvAbv/55PvP0TxEqePX1N/jh8y9x5tw5lpdXaHW6+L6PUjqXDxFCp0ZcCjAAKQVG7h9YUmAZAtuQWGZ8jwJQkSKIFH6oCEIVCzdShEoTRopO1yWKVOLi909cxjZonZ5owzQoOA7VSpWJqQlmp6epjY4ghWB5eZkXXn6NRrNFseAQhVHqlemhNESs6jIBoxrywhJnQxTH4gWIVUvGwOpMrkcmi6Pjh5YyEb5jUy6VsEyLhx88ye/8D7/N0aMHefPtc3zxL7/KCy+9TH1jKz510shlTodz9oJsOjnJNmodxxwMygdZJaz7wVDyUEoP9LtWChD4nofv+6k7qrOv0TqTJtKJbDQ6iogihZSS0doIhw4e4MjBA9RGKkSBzz98/0dcvblIuVSMT072JCQRok52ey4T03eXMl60KNYWtMgEWkLKWMmojDckE3dRxH83jWTnl4pIafD+Rx7mf/23v8fM9CTPv/ASv/+Hf8yla9fRCCIV78RIaZTSmSyj3jlXkrhv2YzkkAeeGjKtdfKQKi9IHVtcpSI8t5fbeYmY6ScrdTYq7ueMdH+xYvsSRSEz09M89cH3sX/3HGjFV5/9By7fuEWpVCQKhtWRTrMIfU+onzbJJvfi+C0r/MwNDCLHTLAhZOyVSIlpmSitmZud4Xf/9W8zPT3JG6+/xhf+5M9ZrdcpFgpoiF1PpdLEV/+fSvMtmcJUImBNEpEm38c3G1sxYZhowyIUBlqaYJix1RAGkTAIlIHSJlqahKFCIwEDLSRaGIkFlLFTJzIGUZMGXv070oBhSGzHYbVe55lvfZebi0sIAZ/++IeYHh/D8wKkIckH6pk8Wjb5KHJ+NAIwrNLI721TPf2ozpA5gyz66scysSwLgP/xX//3PHzqYV558Xn+6I//lFsr6/hBhOv7BFGEUrFLSMYXTy1A4oqmBj8RfN/70hk3NbY7JrJYYGx+N3OHDmIUy/g9F6EjEJLa7G5m9h1ACwuv0yEI/CQ2ifMPURQhpTFI4mUi9Ww+P5uZ7a+HaRkEQcjFqzeYm5mmWC4zOzPJ2QtXkH1XPc0sZcpDQ7WMOCYYbPB0AYSQuRcLQ2QKJSLd+dKQWLZFr9fj4x99il//tc9z+t13+T///R+xuLqOH4a4nk8QJoGXzquRXMlSJ1a3X3Tp532kibYKGEKgoyAWomFgOjayWuPTv/VrPPb0TzJ/4hgX3ziN8gMiZfDIZ57mQ7/+ecJIcOXHbyJlrIbQmvHKbo4unKLZ2SBUHn3/WmQTg8OJVTGI8LUCw5R4gc+d1XXm5+YoFUsEQcDS7WUs20621XvVPYbrugJJZselwZbMCF9nwp4kEacihW3bPP3007Q6Hb701b/m6q0lvCCg23PxgoAwijLC17l6ThpmZ1MZInGk0VijE5z82c9R3b2fytQ8VqkCWhFJg11HjrDn3uMsrrdoK4eFEyeIsFGigCyVabgud24sIQ2TMPQZHZmjXJnl+O4H+Pw/+i0sWUnSJPHnaZ3ko+ROaRAxcARF7GLblsVqvc7pC5dodV0W5nZRLBZQSiXXHKqfZ2sF5OMrIcCwiqO/JzI7Pat6+mnZgfqJg66e2+PBBx/gF37hc7z22ht89W++BkIQRCFhGKcbVGwfUXoHfyfJLUkpsWqTmLVJIt9FBQFojTQtCmMTFKtlNm9ep1it4VRHoDzOk09/DG9kErfTJggMSqaJ68KRR06xdmORXfv34bshKxcuU61OIBCU7QKmMPn6D/+abrRBpMJMllFkVMVQriebRshsIikEzWabqelpDMPE81zW1zcwLWvnCl4/tlUZ9ZacClNkdnofrSCy2ixNEwySblEYceqhh5HS4Ic/eoFGs02pVI6Nbd+VQ6TCH9SGZFpgEVISRprDT3yIE098gB/96Z9Dp0kURQhpsnHlEtr3qExOoqSFNTLGSKXG5L79BEpx9gevcu8HH6e4az/HTvrcuHSNUrnGeHmC27rAyPhupI5QbgdbKt5ZfBmBYNSZpWRFNL1VoihEa4WQJvQXRQyKLYPFyeRyNBiGQafdZnV1jV27ZpkYn+D6jVtJBN+PXTNqTWfqCX0vLHmdmc9wDpUMd7DeYRRScAocO3aM+toa5y9cRAhJ1Fc5WQPUrxKlcXhSS0g2gFNwuP3226xdvkrr+pU46SUMlN/FKhYpTUxhV8cY23+InhsyPTuOkg63Li6xcvUOY7UbTE0uILqS6y+d58nPfopSV1AOTEan5hifn6Rzp87m4hX2zd8HPcEvfPLXuHb7Iv/5O/8Xo3v3Y5bKNK5fRnvdOL0hojj1kSnEpCp4CGpUX19ndnYGp+Dg2HYcOyQekVY6hrJo0iLTcL5ICIGZSzWk3seg2pSGzckKBmHIxNgYM7PT3L59h/rGJsKQhErtWOGiX/eVcepC9jOk0iAIQ3rXLqHCOMdTnpzHdgr01jv47RbFsXFU6NO4vYTXDZnfd4CzL99gfHqET/38zxBuBfRuNRntjPMv/vHn2NTQeHcdYyvCXVllvbOF32nSai3TaK9iGSW+8t0/I4h6SENy6PEnOfqBx/jS7/5OXIxRsRGV0koDJ02UxhGpSJRGSkGr2SIMQ6SQOIUCrVYrXoCsIdADb0gnKfJBPj5bD8jscqEHuV+Ry+sLojCkUq1SKpc4c+YsXbeHZdmJnhQ5hFg/LS2kgWXbSGniaoEolCiZkhlbUi0XEULS6Xapr2+wubSIFpKpvQcIex5RsIna7DC17xhFMcFWs4VZ0Ug3wG5aRA2fGbvGhRtvo5XFE8f34wUGQa+D1F163QaOWWVi1CZUAavuIs3WGkIrrrz4POs3byDDAMt2QDtIJQg9F9d3sU0bKQwUQVIPVoMEuBC4novvBwBYljkADWRUkRBZ4Msg6Zwot8EC9B2TtBKoB4FYti4SKUWxVMQwTDa3GkRhhGXlC9uxByVBGkjTxHFKUKhijk1y8thBHj60m4WxESbGapQcC6017W6HW7dXuXr9Ouev3uL0uStxTBB2CJXJwXsnmbJquKLFi996BjwXHQge3v8B5o89Qn2zyp3bG5hNgxFb0nU3WW9v8uD8+1gYm+P5Sz+g29uiWBhlbuEEXdFjbGGByvQuik98gpJdxupFVEOJFYa0mnXevvAqXa+DIRwivFw6AyEIo5AwDDHNJAWvsyCvLOxS54piWa/UzAotJ+mhiqAWIJMci2XG69br9cgEjok2S3xhKZGGSaFQwZxa4PgHH+fpDz7IsclRyoagYFvcWlrhuVfeotPucN+Jgxzcv8Cu2SkevO8ezhy7wrPf+i7Lax1GxkcxzQqraxssXz/D2vULGEKhtWRlZAK3cYARUWTLUGi2WNuqo1EIKVlvrzBZHqPeWmPs4B7m7j/Jw0dPYWLyytXTRM0GOohYXbyC9AM2tGTPxF5Gq7v4Jx/9PM/86Ms0O1tIrCSVEA1kqTRRFGGaBkLKjKqKcRVpMlkNV5V0Am7rF2TEdqRBHEDIIbxJHsgURVEuoZXifkT8Xsu0iMpjPPrJj/Pbn/s4NaDb7mJLydr6Jr///3yRt954HT/wWVjYzX/3L36V0UoJKQR7Fub41c99lr//3vOcvXyLs698HaRF6PUwjIgoCjCkyYWbp7l1+yphGIISvHP7TbphFwyF8iOWWouIuUke/2e/wp5772V9s8GVpTs0zl2l3q4jI5/uVgOhIrprdaRpYWMTRhGB3s/jJz/Gt156Bts08IIIjUIPqVqRgXiJ4dpuAm1E91VXskBJwk72iyt6B1CWEEMwyUzCbIAcTrNaGd83zhkFZoFDD5/iVz76CDWgbJl4nS6u5/Nffvgy5y/f4N7HP8Y9D32AzfoWr736JgXbpt31cApFRkbH+MRTH2Tf/DStxhp+d5Mo6BCpEAWEKsSL2mz0Vmn667SjDdbcFZpeHT/oMTK3wMEnPsyeU4+CtLhx9gZXXjtHq9tmuVVHK4UwbbobGxRr40jbwrYK+FHA3OQ8Vxevc8+RB9k/ewyBhRQW+Sp4P57JoAKH69eZIEzoPEZW0HdDM3irtCSYRbVJkeas+h+u1BDkLaMABSAsh0JtnF988gHmCzaLS3U6rSZTIyVMYdNpblIwbSamZtj0fQgCvE4b07JRCJZXVzGkheWUefL9j7Kx9T06XRdpSIQ2kjq6JlIq3VmRjojCEKtYZnr3XkamdmEKSePqdW4uXmP+gVPMHD1K/eolZg4dYPXyFZyREcb2HaQ0OU2pMo7seYyaJQqyyNHdx9lz7CD3LD/EzW9ewjRtosgHHaUpZyEERpJfGoCHRezCqjzKOxuS9nGlZhYYK3YCyw7HBcnJUCouB9KvqfYx3EJgWjZd1+ODhxc4unsXL71xhi//3bdobG4xWa3ySz/3Ezz26IP88IUfs7K0RGNlGYOQj33kCS5ducYX/tMXqDd6lEZrPPjAA5w4doRTD97Ht597CVOYIOKclECghUJFEVrHAdzo/F4qY+NEvsvKlQuURZkjxx9lSV5i4/pVIiGojo9hlyysapkoDFAo2pureOt1wlaD1QgMbXPfkfvZMEPG3neSykvfodlcQUhjEDdpkjq43Na2EN9bBqu0E0yuX5TXWWAr+WBMywHIqp+p1FrHFaY00EuKI4nuD0KfomHwwcdOcae+xZe++ncs3bjCxz7zi7zz1jt8+a+/yW//q1/mX/3zX+DMtVUa0yXu/ZknqdRq/Mf/9085e+4i83N72Wp0ePOdM0xNTbKwMM/+vfMYQlMtOhQdC0MIfN+n23Np93poexRKY3hBSHttDRW6hI7F1toyldoY2hBUq5LKeIXm6horZ9+lu7rM1o0rRFFEGAQY0qJklwlcTaU6ymuvvYM/53DvRz/Ej776ZaRlIiKR0/+GIQdZ1Rx6MwNlkRljnFsAMYz3J5ezHk7g6RwmkxRDqdOUg8btdTl4/Bhzu2bodHtcuXCGw/c8RHVqmoc//EGWL12g3WwxPjbKp+ZmcP2I9a0m127dYXVtndGxcYRlUXJGcZUiUgqhfT75gQcYKRdRUUi326XXc/EDnyiK67utVotGa5mWkoiiQdst0Pab3Ny6wsyhI9gFk83rlzj/DxcIQkWrvkYYRfQ6IcWizcRkjZLtsLrW5Mjew8xN38MLZ14jWNPc99TDjD73fTbrS7HPrqI4uSIFpiHT1JLIwuKzqkNnukUG5cZMHLATIlpkQnCRbX4gLbIMqkd9wJMiCiMW5ueJlGZstMzRI4e5fOESrUab2vwCpx44yu75Gb7w51/m3nuO4xTLfOPb3+Ppz/w087v3c3v1HSyzyr59+zh2aI7JWoGRUoHGxgZvvvUmV69cob5Wx/NcEALbsqiUK4yNj1MbG2eyBGbQoSgkfmkXgRCsXb3I1toK67fvoJRiYnqCyckxTuyZ4NSRCcZHSvzDi5dZulNnplblI6d+gq1mk4pd4dqtizRbXUZnZ1hfvpWWb7UGUwrsxA3Noq7S0KvfgSO245fy2FCxc1uVSCHl+dhARckOEHk3FB0jGsZqNTwvQCD45c/9LM8++00WF+8wyRiPHphmq9nmpz71Mb73/OusrG/x4Q99iPpGk8c+/DFUeRp7bILHHj7O/XsmuHblOn/5xS9y6cJZLMuiXC5TKJUolEoopYjCkFa7zcrqCmEYMDE+ycEjRyiXDDa2brLpSlbrm0yPV/jwTz7GPYfmuLOyxenz1xkvGTxydIqSJYh6szzbbvOJU5/GCIq8c+GH1EZ3MWKU8Va3CF13AMhNHtmQAtsy09p1vjchj8gWQy0E+f4AvV3/pxU7ndiCTG1AK5Ui+voGSSfVnrhubNLp+URhQKVU4Dd/45dxuz1sy6TVbPKnf/sMDzz0EH/y5WdoNBuMT81w7cYij77//fyTX/wsyilwZNcozzz7Hb7yxb+gVpQcOXEf7a11tuprNLptojAEHRtBO0EymLZNr9vmtZdfZO++A8zM7KLXvsPJQ3PMz4zy3/7TJzh5ZIYfv3WR31+6yfdfPsuZC9f5zBPHmJ+e4Ld+6dfpNaf5/ndfptlqgRCc2HsCd8tj4/YiwhAopVLjahoCxzJSJJ3QoJKM6gCbOoS0zLijpuAuoKxcWUEnmZ1sR4rGkvnYAKXiIofSdF0Xz/fwfU272+Olr32dW7ducezoEd7//sd47H2PUShV+NDjj1IuFti9sJvQKqOcItIy+ODJvfy7L32HH3zneR584CSrN69w/s3XcH0fZ2wKZ3o/jiiA7xN2Gri9Bq3WMrZtURkZY3Jqlls3b9BsNDl89Biry0uc3Vjlv/k3V/iVp0/x6Il5/vlnTjJWkjz3zh2+ecHjVx96HM+ZYe3OEmGoGLHKtNoNJgtlrixfo9XcwDRl7P0JECqGyTiWHJwA8thRrYYTlKTuqSYTCQ/rfC0zAK6hLhaBRkcBlkkShOSaBFBK0Wg08T2PYrHAt771HX7w3e9RqY7yzulzbDSaPP2ZT/N3X/s7jh2/h5HaOD94/gXuf9/jtLodPrDrCH/wtz/izOmLnDy6l3d/9H1Wb19n6uHHmD72MI5RobPewltvEDVb0OlihiG99gqbrRs0G5s4Tomx8QlarSaXL11gYfdeVu4s4RsWf/il53jjxAxSCN69to49f5hP/savsSwN6pdvsHdkhJHJGiONEhVZxVGS0+deid3vKMiByBxTJgswVHTXeYO7U3vAYAFSB3TnbhMtRO5MxOpNYRk6ze/HrqxEGTbCVKysrRJGEYtLdzhz7gK7du/HENBqCn78+hs8/OhjHDp0GGEXWesEHD9xnKi7xfEDu/mrbzzH9194g/sPzfHGD55nq9fmsX/ze0wvHKb+43P0Fu9gtBoIr4XvbhH2mtBsY0YmNWueTX+JMPDptttUqlVajQYb62tUR0dpNBpsupKvvrREp9Njz70P8HP/9OfRKC6fv8LttRajB8pM7RsnCPawu7aH59/5Lrc3FjENSRD5KahMCHBsg4JlDMDM2USm3tZKHS9iZk+buRbLrCER27tPtMh0t+gIxxRIoVMvSDol9n3o47RWl7lx+Szr61tEYUgY+PRCj1qpRGNzjYWFBaqlAl5lhKvXr9FwQ+b37GbMEXQaDZ75yld54IF7eftH36Ptd/nE//G/Ye7ew9aL7/Lk7jnWLIMbGxZBt8RW3WB9ySUITdxWm25nC2FItDSItCLwPMrVKmurK+zdfwCBxnQKmEQ8+tCjHD71KEtX7nDj8iV8FNP793G+vsoT+3ezsHuWi2eu8Pr1l3AsCz/sps68SBB9jikpOCaGzHqQYudmPT3wkDJ9P0Ol0Pfo64srWkn9moiCyaA7BY2KIpxiAccpsLG+wekzZyhXKpx66EH80Ge5vkLBcXjqo09RX9/kr770n3nmma/z9tvvcv6NVxkfqfClv/gyM6MFVm5eYW3xOof/2ecRu2aRK+v85KP3cfjwAgeP7WZ6epxC0UZHLpWyw8j0COWJCk61jK890ILQi5IcVYxwbmxtUioVMfwWh489wOzCIbpbHZav32Dp4iVC16XdakHBQOyqsmF5/M3zf00Y9PAjf/CwibxMCUXHpOKYmH1A25AGyXqTO/XRm/o9OuB37BpOsntCBRRNgSEgTBRc2G2yduYt2vU1DAHvvPM2R48c4dCRo4xNTtJqNpifnWJyepYf/uC/cOnSZeYO3cvs/ALzM2Vu3bzBpfOnOXbvSc698Rqj991PaWaCtbfP8Pknn2CmKLnk9WhZBtVKmdVFn6mJCYJSkfW1VXS1iGEKTEfS3NrAlg6eH+EUDWynQKfdplodwRJN/HaDxYtXaG6tcejRR6hUy7Tr61R3TXPq4aNEdoE/+4Mvs3LrKlPHj2OUiiy98RKEAVqDIcAQgkrRpFqyMaUY8uZ1rgw8rIb6P8iBby/YZi3ymj/9AEMAUUjZMTDEIBiTQHvlNuWxcQzTotFo8tzzz9Nqd5BCMjpaQ5oOKytrhEGIaTkgDCwUk6NVzp0+TcGx2VpbxvVcKnO7WH3rdaZ7GjvSNIOAtW6HeqvN6+cusdbY5Oq1S7z7xmv0Wi1UFBJGPoaUFEslhGmgVHxvjuOgdBxVO5Zka/ka67dvEbo+60u3mZhbwCmWOHL8ML2ez5/+7/+RG6+/iNYh8w+f4tRnf5ZAyYEu0GBIqBQtKgUTU2Ybj4YknuW6GPrOFNtj5kyr6lCCKbEBBiB1RME20o+MEc+SxvIySJvxfYdpLN3k3PkLTI+PcN/RfaysrLJ628csjrBrYQ+16Rusb6wzM1ZAqVlu3bxJpVxia30Ns1wl6jZRt7tc827ybetlaiM29foWsjTGwSc+wOUXv0/z9CqB22Plzm32HTyIYUi0CvF9A9/r4RSKhKGiXHEwDJMw8CkVS7Q2OshCFcsos3bzBg9+5CPMHD7A5vom3/6TL7J+7RLV2Xk6mytc+sF3WXz7TYzQHegCEUfB1ZJDuWBiyiTvnxYbGXRH6nxZMqtZ5PZFGernHSLc6FcpozDANOIPVUpj1aaYOPEglV27cdtNeo1NCrVxitUx2h0XS3Upmz4rK7dZX7lJp9vjwftPMjtVwyCi1WrRbDWQQuB1u5iFAt76Bl69hxGZXD39LrdOn+PsS69gjTh89MEFTpYidLuDIS3CQHH1wnmqlRFqo2OUCkUMQ+I4DgKwLAvTNIjCCMd2EDokCFxUFDG/9xBoWL12lX/4o/+b9WsXMW2JlpIo8HGkIlhbhNDP5HySE1ByKDnxCRjuWdupK/K/0qaqcw1uehinl+kX9H2XwPfTvFBlcoY9jz7OxqWztFeXCLtdItfDLFcxiyXOXFqk1emCVrS26gR+yO4Dh3n/Iw9Rv3OTRrNF4PtESS+Z0OA1mhiOg+62aGzdpDA2Snd5kbe/9hWC5wxKvSZ+4NFqe1QqkxRNC6/di0uhxSLdnottOmgdYlkmpmGiVZSkDsAplZjbe5CR8XEWL77LyqV3mR0x8MMSjY5Le/kaI9OzaCT169fAMIi0TnonVHwNy8Cxzfh3YidtIuI0vR7+S/z/ZpYn526MBjrDpaARRFrR7fXouh5R0vfUunmFs89u4G7VmSnO0+puYI6PMDq3F7e3hdS9ODp2e3iuS7vVodtu4jgOlmlArYZGE4UhQkpUGBC5Idrfort8iYIFGyvLtFaWWbt8kStRgDAlpYkRjNlZJtQUdtiiUiqy1ahTKddoN3s4poPWfVRGXMswDUHFEew+uAdhhtx45/s8dXKKX/uXv8pmq8Mf/sVzvHl+kUZpBGHYNFZuU5ycpbp7L2ion30DlB+XJ7XCNHJcDENRl85wEuntXlC+wTfflqj1EMaRPjhL0+q6dDperPu1Juo1Cd0Ohh0b1uJojakTD9Bpu0RRRM/r0ul0CcOA0PeJohDP7aI11MYnqFSrmFIShSFSSqIgQAchfrBJb8vCqJQxpaCxvoZplgjDCK/bZuKh9/OpR38J+eYab17+FtOzs3g9lyDwKdsVKnYVL+pgWxYCjW3bSRRvUl++xrVrV9g3O8rj99xL1Fnnb/7+La5eXWS0aLK54eOrkMrUNGa5zOy9D+C129TPvQPaR2lBEARJk8ig72EQmerMWuzEzZMk43Sfy4Ht+n6n/8JI0+q4NNseoRp0kAsh0aFiM7zDA+9/mtU7K3TqyzgVyWP7x2k0LV559yZEIYf3TjM/VeXbL1/E91wAHKdA6AeYhoHvBajAJ3BdWpsbhF6PYrHI7n2HuHXlKmhBtTSDedti17KmLjocPHwQHXrUqlPUV1aoWPECoAJsyyKKIqqVMjp02draonFnldroKD/z4ROYRHzlm6/zrR9dZGG6ipAWYtXF0VBfvgBaU79yKWYECD3QcdOJ6wVEYQzDHzCqqJyg9VATeLanTG6jahkGWO9A9xUpRbvj0ez6RP3eJ+LeARVGPPHE0xwa3YfR7KFcH6/b5Y3T1zh76TY6DBBCc2t5gzcvLBH4Lm63R+AHVMoVer0epmkhdUTk9ZBC0Ot0cdsdWlsNwjBkcmYKrUIsYWG2tvjGd76IqHpUrSq2LrEwfpCKHmFudAGpDCqjJaIgJAojJsdGCXyPVqeH23M5NF0g6jR4/d0rfPulizgyRIYugd+j2V4FCXvmTmCYEt1tELbW0Soiac6h2wvwgzCWg96+w8WQih9mfDHF3dg8hjvTM/wLkdJ0eh4dNyDqN/1hEHkh8/uOMDuynztXbzFZnWZjaw03kIR+SK/dxpCCKIRO5NPsuAgRg3gbjS2K5QpBcItiuYRjx3Vlwy7gdVtElo1lS1zXxXGKHL73PoQSFE2bPbsW6LZ7WJg8ef/7uPT2VRrlafbtnuf1ay8yMTXOjatXsGybWsnhereL1gqDiDcvLvHWpdtxLduQGAK6nQ4bgU3BtlnbXGT/7DFqpUnWNhcxTSvpP4tPQNcN8LyQSPEehGV3zzCYGdDvUOpCpwAjnbXoGqJI4fohPS/IIKBBGgYLe09w6eJF/IZHpVqiNjJBWDbZPzZNt90k0jqBr8f9V0opPNdja3OL2tgYxWKJMAgwbRs7jHC9Ho5ToLm5RuiP4BSLCASNMMTEoFArsd5sUhaCeyYOs3GrQa/t8dQjT3L++nmm9tewTM3G+hp79uzB6zTYbHXRwqBQrmLZDoZp9BuXEkCVJPLDpOAk8NwWItvcmwhLKUXPC/D8MO7+3yGhoHdyjPTA5kqxnUswwzQyBDtJ/iml8Xyfnh+lnYlRpCiWqzjlGuuNZXpBmyhSTE7tIXS7cYO1lBQLNpVygZFKidGRMtVKkVLRRghNs7HJzOwuvJ6LQFAsFXEMSRgGFEslup0mrcYmrc0N3FYbQxq0e13qm3UazXXeuXSGd86d48NPPkLBtlg3F9k1N8Htm9exbYd7D85z7fp1eq6LaUC55FAp2lQKFuWCiWNJBDpugU1UQVx4MvJg5cToRgp6XkAv8Qb1e9D17bwiiRtKts+432KpdcL2kd388bsjHa+864coBVKCVgrbKdLqNAkjDzfssm/qMPX2Kuu3L8OuewiCkF1TVQq2mdAHaDzPoyECbHuSO6ubAFRHR2k1G5TLFaqjVdqdDn4UUBufwO12CLweOtIEXohtlXGMApHVZWLvMR685yhXb93gunuBPfdMcvHsuywu3eRjT30Y3HVWN5sIFKOVIpVKgWLBwTQkliHouj4r9RaObSLwQWksLGZr+3G9DvXmnbTDUou4/uR6IT3PJ8q0oOZKtP+VPJuZX9VMI0bGpYoBvzoFffVVkBdEaU+ukBZer4unfVrdNhPjU6iC4uaFM7G6SaB5l2+ux43UGsxCiZGJCXYdP05VFeHSWS6+/UNmZubxXZdut0OxXKZWq+F5Hl23S7lSxbScpCBu4lhlRsvjjFUmwNK8eukliuOSud1jLF2/xOLlMzz1vgd47PAYf/LlF+h6AVttFzeEVi/CNIxBbt6QcfRsSSSaMApwjBJ7Jo/Q9VpcWvoxoXJTeSmt8YIoVkGRyrS8Zvss87tfD+XazH7hWA9Dp7UesBHm6CJj3RcEIUEY8zsoCYYh6DS2UNpn173HURsdLl1+h1s3LlCuVHB7nTgyrYyy6/B+jj70ENWZGRASY6vH6sVbbIkxbGuctdU7TM/Os15fodtqoaKIcrlMpVzB832C0EUYZoxEIMALGrRcD+mUmZkbxzYE77zxCpvLN/iJjz/Bzz/9KL//B1/g1uoWrXaPomNjWia2ZWAlC9AnA1FaUS0YWELhKkUoXF45/22iyEfpIHG5Y5kpIAgjul6YdIK+RzY5yzuXyXua26vFQ6ytw4FYsophFKWNeFJrlAqRpsONt37MU7/+LxGR5MprL3LonocpFQvMHjjAhDSpzc8zf/Qg1VqFVqdHc3WLGaPA8vV1vPUWteocG62Q1eVFxiamcS2bdrNB6PsUy2XK5TIjjpNQJZjYVkyVUCwVkUJw8+pV7txeROqQn/upD/ELn3mMZ77297xx7hYrm62YB8IwMKXESMqrggGEWWjFZMWhYAkanYhIKJYbl+M+Zx13veiEh0hr8MOInhugkp4AkXTs55EiWZKpoROQEr/qbXmHlEMh5cHRg/qmimI3TCuFFgKlQ4Sw6bY2OfPS8xx730eYndyHOXMIQ0mKoohdMQhczdlX36bV7VEYH2Wr2ebE3v0UaxXMxQJTI5NEBNTXfW7fusbk1Cyz8wu0m006rSatZgPbtigWiliWjSFl7En5HkHgU3QKHD64n8dPHqJmtPhf/u0fcObaGhdub6G1xLbiBbAMAyPp+kypSeO8LjPjJYq2JFIRZkLF1mfVyvKBAviBopMsgM4qHZGwdGmd2dPDzbp6oIK2QeGGeJXRg5ySUoowCmOunUQXCqUgitXAys3LTBw7jnLbtG4v0dlqMV+bwpqqMDI7ybUL74CU1HbPMzozSbO5zuH7D9JZuoMjCmy0NyiVp7GcIhsbdVrNBrXxCaYqFZSKCHwPFUX4vocUAtOyqNVqTE2MMzc1Rkn4vP7KC1y+eZtm16fj+cxMVBEI6g0vZkERoIVKn032O6lE7I7qpOVK9ztetE5Oicpp9yhS9NxgQLGQrTAOlcOy6r//vbmNXlpnKCtzLMeZbnetCMMwQSaTshAqFcXQxG6TzuYaFGxCNM3OOtPVUdqLtzCqJZQShJFiY3kNa7RKq9Vl99Qs1akJbpy/yq7pfdSUS4+Aev0WW2vXWbxxhXJlhEq1SrFQxC47WIkeNw2J0CGtjTu8euUszVYLP1T4fkSoIhzLotMNuP/wDGOjPrfXu5QLBgU7gdGHKmVTURI2mx16XjDg+tExZ5HO0e3GqiuMFN2kTWlgePXOXI5DpIJpg4bOd1DGq5nwYaJ1rlFD65hFRCUBVZZET+gIFXqI0Gbl4ln2PvR+PMehUKrQ6LUoCpP1O3ewKzU2bl7F9MpE1xapTk+y0W2x9979lJ0iQml8Qi7fuYjvNui1NlFK02416XbaCUNXHLn2A5n4VMa8P2EYe2eGYWBbJgqJFwnevlJnYWaUo7vHmBwtsndmBNOQLK01WW+6dFyflfUWza5HLwnEUCBUhtVC5BmDIw1eqBNfPGNsh30hnafo0XnWRJ1rWtZZymIVc6mR4YSWid5NGQX7ulEDoY/yPTauX8F2Chw6/gi1YoWt24tobRE1Oyzct48wcDGqZUZ3TbHv+GGq5RK2tJjya1w+/S5nL7zJjRvnUFGEaVooIeOSYxihdThUb0143RKDahgGZnIypDRwLAvDiCHtS/U2dVNwe22Ls1eXYxknJH5SxiiPrht7eFLphJhP7xhExTRm4IYKQxq5hu6Uki5Lsk4uUZppUUrpWhgQkvYNsB7ADlP3VEokgjAIMaQkjKKUhEJEEdrrgFlg8a3X6K2tcHD+Hg5NH8S0ixQny+gRm/JDDyFKNiOTVYQhaW+usXrtItffeZPGxio6Cji6dwoviBBAGET4QUAQ+IRhFGNC+y1SCUbTMAwsQ2KaBpYpsU2T8dFS2kwiZAwiMKSI0w7976XEMqDd9VhabRCEESqKqdG2J8f6XHMaxzIIlULp+BpaDdLPOsscmEs/5Ei4BwuQIfVL+PIHrE46ITHtewBaawrFIp7rYdkWQTeIGcOJ68KEIaguhmGxdu0CmzcvcmDPYWRkYi+VcaUiJESYgijwiIKA1nqdyOshhMCyLCxTMj5a5cbyWuzaRRGRipJmjAHRXnrfAoSIMKRM2LYkhpCMlB2u39lMehd0gmZIyAAl8evkwO+Ivao41hG5fH5eiFppioUCnhfg2A5RpO6SPd4JHDr4ag7/VvcZrVL9L/IsusRNEdMzs1y7cgWrz4+QnJa4uVkgophYzzIlURjR7NbRWuFu9tCRGjS3SYk0DBzTRJSLyYmLk2Ddnp9CcYQUGMjkpCUEf9JISTtTukmZMLskr233/FQnS/I0PjEj44DuXgClgkXHDfGCENsyM5GrSk9D/x7K5RJRFDEyUsXzg9Rl31H+Gdc+y0mdwwX11Y4Qg4RcStWrB1QsYRhRHR3lyLGjvPLKy8NjBAa+QMLYobViZWWNibExiqXKIDLUOkfymbp+iYFfWm0kPVgCIYyksK2T4Rvx3UiZpYPRqZqM71vR7HoUbCve/cSFdCFiVRQv1sCWSCFouwHnbm5iSJHpcM/x3icOgIFpGBzavxvLdmLqMqFzPKUJR2ye03SIHcxEZ6i6hinWFWhjCAGdrJyXQP4+8PgTfOMbz6KUolCIaVtUhpZLJTtGac3K2tpgwobO8vFkGdVFjnM6RxjFgEZHpNxCIlWLOZpirVLr14eTD9gL9YDarJ9cS97nhVFiS4whyn2NIQWmlLi9HqZp8sknT+H6AZ2et50ZV/c56FRWgNsOiNRZcushltn8NA+dHj/f9zEtk4sXL1IoFvmd3/2fOH78eMz94Lr4vp/ECWFMCamixHiL1H3NEjlleYVyR3TgF8cqR0VoFaGikCgKiaKAwPdiNEUQEPg+QRDE/8KQIIgThjGTosILY15RP1B4gcIPNL6v8XxFECj8UGPKuDYQc8UpooRHNAx8fNfFUC6P3rePf/c//yam7vH2mUs4jpWoIJky8qa9c4IdaNkGiWqTLHfENhbdGN8+YAyPXVDXdfG9GOD06iuvcPTYcf79f/gPPPfcD3nuuR9w9cpVWu0WYRDmGHG3EdJn6Y6NODdjiLjpzZQi9mgMgWGImLLSNLBNiWUamIaIcUnEcPiYpDWhrAxjNzJUMY1lGMaLECa0yUol7a2KBFQwzGFKjtHEtiQToyWOH5jlJz/yMB//6Ad47rsv8NyLbzIyNYfvh/RcL2GV17luoZ0AWln0nJktwGQHGoi+mkg7IPt8opJut0Or2cR2HEzD4PXXX2dm1y7uu/8BKqNj3FlapL62RqsV9wjEmkOm+pNkIfvxhJQCyzQxpMAxJLYlsQ2BbRkUHYuibVK0DcpFi0rBolp2KBYcnIKDlILA93HdgHbXpdPz6XgB7a6H64W4XkDP8/GDkFCDF4SJG6vxPT/hC4pbrmIKynhB+pSBRceiVnGYqpVZmB5h/8wI5197hZdfO41hWRQch1a7TafTxbTsITd0oHq21Yv1NjdUZ2jKdL5hLw0qYqMUBiGrKyuMjo4ShgG9Xpe1tTqmabF8Z5m1lRVWV1bY3Nqg1WolQh5Q1RiGkaS0A6rVSpxV9AIKxQKmGdPaOE5cew2DECk0lXIJtMI2DaIwoODY6Y4LI0W72yNMVFukNKZlpbZCSEEYBDRbLQxpxPTEfsDE2ChSKjrNrQTyZxGEYewEJHXfkZKN33UIei1Ur0XVDPD9kK2OhxdGVMolVlbX8IIA23ZyKYc85mq7mk8qYhn822Crp5Y/9YhU0j2f7N6bN6/zyCOPIaSg2diiXl9j1+wubNvEME0M08AwYvrf9EQR++e+73PowF4eevB+nv3771AoOHz0Q4/z0qs/Zn1zi5/85EeZn5nAKRZ598wlFuZmee2NN6lUKjx4/z3cWV5j/955LNPirXfOsryywtOf+AQ914s5TS2Dl179MafPXeazT3+cVrvD3r17ePX1N2g3G0yM1ViYm2VsbATbgKC1RhhG/NWz30VjJEyPOu16kVJiyvi5lIbbaw3qjQ4aQang8OPTF+JIeJhXKNU8eeHrTLQsB3pJbKvWaJ1ptWSQXrVtm9u3b9NqNymXK7SaTdZWVuh02jtVQVPy00jF5Ec9t8dTT76fX/zHn2b3/Cy+5/H0T3wEIcHzfWxDs39hmpmxEU4c3k2rsU6n06ZowYlDe3jo3kN0ttYJek2qlSKLS0v8/Te/SbVoYRuaZ599lqtXr/PIwyc5emgvRw/t4bGH7+PovlkqRYuRSonjR/aio4Aw8Dhw6DBaGvRcP+GSDtKATyW8p1HCDNDp+dyuN9lsdymVSjRaLRbvrGI7VsbJGWSQt1XJMjZCxAugcy9SOeYrnVkEMYiohSQIQ86dO8torYbruqyvrVKvrw1iBplwOydBi1Jx+qDn9pjbNcPCrhn+0x9/gU//xMdpNpugFb7vY9sWkR+7eVHoc/HiBQ4fOsDs9CTXl1bx/YClxUVmZ2cYGRnBMgSNdpczl2+xvLrK0p07nL68yEazyac+8gEO7FvgpRdf4Ny589RqY3Q6Pb7yV18jUppdszNYts3o1Dx/9pdfI8RIUh0xD5BWKu197oOp1hsdltebtN2A0WqVd89fJogUsu8BiR04NIYLXnpbUT5LCTzIA2WHz2S7b7QGx3G4dfMGtdoYpWKJtbU1lpYW2TU3n6LkGKI2MEzo9nrcN3Mcp1hhbmEvxVKZUsnh9IUr+J5Hu9VhvdHlzNlzuJ6PEJJXX38Dz3P59Cc+hNJw7fo1CsUiruty/tKVmJ6+47Kyuo4APNfDlIIvfvEvefjBk3zt69/j+Il72KyvEPguo7VRzr77FpPT0/h+wLe+/rfs3r2bcxevY9tmTByIQJs614weRZo79RbL6w2cQpGtZotriysUCsXUhmqdNbw6T96dD4njLhuht2MRtVJgyG0vzvcQx0y2ly6cZ//+g3Q7bW4vLlKtVmMm2bSxVSRqKI4FVBhx8vBuvvLlv+TVN97lN3/5s5y69xCttVuxLx+EEHQoWBpbwCuXLvDQ/fexvLzMl7781zx+6gQXLlzmviP76GzVGbEjPnD/IUYrDsd31yjaMPNzH2Bptcnlm2tYQYPqyCiGu87m2jLNxhZTYxWCdh27ZlE1JS1vCxn14jkEXohCYZlGkjMiBfT2vIDFlU0a3QDTcjhz6RbSMLdROughrRLHeAPWJp2h9jHMYvX3cvMDMgznYmiMSHbUSBxYGXh+3I1YKsV5kWIhrs+6rouX9AqHYUiQkLlKKamv3ObMxetstV0Wb91ktb7B+QuX2Wq5IMDWLqZyee6Vd9m7a5zTZy7wwpuXqFVLjBc105NjPPPt59k3XaKx1eTm0gpFI+TWjeu01lcpmorri6usb7YomwHvXl7h0GyZb3z/Na4t1jl5aIaJqoURtjG0SxgF+F7IlVvrqeAsS1K0TUqOTalgUy7YtDo9bi5v0PMjri2u0vbCeIZBhn5Z6+25NxIm98FYsEFOSRRqczkrkU7A69PIS5nHOiZst2k2Eo3v+xRsi13zC+zds4/du3cThAEbG+s0m03arRadThffjymDPS/AcWws08D1g5Sj1LEthICe68fY+2KRXrdHbXQUxzbp9Xp4fhCnCmybVqOJaVmMVqt4nocUml63g2GYjFQquG4Hz/OZmppkrV6Pd7UUdNpdtFIYSZoliGKS75JjAxrbiYFao5UC1VKBWqWIY0pu17e4fmedK4t12l4YN3rE5Eox62LGy0nHbiYg0jSzPzQ0zswN40xLcCItImsVV8BSo6z0YFGSq1p2HIrfvHGd0PcxTIO5uTkq5TKe6+JbFr5pEoZxmsCxDLRWBIHGSlRdfCmF5/kcOrCfuV2z3LmzzMpqnZMnDrO4dIfZmUnanS6VcokTRw7x0qtv4PkeJ44c5M7KGrZppIWSguPgeR5KKSzLpFIucPXqdSzTpFCwU6xTvy7bTwCaloFlCgpO3HhRLjoUHZPVjSYXbqxwdWmdINLpzofsRD61TRXF/rvIDYzIFsGSE5BnP4vJuzPMH3KY4FqkMYFWA8KmKAqJAp9KpcLho8c4cOAgWmu2NjfZ2mrQbrfodjsEQZCfNZZhSVdaM1KpUHBsXNel53pUykVc16PgWBQLDp4XUButsrxSJ4wixkbLdHseACPlIt1uj0qlhO8H9FyXarlIz/Vot7sJX3/Gu0vnD4NlGZSKFrVqkYnRMiNJevzq4grvXr7NRrMbjzYxzZR7Wqbs62q7C5/Z7Vrp7TMSAFFIJ2qLPLtuOrAnO0csD2SXSR1UD/0LAy/G4lerzM7MMjpaw7AsVBTheR6u6xKEYVpvSIn+JDFPZ9zamFSqZNwQbRkIrZCoOL2MpmCbGIZMuvbjtIabAIaDKEqHRgShSgXeh5EPJmkMUHEFJ059OJaJ7wfUN1vcWtlgs9WLgzHbimcoSJmkVgZaIz+oNcsxms+CpvPM+gvgjO3SQmcncmWY1EVCY693GECQFjdELmjTmexlEAREQTwKyrZtTMtKoIAyz+ee69QXecrkJCcvMmnouA6QfL4UaUoiru2KdCOoDC6nX5/I0kyJIeaS/sQMLwhjzL8mxhBZZs6tjqn+xY4zythx5+u7wEQ1oj9TXmSYcPqzutIeMymGxhvK7dzSubA7E5JnRlSpxGjnFjTP9biNMoecyRqq6Ont1adBVUrsgEgeGj6sB4gFMrPMYrCWzIxFzNBxDm26POxkyP1UQyiJoc4X0S/IDGASItfXlCIelB4sQnLB7HCd3GhDPZTLEyKuE8sYwpgfVy5SfM1OPZ1CcPfhCndjwRM7BJ+5TLzeDjr7rzRRDIbLisyp+f8jfJ2boJsHxuksc+5wV7fe1vWXTcYxNKgse/RE6pLpDHuvGJ4hPvSAQ+NtxfZZ9lke5ruxKGTGag8EPMRIq3c4EXq4eJ7ts8vVMzLNeFkUnFb5RKYaVOi292bn0xNmHsCrciVBnZuDkqyqGHpgLXI0lzpxu/pco4N7lcmAjAzrrBhQd+Uaw4c7mvXOMz5z6i8dADRQKSI7772vYhT5QdBiMEk1TSWI/HNnvZp092uRHX41GM+VTT/sNM25Pyq3P9A5hx4S+UkXIivjdNIQyaQ1UkCW6PMlZ8dL6QHxd/boD2rCOrfVdXb6NSJzuvrIWMHOrSaJ6yAyIb4YthcZfJPOjhwfPkZ6+8nQ2bFbGZ7tnMoRGQrnndSaTl1VoXds0NB5pqcsg1ZmVdOHSxrS+s5MdgRVbkcqnSP8G7hkOqX02t7H3x8fqxOiKL0Dy8gwn5HOkYhn08G5hmnB9lHjqSFW25uytM7kwTKjzvVwHZ3clKhtWj2jpoZNmZltHNPZilhmrnsOmScSqHpf7WXp7dHbptbHakunwdZwR86ONeNMb+cAlqPztWs97D3pPNMC227lLnn5nUC0+RJizr/PgRhEamwRO5INZOSys8Ng5nQyw+lSlel01XmQUR8vH+nc8GbdB7SKlMg+fWCREVpWMCppfkDkyPeHuPiHhDTETJJzrHZuUHlPYeQFzA6FqSzmXKRT/HY8bdmumGwNQGwngxjQ12dxKGI4Db3dLuRmgimdUByLzO4ekJWKbbteJ+M88ogLoXWOkXdA8TXE3HsXSqlt3+i79GoNQ3A0d+0vGk4tp6c6xwPxXkRXekjLip2oi8XOVAb9rkmdp7TcidIelZnpnustGFhxsWPfVGb0IsOnQ+8gXLGNCEO/pwB22ph6yNW8++uGxnGSIljE9iEZOgfA0ju3SYpBBiEe4nMXvTUIkoaw1oN+nowWEHkDmk0vMOxKvSchWqZB/C5B0Q4dPLkn09uDjZ2ErN9rkRjA7VPDq/QOtyG2UwzovI0YmmS47cnN4b2c0cBss8BJm07asCGyO1Hs0NCXUWE7EtOJfLkzA6bX2ZbNbZQJ79GJmGrQ4WaJ9+JkENsQa2TwPTrKeoZ3OzCZXS/eg35vKKf2/wFJPXXhiKTkUAAAAABJRU5ErkJggg=="
    function StudioIcon({ size = 18 }) {
      return h("img", {
        src: STUDIO_ICON,
        width: size,
        height: size,
        alt: "",
        "aria-hidden": true,
        style: { display: "block", width: size, height: size, objectFit: "contain", borderRadius: "4px" },
      })
    }

    // ----------------------------------------------------------------- CSS ----
    const CSS = `
.fs-root{display:flex;flex:1 1 auto;flex-direction:column;height:100%;min-height:0;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:14px;line-height:1.6}
.fs-header{flex:none;padding:calc(20px + var(--dsh-frame-top-clearance, 0px)) clamp(20px,4vw,40px) 0;border-bottom:.5px solid var(--dsw-alias-border-l4)}
.fs-header-top{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap}
.fs-title-block{min-width:0}
.fs-title{margin:0;font-size:20px;line-height:28px;font-weight:500}
.fs-sub{margin:2px 0 0;color:var(--dsw-alias-label-tertiary);font-size:12px;overflow-wrap:anywhere}
.fs-head-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.fs-version-badge{display:inline-flex;align-items:center;padding:4px 8px;border-radius:6px;font-size:11px;line-height:1.2;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-tertiary);border:.5px solid var(--dsw-alias-border-l3)}
.fs-version-badge[data-pending=true]{color:var(--dsw-alias-state-business-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent)}
.fs-update-btn{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent);color:var(--dsw-alias-state-business-primary);font-weight:500}
.fs-modal-backdrop{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:99999;padding:16px}
.fs-modal{background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base));border:.5px solid var(--dsw-alias-border-l2);border-radius:12px;padding:20px;max-width:420px;width:100%;box-shadow:0 8px 32px rgba(0,0,0,.35)}
.fs-modal-title{margin:0 0 10px;font-size:16px;font-weight:500;color:var(--dsw-alias-label-primary)}
.fs-modal-prompt{margin:0 0 20px;font-size:13px;line-height:1.6;color:var(--dsw-alias-label-secondary);white-space:pre-wrap}
.fs-modal-actions{display:flex;gap:10px;justify-content:flex-end}
.fs-project-switch{max-width:240px}
.fs-choice{height:32px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l3);border-radius:16px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.fs-choice[data-active="true"]{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}
.fs-tabbar{display:flex;align-items:center;gap:6px;margin:14px 0 0;padding-bottom:10px;min-width:0}
.fs-tabs{flex:1;min-width:0;display:flex;align-items:center;gap:4px;overflow-x:auto;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l3) transparent;margin:0;padding:0 0 4px}
.fs-tabs::-webkit-scrollbar{display:block;height:6px}
.fs-tabs::-webkit-scrollbar-track{background:transparent}
.fs-tabs::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-l3);border-radius:999px}
.fs-tab-group{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary);padding:0 4px;margin-left:6px;border-left:.5px solid var(--dsw-alias-border-l4)}
.fs-tab-group:first-child{border-left:0;margin-left:0}
.fs-tabbar-actions{flex:none;display:flex;gap:2px}
.fs-tabscroll{width:28px;height:28px;padding:0;border:.5px solid var(--dsw-alias-border-l4);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:16px;line-height:1;cursor:pointer}
.fs-tabscroll:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.fs-tab{flex:none;height:30px;padding:0 12px;border:0;border-radius:15px;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:13px;cursor:pointer;display:inline-flex;align-items:center;gap:4px}
.fs-tab-optional{font-size:9px;line-height:1;padding:2px 4px;border:.5px solid var(--dsw-alias-border-l4);border-radius:6px;color:var(--dsw-alias-label-tertiary)}
.fs-tab:hover{background:var(--dsw-alias-interactive-bg-hover)}
.fs-tab[aria-selected=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.fs-body{flex:1;min-height:0;overflow:auto;scrollbar-gutter:stable;padding:20px clamp(20px,4vw,40px) 40px}
.fs-wrap{max-width:1080px;margin:0 auto;display:grid;gap:16px}
.fs-card{border:.5px solid var(--dsw-alias-border-l3);border-radius:16px;padding:16px;background:var(--dsw-alias-bg-base);min-width:0}
.fs-card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.fs-card-title{margin:0;font-size:14px;font-weight:500}
.fs-card-sub{margin:-6px 0 12px;color:var(--dsw-alias-label-tertiary);font-size:12px}
.fs-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
.fs-proj{display:flex;flex-direction:column;gap:6px;align-items:flex-start;text-align:left;padding:12px;border:.5px solid var(--dsw-alias-border-l3);border-radius:12px;background:transparent;color:inherit;font:inherit;cursor:pointer;min-width:0}
.fs-proj:hover{background:var(--dsw-alias-interactive-bg-hover)}
.fs-proj[data-active=true]{border-color:var(--dsw-alias-state-business-primary)}
.fs-proj strong{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fs-col{display:flex;flex-direction:column;gap:8px;min-width:0}
.fs-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.fs-row-between{justify-content:space-between}
.fs-row-end{justify-content:flex-end}
.fs-form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;align-items:end}
.fs-inset{margin-top:12px;padding-top:12px;border-top:.5px solid var(--dsw-alias-border-l4)}
.fs-label{display:flex;flex-direction:column;gap:6px;font-size:12px;color:var(--dsw-alias-label-tertiary);min-width:0}
.fs-hint{font-size:12px;color:var(--dsw-alias-label-caption)}
.fs-muted{color:var(--dsw-alias-label-tertiary);font-size:12px}
.fs-error{color:var(--dsw-alias-state-error-primary);font-size:12px;margin:0;overflow-wrap:anywhere}
.fs-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}
.fs-path{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;overflow-wrap:anywhere;word-break:break-all}
.fs-code-inline{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;padding:1px 5px;border-radius:4px;background:var(--dsw-alias-bg-layer-1)}
.fs-badge{display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 8px;border-radius:10px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:20px;white-space:nowrap}
.fs-badge[data-tone=ok]{color:var(--dsw-alias-state-business-primary);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 14%,transparent)}
.fs-badge[data-tone=error]{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 14%,transparent)}
.fs-badge[data-tone=warn]{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l2)}
.fs-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l3);border-radius:15px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer;white-space:nowrap}
.fs-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.fs-btn:disabled{color:var(--dsw-alias-label-caption);cursor:default}
.fs-btn.primary{background:var(--dsw-alias-state-business-primary);border-color:transparent;color:var(--dsw-alias-label-primary-foreground)}
.fs-btn.primary:hover:not(:disabled){background:var(--dsw-alias-state-business-primary);filter:brightness(1.06)}
.fs-btn.danger{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 40%,transparent)}
.fs-btn.sm{height:26px;padding:0 10px;font-size:12px}
.fs-input,.fs-select,.fs-textarea{box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l3);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;padding:6px 10px;min-width:0;max-width:100%}
.fs-input{height:32px}
.fs-select{height:32px}
.fs-multi{height:auto;min-height:34px}
.fs-textarea{width:100%;resize:vertical;line-height:1.6}
.fs-input:focus,.fs-select:focus,.fs-textarea:focus{outline:none;border-color:var(--dsw-alias-state-business-primary)}
.fs-grow{flex:1;min-width:120px}
.fs-table{width:100%;border-collapse:collapse;font-size:13px}
.fs-table th{text-align:left;font-weight:500;color:var(--dsw-alias-label-tertiary);font-size:12px;padding:6px 8px;border-bottom:.5px solid var(--dsw-alias-border-l3);white-space:nowrap}
.fs-table td{padding:6px 8px;border-bottom:.5px solid var(--dsw-alias-border-l4);vertical-align:top}
.fs-table tr:last-child td{border-bottom:0}
.fs-cell-text{max-width:340px}
.fs-scroll{overflow:auto;max-height:420px}
.fs-pre{margin:0;padding:10px;border-radius:8px;background:var(--dsw-alias-bg-layer-1);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;max-height:320px;overflow:auto}
.fs-code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
.fs-notice{display:flex;align-items:flex-start;gap:8px;padding:10px 12px;border-radius:10px;background:var(--dsw-specific-sidebar-fill);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.6;margin-bottom:16px}
.fs-notice[data-kind=error]{color:var(--dsw-alias-state-error-primary);border:.5px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,transparent)}
.fs-notice[data-kind=ok]{color:var(--dsw-alias-state-business-primary)}
.fs-notice-text{flex:1;overflow-wrap:anywhere}
.fs-notice-close{border:0;background:transparent;color:inherit;font-size:16px;line-height:1;cursor:pointer;padding:0 2px}
.fs-empty{padding:32px 16px;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:13px}
.fs-loading{display:flex;align-items:center;justify-content:center;gap:8px;min-height:160px}
.fs-spinner{width:14px;height:14px;border-radius:50%;border:1.5px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-state-business-primary);animation:fs-spin 1s linear infinite;display:inline-block}
@keyframes fs-spin{to{transform:rotate(360deg)}}
.fs-stages{display:flex;gap:6px;flex-wrap:wrap}
.fs-stage{display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:12px;border:.5px solid var(--dsw-alias-border-l3);font-size:12px;color:var(--dsw-alias-label-tertiary)}
.fs-stage[data-state=done]{color:var(--dsw-alias-label-secondary);border-color:var(--dsw-alias-border-l2)}
.fs-stage[data-state=current]{color:var(--dsw-alias-label-primary-foreground);background:var(--dsw-alias-state-business-primary);border-color:transparent}
.fs-flowstrip{display:flex;flex-wrap:wrap;align-items:center;gap:3px 7px;padding:8px 0 0;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.fs-flowstrip strong{font-weight:500;color:var(--dsw-alias-label-secondary)}
.fs-flowstep{white-space:nowrap}
.fs-flowstep[data-done=true]{color:var(--dsw-alias-state-business-primary)}
.fs-flowstep[data-current=true]{color:var(--dsw-alias-label-primary);font-weight:500}
.fs-flowstep[data-optional=true]{color:var(--dsw-alias-label-tertiary)}
.fs-flowstrip-sep{color:var(--dsw-alias-border-l4)}
.fs-pipeline{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}
.fs-pipeline-step{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l3);border-radius:12px;background:transparent;color:inherit;font:inherit;text-align:left;min-width:0}
.fs-pipeline-step[data-state=current]{border-color:var(--dsw-alias-state-business-primary)}
.fs-pipeline-step[data-state=done]{color:var(--dsw-alias-label-secondary)}
.fs-pipeline-index{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:10px;background:var(--dsw-alias-bg-layer-1);font-size:12px;color:var(--dsw-alias-label-tertiary)}
.fs-pipeline-step[data-state=current] .fs-pipeline-index{background:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary-foreground)}
.fs-pipeline-label{font-size:13px;font-weight:500}
.fs-pipeline-state{font-size:11px;color:var(--dsw-alias-label-tertiary)}
.fs-flow{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.fs-crew-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px}
.fs-crew-card{border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px;min-width:0}
.fs-crew-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
.fs-crew-head strong{font-size:13px;line-height:1.4}
.fs-crew-dept{font-size:11px;color:var(--dsw-alias-label-tertiary);line-height:1.5}
.fs-crew-chip{display:inline-flex;align-items:center;gap:4px;max-width:100%;padding:4px 8px;border-radius:8px;border:.5px solid var(--dsw-alias-border-l4);font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fs-crew-chip[data-state=LOCKED],.fs-crew-chip[data-state=APPROVED]{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-state-business-primary)}
.fs-crew-chip[data-state=REVISION_REQUIRED],.fs-crew-chip[data-state=PARSE_ERROR]{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.fs-subtabs{display:flex;flex-wrap:wrap;gap:6px;padding:4px 0;border-bottom:.5px solid var(--dsw-alias-border-l4)}
.fs-subtab{border:.5px solid var(--dsw-alias-border-l4);background:transparent;color:var(--dsw-alias-label-secondary);border-radius:8px;padding:5px 10px;font:inherit;font-size:12px;cursor:pointer}
.fs-subtab[data-active=true]{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-bg-l2)}
.fs-system-hero{display:flex;flex-wrap:wrap;gap:6px}
.fs-system-chip{border:.5px solid var(--dsw-alias-border-l4);background:transparent;color:var(--dsw-alias-label-secondary);border-radius:8px;padding:5px 9px;font:inherit;font-size:11px;cursor:pointer}
.fs-system-chip:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-business-primary)}
.fs-system-chip[data-state=done]{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-state-business-primary)}
.fs-system-chip[data-state=current]{border-color:var(--dsw-alias-state-warning-primary);color:var(--dsw-alias-state-warning-primary)}
.fs-system-stages{display:flex;flex-direction:column;gap:10px}
.fs-system-stage{border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px}
.fs-system-stage[data-state=done]{border-left:3px solid var(--dsw-alias-state-business-primary)}
.fs-system-stage[data-state=current]{border-left:3px solid var(--dsw-alias-state-warning-primary)}
.fs-system-stage-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
.fs-system-stage-title{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap}
.fs-system-stage-title strong{font-size:13px}
.fs-system-no{font-family:var(--dsw-alias-font-mono);font-size:11px;color:var(--dsw-alias-label-tertiary);border:.5px solid var(--dsw-alias-border-l4);border-radius:6px;padding:1px 5px}
.fs-system-cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.fs-role-cols{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.fs-role-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px}
.fs-role-card{border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:6px;min-width:0}
.fs-role-card strong{font-size:12px}
.fs-contract-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.fs-soul-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:12px}
.fs-soul-card{border:.5px solid var(--dsw-alias-border-l4);border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0;background:var(--dsw-alias-bg-l1)}
.fs-soul-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
.fs-soul-head h3{margin:2px 0 2px;font-size:14px}
.fs-soul-id{font-family:var(--dsw-alias-font-mono);font-size:11px;color:var(--dsw-alias-label-tertiary);border:.5px solid var(--dsw-alias-border-l4);border-radius:6px;padding:1px 5px}
.fs-soul-quote{margin:0;padding:10px 12px;border-left:3px solid var(--dsw-alias-state-business-primary);background:var(--dsw-alias-bg-l2);border-radius:0 8px 8px 0;font-size:14px;line-height:1.6;font-weight:600;color:var(--dsw-alias-label-primary)}
.fs-soul-quote.small{font-size:12px;padding:6px 10px;font-weight:500}
.fs-soul-section{display:flex;flex-direction:column;gap:3px}
.fs-soul-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.fs-soul-contract{border-top:.5px dashed var(--dsw-alias-border-l4);padding-top:8px;display:flex;flex-direction:column;gap:3px}
.fs-soul-contract p{margin:0;font-size:11px;line-height:1.6;word-break:break-word}
.fs-cap-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:12px}
.fs-stage-cap{border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px;min-width:0}
.fs-doc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px}
.fs-doc-block{border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:6px;min-width:0}
.fs-lang-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
@media (max-width:900px){.fs-system-cols,.fs-role-cols,.fs-contract-grid,.fs-soul-two{grid-template-columns:1fr}.fs-soul-grid{grid-template-columns:1fr}}
.fs-stats{display:flex;flex-wrap:wrap;gap:20px;padding:4px 0}
.fs-progress{height:6px;border-radius:999px;background:var(--dsw-alias-bg-layer-1);overflow:hidden;border:.5px solid var(--dsw-alias-border-l4)}
.fs-progress>span{display:block;height:100%;background:var(--dsw-alias-state-business-primary);transition:width .25s ease}
.fs-stat{display:flex;flex-direction:column;gap:2px;min-width:64px}
.fs-stat-value{font-size:18px;line-height:24px;font-weight:500}
.fs-stat-label{font-size:12px;color:var(--dsw-alias-label-tertiary)}
.fs-section-label{font-size:12px;color:var(--dsw-alias-label-tertiary);margin-top:4px}
.fs-item{border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:4px;min-width:0}
.fs-item-text{margin:0;color:var(--dsw-alias-label-secondary);font-size:13px;overflow-wrap:anywhere}
.fs-project-name{margin:0;font-size:16px;line-height:24px;font-weight:500;overflow-wrap:anywhere}
.fs-report,.fs-shot,.fs-review{border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:10px;min-width:0}
.fs-media{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px}
.fs-media-item{display:block;width:100%;border-radius:10px;border:.5px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-bg-layer-1);min-height:40px}
img.fs-media-item{object-fit:cover;aspect-ratio:16/9}
.fs-link{color:var(--dsw-alias-state-business-primary);font-size:12px;overflow-wrap:anywhere}
.fs-check-list{display:flex;flex-direction:column;gap:4px;max-height:220px;overflow:auto;border:.5px solid var(--dsw-alias-border-l4);border-radius:10px;padding:8px}
.fs-check{display:flex;align-items:flex-start;gap:8px;font-size:13px;cursor:pointer}
.fs-check input{margin-top:3px}
.fs-kv{display:flex;gap:8px;font-size:13px;align-items:center}
.fs-kv > span:first-child{min-width:96px;color:var(--dsw-alias-label-tertiary);font-size:12px}
.fs-bar{height:8px;border-radius:4px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.fs-bar > span{display:block;height:100%;background:var(--dsw-alias-state-business-primary)}
.fs-list{margin:4px 0 0;padding-left:18px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.fs-list li{overflow-wrap:anywhere}
.fs-footer{max-width:1080px;margin:8px auto 0;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;color:var(--dsw-alias-label-caption);font-size:12px}
.fs-root :focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
@media (max-width:720px){.fs-head-actions{width:100%}.fs-card{padding:14px}.fs-body{padding-bottom:32px}}
`

    // -------------------------------------------------------------- plugin ----
    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-ai-film-studio: workbench dictionaries")
      ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
        name: "sidebar.panellist",
        id: PANEL_ID,
        order: 2,
        label: () => t("panel"),
        locale: NS,
      }, StudioIcon))
      ctx.slots.inject("main", () => ctx.slots.register({
        name: "main",
        key: PANEL_ID,
        locale: NS,
        inject: () => ({ t }),
      }, StudioPage))
    }

    return { inject: ["slots", "locale"], apply }
  },
})
