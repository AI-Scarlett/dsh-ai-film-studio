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

    // ---------------------------------------------------------------- copy ---
    const zh = {
      panel: "影视工作室",
      title: "AI 影视工作室",
      subtitle: "项目 · 素材 · 分析 · 剧本 · 分镜 · 渲染 · 审核，一站可视化操作",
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
      "tab.analysis": "视频分析",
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
      "tab.render": "4 生成",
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
      "crew.statusRevision": "这不是系统报错，是审核结论：当前交付需要修改后才能进入渲染/回填。下面是具体问题和建议；如果只看到状态、没有具体问题，点「让 AI 补全问题清单」。",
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
      "pipeline.hint": "从任意一步开始都行；剧本审核通过后拆解，最终在分镜工坊生成提示词。",
      "pipeline.roles": "剧组岗位：01 编剧 → 02 剧本医生 → 03 人物关系 → 04 总导演 → 05 摄影 / 06 表演 → 07/08/09 美术 → 10 图像 / 11 视频 → 12 连续性监制",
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
      "projects.uploadHint": "文件会流式写入 GPU 服务器的 ingest 目录，完成后可直接提交分析。",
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

      "analysis.title": "视频分析与分镜回填",
      "analysis.reports": "分析报告",
      "analysis.empty": "还没有分析报告。先提交分析任务，或导入分析 JSON。",
      "analysis.import": "导入分析报告",
      "analysis.importHint": "粘贴分析文档 JSON，或选择一个 .json 文件。导入后会自动回填人物、场景和分镜镜头。",
      "analysis.importPlaceholder": "在此粘贴分析文档 JSON…",
      "analysis.chooseFile": "选择 JSON 文件",
      "analysis.importDo": "导入报告",
      "analysis.imported": "分析报告已导入",
      "analysis.invalidJson": "JSON 解析失败",
      "analysis.submit": "提交分析任务",
      "analysis.submitHint": "上传本地视频，或从已上传的视频素材中选择一条，交给 Qwen3-VL-4B 分析；任务完成后报告会自动回填到项目。",
      "analysis.uploadHint": "选择本地视频文件，上传到 GPU 服务器后自动提交分析。",
      "analysis.chooseVideo": "选择视频文件",
      "analysis.uploadDo": "上传并提交分析",
      "analysis.uploading": "上传中…",
      "analysis.pickExisting": "或从已上传的视频素材中选择",
      "analysis.noVideos": "这个项目还没有视频素材。直接在上面选择一个本地视频上传即可。",
      "analysis.uploaded": "视频已上传，分析任务已提交",
      "analysis.video": "视频素材",
      "analysis.submitted": "分析任务已提交",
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
      "extract.shotDurationHint": "控制单镜时长；对白多会延长到上限，放不下再拆镜，不删台词。",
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
      "ai.writerCreate": "01 首席编剧 · 从故事概要生成剧本",
      "ai.writerCreateHint": "给一段故事概要，AI 编剧按短剧六铁律写出可审核的第 1 集；生成后保存为剧本版本，再去剧本审核。",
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
      "workbench.redrew": "已重绘本镜",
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
      "workbench.gotoRender": "去生成页渲染",
      "workbench.autoLinked": "已载入与项目关联的分镜工坊记录",
      "workbench.autoSynced": "已自动带入当前项目的剧本和拆解",
      "workbench.filmProject": "影视项目",
      "workbench.storyboardProject": "分镜工坊项目",
      "workbench.promptCount": "生成 {count} 个镜头提示词",
      "workbench.stepGenerate": "1 生成提示词",
      "workbench.stepBackfill": "2 回填项目镜头",
      "workbench.stepRender": "3 渲染",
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
      "workbench.stageHelp.continuity": "连续性审核/回填；回填完成后去「生成」渲染。",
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
      "sb.noShots": "还没有可挑选的镜头，先去「分析」导入报告，或在「生成」里创建镜头。",

      "render.title": "镜头与渲染",
      "render.newShot": "新建镜头",
      "render.prompt": "提示词",
      "render.promptPlaceholder": "电影感，中景，未来指挥室…",
      "render.workflow": "工作流",
      "render.duration": "时长（秒）",
      "render.seed": "随机种子",
      "render.reference": "参考素材",
      "render.create": "只创建镜头",
      "render.createAndRender": "创建并渲染",
      "render.created": "镜头已创建",
      "render.queued": "渲染任务已提交",
      "render.shots": "镜头列表",
      "render.renders": "渲染记录",
      "render.render": "渲染",
      "render.rendering": "提交中…",
      "render.empty": "还没有镜头。",
      "render.refreshStatus": "刷新渲染状态",
      "render.statusRefreshed": "渲染状态已刷新",
      "render.task": "GPU 任务",
      "render.version": "版本 {version}",
      "render.noPreview": "渲染完成后，这里会显示生成结果。",
      "render.openFile": "打开文件",
      "render.references": "参考素材：{count} 个",
      "render.pickReference": "按住 Ctrl / Cmd 多选",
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
      "review.notesPlaceholder": "审核备注（可选）",
      "review.history": "审核历史",
      "review.empty": "没有需要审核的内容。",
      "review.approved": "已通过",
      "review.rejected": "已驳回",
      "review.target": "对象",
      "review.noNotes": "无备注",

      "overview.title": "系统 · 从项目到提示词",
      "overview.hint": "这是整条 AI 短剧生产线的说明书：每一步需要什么、能做什么、交付什么，以及 12 个岗位的职责、能力、输入输出和硬约束。",
      "overview.stages": "生产步骤",
      "overview.roles": "12 个岗位",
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
      "system.comfy": "ComfyUI 队列",
      "system.comfyVersion": "版本",
      "system.comfyRunning": "正在运行",
      "system.comfyPending": "排队",
      "system.comfyEmpty": "ComfyUI 队列为空",
      "system.comfyUnavailable": "读不到 ComfyUI 队列（检查 8188 端口或 comfyuiBaseUrl）",
      "system.comfyHint": "这里显示直接提交到 ComfyUI 的任务（例如手动跑的工作流）；下面的「GPU 队列」只列本工作台提交的任务。",
      "system.comfyBusy": "GPU 正被 ComfyUI 任务占用（不是本工作台任务）",
      "system.gpuName": "显卡",
      "system.memory": "显存",
      "system.utilization": "利用率",
      "system.temperature": "温度",
      "system.processes": "进程",
      "system.queue": "GPU 队列",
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
    }

    const en = {
      panel: "Film studio",
      title: "AI Film Studio",
      subtitle: "Projects, assets, analysis, screenplay, storyboard, renders and reviews in one visual workbench",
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
      "tab.analysis": "Video analysis",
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
      "tab.render": "4 Render",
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
      "pipeline.hint": "Start at any step; after the screenplay passes review, break it down and finish with prompts in the Storyboard lab.",
      "pipeline.roles": "Crew: 01 writer → 02 script doctor → 03 character architect → 04 director → 05 DP / 06 acting → 07/08/09 art → 10 image / 11 video → 12 continuity",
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
      "projects.uploadHint": "The file streams into the GPU server's ingest directory, ready for analysis.",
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

      "analysis.title": "Video analysis and shot import",
      "analysis.reports": "Analysis reports",
      "analysis.empty": "No analysis report yet. Submit an analysis task, or import an analysis JSON.",
      "analysis.import": "Import analysis report",
      "analysis.importHint": "Paste the analysis document JSON or choose a .json file. Importing backfills characters, locations and shots.",
      "analysis.importPlaceholder": "Paste analysis document JSON…",
      "analysis.chooseFile": "Choose JSON file",
      "analysis.importDo": "Import report",
      "analysis.imported": "Analysis report imported",
      "analysis.invalidJson": "JSON parse failed",
      "analysis.submit": "Submit analysis task",
      "analysis.submitHint": "Upload a local video, or pick one of the project's uploaded videos; the report is imported automatically when the task finishes.",
      "analysis.uploadHint": "Choose a local video; it uploads to the GPU server and analysis starts automatically.",
      "analysis.chooseVideo": "Choose video file",
      "analysis.uploadDo": "Upload and analyze",
      "analysis.uploading": "Uploading…",
      "analysis.pickExisting": "Or pick an already uploaded video",
      "analysis.noVideos": "This project has no video asset yet. Choose a local video above to upload it.",
      "analysis.uploaded": "Video uploaded and analysis submitted",
      "analysis.video": "Video asset",
      "analysis.submitted": "Analysis task submitted",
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
      "extract.shotDurationHint": "Controls per-shot duration; longer dialogue extends to the upper bound, then split the shot instead of cutting lines.",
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
      "ai.writerCreate": "01 Head writer · start from a synopsis",
      "ai.writerCreateHint": "Give a synopsis; the AI screenwriter writes an approvable episode 1 under the six short-drama laws, then saves it as a screenplay version for review.",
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
      "workbench.redrew": "Shot redrawn",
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
      "workbench.gotoRender": "Go to render",
      "workbench.autoLinked": "Loaded the Storyboard lab record linked to this project",
      "workbench.autoSynced": "Pulled in the current project screenplay and breakdown",
      "workbench.filmProject": "Film project",
      "workbench.storyboardProject": "Storyboard lab project",
      "workbench.promptCount": "{count} shot prompts generated",
      "workbench.stepGenerate": "1 Generate prompts",
      "workbench.stepBackfill": "2 Write back",
      "workbench.stepRender": "3 Render",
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
      "workbench.stageHelp.continuity": "Continuity reviews/backfills; after backfill, go to Render.",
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
      "sb.noShots": "No shots to pick yet. Import a report under Analysis, or create shots under Render.",

      "render.title": "Shots and renders",
      "render.newShot": "New shot",
      "render.prompt": "Prompt",
      "render.promptPlaceholder": "Cinematic, medium shot, cold blue command room…",
      "render.workflow": "Workflow",
      "render.duration": "Duration (s)",
      "render.seed": "Seed",
      "render.reference": "Reference assets",
      "render.create": "Create shot",
      "render.createAndRender": "Create and render",
      "render.created": "Shot created",
      "render.queued": "Render task submitted",
      "render.shots": "Shots",
      "render.renders": "Renders",
      "render.render": "Render",
      "render.rendering": "Submitting…",
      "render.empty": "No shots yet.",
      "render.refreshStatus": "Refresh render status",
      "render.statusRefreshed": "Render status refreshed",
      "render.task": "GPU task",
      "render.version": "Version {version}",
      "render.noPreview": "Generated files appear here once a render completes.",
      "render.openFile": "Open file",
      "render.references": "References: {count}",
      "render.pickReference": "Hold Ctrl / Cmd to multi-select",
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
      "review.notesPlaceholder": "Review notes (optional)",
      "review.history": "Review history",
      "review.empty": "Nothing to review.",
      "review.approved": "Approved",
      "review.rejected": "Rejected",
      "review.target": "Target",
      "review.noNotes": "No notes",

      "overview.title": "System · project to prompts",
      "overview.hint": "The production manual: what every step needs, does and delivers, plus the 12 roles' duties, abilities, I/O and hard constraints.",
      "overview.stages": "Production steps",
      "overview.roles": "12 roles",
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
      "system.comfy": "ComfyUI queue",
      "system.comfyVersion": "Version",
      "system.comfyRunning": "Running",
      "system.comfyPending": "Pending",
      "system.comfyEmpty": "ComfyUI queue is empty",
      "system.comfyUnavailable": "ComfyUI queue is unavailable (check port 8188 or comfyuiBaseUrl)",
      "system.comfyHint": "This lists jobs submitted directly to ComfyUI (for example a manually started workflow); the GPU queue below lists only workbench tasks.",
      "system.comfyBusy": "The GPU is busy with a ComfyUI job (not a workbench task)",
      "system.gpuName": "Device",
      "system.memory": "Memory",
      "system.utilization": "Utilization",
      "system.temperature": "Temperature",
      "system.processes": "Processes",
      "system.queue": "GPU queue",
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
    }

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

    /** ComfyUI's own queue, which the workbench shows beside its own tasks. */
    async function apiComfyQueue() {
      const response = await fetch("/film-studio/api/comfy", { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) return null
      return envelope.result
    }

    async function apiAiModels() {
      const response = await fetch("/film-studio/ai/models", { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) throw new Error(envelope?.error?.message || "model catalog failed")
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

    async function apiCrewRun(payload) {
      const response = await fetch("/film-studio/crew/run", {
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
      const emit = (line) => {
        const text = line.trim()
        if (text) onEvent(JSON.parse(text))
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
      const empty = { score: [], optimize: null, writer: null, assets: null, shots: null, redraw: null, learn: null, decompose: null, crew: {} }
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
          crew: parsed.crew && typeof parsed.crew === "object" && !Array.isArray(parsed.crew) ? parsed.crew : {},
          assets: valid(parsed.assets) ? parsed.assets : null,
          shots: valid(parsed.shots) ? parsed.shots : null,
          redraw: valid(parsed.redraw) ? parsed.redraw : null,
          learn: valid(parsed.learn) ? parsed.learn : null,
          decompose: valid(parsed.decompose) ? parsed.decompose : null,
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
        const byId = new Map(reportShots.map((shot) => [String(shot.id || shot.shot_id || shot.name), shot]))
        const keep = ["narrative_purpose", "blocking_summary", "shot_size_intent", "editing_transition", "audio_mood", "tone", "speech_rate"]
        return marked.map((shot) => {
          const extra = byId.get(String(shot.id || shot.shot_id || shot.name))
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
      const parts = String(value || "").split("-").pop().trim().split(":")
      if (parts.length === 0 || parts.some((part) => part === "" || Number.isNaN(Number(part)))) return null
      return parts.reduce((total, part) => total * 60 + Number(part), 0)
    }

    /** Project/report shot -> the plan shape the Storyboard lab engine consumes. */
    function planShotFrom(shot, index) {
      const attributes = (shot && shot.attributes) || {}
      const timeRange = String((shot && (shot.time_range || shot.timeRange)) || attributes["时间"] || "")
      const explicitDuration = Number(shot && (shot.duration_sec ?? shot.duration_seconds))
      const duration = Number.isFinite(explicitDuration) && explicitDuration > 0
        ? explicitDuration
        : (secondsFromRange(timeRange) || 4)
      return {
        id: String((shot && (shot.id || shot.shot_id)) || `plan_${index + 1}`),
        name: String((shot && shot.name) || `镜头 ${index + 1}`),
        time_range: timeRange,
        duration_sec: Math.max(1, Math.round(duration)),
        camera: String((shot && (shot.camera || shot.shot_size)) || attributes["景别"] || ""),
        action: String((shot && (shot.action || shot.description)) || attributes["动作"] || ""),
        dialogue: String((shot && shot.dialogue) || attributes["对白"] || ""),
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
        connect_prev: Boolean(shot && (shot.connect_prev ?? index > 0)),
        narrative_purpose: String((shot && shot.narrative_purpose) || attributes["叙事目的"] || ""),
        blocking_summary: String((shot && shot.blocking_summary) || ""),
        shot_size_intent: String((shot && shot.shot_size_intent) || ""),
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
      const characters = dedupe([
        ...((project && project.characters) || []).map((item) => ({ name: item.name, description: descriptionOf(item) })),
        ...((report && report.characters) || []).map((item) => ({ name: item.name, description: descriptionOf(item) })),
      ])
      const scenes = dedupe([
        ...((project && project.locations) || []).map((item) => ({ name: item.name, description: descriptionOf(item) })),
        ...((report && report.scenes) || []).map((item) => ({ name: item.name, description: descriptionOf(item) })),
      ])
      const props = dedupe([
        ...((report && (report.items || report.props)) || []).map((item) => ({ name: item.name, description: descriptionOf(item) })),
      ])
      const shots = decompositionShots(project).map(planShotFrom)
      return {
        title: String((screenplay && screenplay.title) || (project && project.name) || ""),
        script: String((screenplay && screenplay.body) || (report && report.screenplay && report.screenplay.body) || ""),
        knownAssets: { characters, scenes, props },
        planShots: shots,
        report,
      }
    }

    /** First usable per-vendor prompt of a Storyboard lab shot. */
    function firstShotPrompt(shot) {
      const prompts = (shot && shot.prompts) || {}
      for (const modality of ["t2v", "i2v", "v2v"]) {
        const bucket = prompts[modality]
        if (!bucket || typeof bucket !== "object") continue
        for (const value of Object.values(bucket)) {
          if (typeof value === "string" && value.trim()) return value.trim()
        }
      }
      return ""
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

    function Notice({ notice, onClose }) {
      if (!notice) return null
      return h("div", { className: "fs-notice", "data-kind": notice.kind, role: notice.kind === "error" ? "alert" : "status" },
        h("span", { className: "fs-notice-text" }, notice.text),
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

    /** Compact text-only flow line shown under the tab bar on non-home tabs. */
    function FlowStrip({ studio, activeTab }) {
      const { t, project, storyboardProjects } = studio
      if (!project) return null
      const state = pipelineState(project, storyboardProjects)
      const tabStep = {
        projects: "项目",
        screenplay: "剧本",
        review: "审核",
        ai: "审核",
        extract: "拆解",
        "wb-assets": "分镜资产",
        "wb-shots": "分镜提示词",
        "wb-continuity": "连续性",
        render: "生成",
      }[activeTab]
      const steps = [
        ["项目", true],
        ["剧本", state.screenplayDone],
        ["审核", state.approved],
        ["拆解", state.extracted],
        ["分镜资产", false],
        ["分镜提示词", state.hasPrompts],
        ["连续性", false],
        ["生成", false],
      ]
      const optional = ["AI 评分", "分析", "台词", "人物物品", "分镜表"]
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

    /**
     * The AI screenwriter's front door: a synopsis becomes an approvable first
     * episode. The job is persisted so switching tabs does not lose the draft.
     */
    function AiWriterCard({ studio, onDone }) {
      const { t, project, busy, modelCatalog, modelSettings, updateModelSettings, chooseProject, refresh, notify, request, goTab } = studio
      const options = allModelOptions(modelCatalog)
      const writerSelection = modelSettings.writer || (options[0] ? options[0].selection : null)
      const [name, setName] = useState("")
      const [title, setTitle] = useState("")
      const [synopsis, setSynopsis] = useState("")
      const [genre, setGenre] = useState(() => loadDefaultSelection(DEFAULT_GENRE_KEY))
      const [rules, setRules] = useState(null)
      const [episodeCount, setEpisodeCount] = useState("1")
      const [duration, setDuration] = useState("90-120 秒")
      const [requirement, setRequirement] = useState("")
      const [generating, setGenerating] = useState(false)
      const [creating, setCreating] = useState(false)
      const [savingStory, setSavingStory] = useState(false)
      const [job, setJob] = useState(null)
      const [result, setResult] = useState(null)
      const [autoSaved, setAutoSaved] = useState(false)
      const [error, setError] = useState("")
      const projectId = project ? project.project_id : ""
      const loadedBriefFor = useRef("")
      const autoSavedRef = useRef("")

      useEffect(() => {
        setAutoSaved(false)
        setResult(null)
        autoSavedRef.current = ""
      }, [projectId])

      useEffect(() => {
        // A selected project's story is the working synopsis. Filling it after
        // creation is how a project started empty gets its first screenplay.
        if (!projectId) {
          loadedBriefFor.current = ""
          setName("")
          setTitle("")
          setSynopsis("")
          setGenre(loadDefaultSelection(DEFAULT_GENRE_KEY))
          setRequirement("")
          return
        }
        if (loadedBriefFor.current === projectId) return
        loadedBriefFor.current = projectId
        setTitle("")
        setGenre(loadDefaultSelection(DEFAULT_GENRE_KEY))
        setRequirement("")
        setSynopsis(projectStory(project))
      }, [projectId])

      useEffect(() => {
        let cancelled = false
        apiStoryboardBootstrap().then((payload) => {
          if (cancelled) return
          const nextRules = payload && payload.rules ? payload.rules : null
          setRules(nextRules)
          setGenre((current) => {
            if (current && (nextRules?.genres || []).some((item) => item.id === current)) return current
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
              setResult(state.result)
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
              setResult(state.result)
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
          let id = projectId
          if (!id) {
            const created = await apiCall("film_create_project", {}, {
              name: name.trim(),
              brief: synopsis.trim(),
            })
            id = created && created.project_id
            if (!id) throw new Error(t("projects.created"))
            chooseProject(id)
          } else if (synopsis.trim() && synopsis.trim() !== (project?.brief || "")) {
            // The story is the factual baseline for later revisions; make sure
            // the text used for this generation is also saved on the project.
            await apiCall("film_update_project", { project_id: id }, { brief: synopsis.trim() })
          }
          const genreLabel = (rules?.genres || []).find((item) => item.id === genre)?.zh || genre.trim()
          const started = await startAiJob("writer", {
            mode: "create",
            title: (title.trim() || name.trim() || (project && project.name) || "未命名剧本"),
            synopsis: synopsis.trim(),
            genre: genreLabel,
            episodeCount: Number(episodeCount) || undefined,
            duration: duration.trim(),
            requirement: requirement.trim(),
            model: writerSelection,
          })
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
          })
          const id = created && created.project_id
          if (!id) throw new Error(t("projects.created"))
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
          await apiCall("film_update_project", { project_id: projectId }, { brief: synopsis })
          await refresh({ silent: true })
          notify("ok", t("projects.storySaved"))
        } catch (failure) {
          notify("error", failure.message)
        } finally {
          setSavingStory(false)
        }
      }

      const saveDraft = async (auto = false) => {
        if (!result) return
        const record = loadWriterJobRecord()
        const id = (record && record.projectId) || (project && project.project_id)
        if (!id) {
          notify("error", t("projects.created"))
          return
        }
        if (synopsis.trim()) {
          try {
            await apiCall("film_update_project", { project_id: id }, { brief: synopsis.trim() })
          } catch { /* keep the screenplay save even on an old gateway */ }
        }
        const approved = isScreenplayApproved(project, latestScreenplay(project))
        const saved = await request("save-ai-writer-init", "film_update_screenplay",
          { project_id: id },
          {
            title: result.title || title.trim() || "未命名剧本",
            body: result.body,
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
        if (!result || !result.body) return
        const fingerprint = `${result.title || ""}:${result.body.length}`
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
          h(Field, {
            label: t("ai.synopsis"),
            hint: project ? t("projects.storyHint") : t("ai.synopsisAllHint"),
          },
          h("textarea", {
            className: "fs-textarea",
            rows: 5,
            value: synopsis,
            placeholder: project ? t("projects.storyPlaceholder") : t("ai.synopsisPlaceholder"),
            onChange: (event) => setSynopsis(event.target.value),
          })),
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
                disabled: creating || !name.trim(),
                onClick: createOnly,
              }, creating ? t("projects.creating") : t("projects.createOnly"))
              : h(Btn, {
                disabled: savingStory,
                onClick: saveStory,
              }, savingStory ? t("saving") : t("projects.saveStory")),
            h(Btn, {
              variant: "primary",
              disabled: generating || !writerSelection || !synopsis.trim() || (!project && !name.trim()),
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
                    disabled: busy === "save-ai-writer-init",
                    onClick: () => saveDraft(false),
                  }, t("ai.saveDraft"))),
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
        h(AiWriterCard, { studio, onDone: "screenplay" }),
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
      const projectId = project ? project.project_id : ""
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
              ["video", "image", "audio", "document"].map((value) => h("option", { key: value, value }, value)))),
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
              h("td", null, asset.kind === "video"
                ? h(Btn, {
                  className: "fs-btn sm",
                  disabled: busy === "submit-analysis",
                  onClick: async () => {
                    const result = await request("submit-analysis", "film_submit_analysis",
                      { project_id: project.project_id, video_path: asset.path }, {}, t("analysis.submitted"))
                    if (result.ok) await refresh({ silent: true })
                  },
                }, t("analysis.submit"))
                : null)))))))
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
      const [decompSaved, setDecompSaved] = useState(false)
      const autoDecompRef = useRef("")
      const [decompRules, setDecompRules] = useState(null)
      const [decompGenre, setDecompGenre] = useState("")
      const [decompStyle, setDecompStyle] = useState("")
      const [decompShotDuration, setDecompShotDuration] = useState("auto")
      const [decompAspect, setDecompAspect] = useState("9:16")
      const [decompAudio, setDecompAudio] = useState("native_sync")
      const [decompVendor, setDecompVendor] = useState("")
      const [decompModality, setDecompModality] = useState("t2v")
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
          setDecompVendor((current) => stored.vendors?.[0] || (nextRules?.vendors || [])[0]?.id || current)
          setDecompModality((current) => stored.modalities?.[0] || "t2v")
        }).catch(() => { if (!cancelled) setDecompRules(null) })
        return () => { cancelled = true }
      }, [])

      useEffect(() => {
        if (!decompRules) return
        saveWorkbenchMeta({
          genres: decompGenre ? [decompGenre] : [],
          style: decompStyle,
          duration_budget: decompShotDuration,
          duration_max: 20,
          aspect_ratio: decompAspect,
          audio_mode: decompAudio,
          vendors: decompVendor ? [decompVendor] : [],
          modalities: decompModality ? [decompModality] : [],
        })
      }, [decompRules, decompGenre, decompStyle, decompShotDuration, decompAspect, decompAudio, decompVendor, decompModality])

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
          h(Field, { label: t("workbench.audio") },
            h("select", {
              className: "fs-select",
              value: decompAudio,
              onChange: (event) => setDecompAudio(event.target.value),
            }, (decompRules?.audioModes || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh || item.id)))),
          h(Field, { label: t("workbench.vendors") },
            h("select", {
              className: "fs-select",
              value: decompVendor,
              onChange: (event) => setDecompVendor(event.target.value),
            }, (decompRules?.vendors || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh || item.id)))),
          h(Field, { label: t("workbench.modalities") },
            h("select", {
              className: "fs-select",
              value: decompModality,
              onChange: (event) => setDecompModality(event.target.value),
            }, (decompRules?.modalities || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh || item.id))))),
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
                coverage.unanchored_shots && coverage.unanchored_shots.length
                  ? h("p", { className: "fs-error" }, `${t("extract.unanchoredShots")}: ${coverage.unanchored_shots.join("、")}`)
                  : null,
                coverage.scenes_missing_anchor && coverage.scenes_missing_anchor.length
                  ? h("p", { className: "fs-error" }, `${t("extract.openingAnchorMissing")}: ${coverage.scenes_missing_anchor.join("、")}`)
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

    function AnalysisSection({ studio }) {
      const { t, project, request, busy, goTab } = studio
      const [document, setDocument] = useState("")
      const [videoPath, setVideoPath] = useState("")
      const [lastTask, setLastTask] = useState("")
      const [hasFile, setHasFile] = useState(false)
      const [uploading, setUploading] = useState(false)
      const fileRef = useRef(null)
      const uploadRef = useRef(null)
      const projectId = project ? project.project_id : ""
      // A path from the previous project must never leak into this one: a
      // controlled select whose value matches no option renders blank, which
      // reads as "cannot pick an asset".
      useEffect(() => {
        setVideoPath("")
        setLastTask("")
        setHasFile(false)
        if (uploadRef.current) uploadRef.current.value = ""
        if (fileRef.current) fileRef.current.value = ""
      }, [projectId])

      if (!project) return h(Empty, null, t("selectProjectFirst"))
      const reports = project.analysis_reports || []
      const videos = (project.assets || []).filter((asset) => asset.kind === "video" || isMediaVideo(asset.path))
      const videoPaths = videos.map((asset) => asset.path)
      const chosen = videoPaths.includes(videoPath) ? videoPath : (videoPaths[0] || "")

      const importReport = async () => {
        let parsed
        try {
          parsed = JSON.parse(document)
        } catch (cause) {
          studio.notify("error", `${t("analysis.invalidJson")}: ${cause.message}`)
          return
        }
        const result = await request("import-analysis", "film_import_analysis",
          { project_id: project.project_id }, parsed, t("analysis.imported"))
        if (result.ok) {
          setDocument("")
          await studio.refresh({ silent: true })
        }
      }

      const submitAnalysis = async () => {
        if (!chosen) return
        const result = await request("submit-analysis", "film_submit_analysis",
          { project_id: project.project_id, video_path: chosen }, {}, t("analysis.submitted"))
        if (result.ok) {
          setLastTask(result.result && result.result.task_id ? result.result.task_id : "")
          await studio.refresh({ silent: true })
        }
      }

      const uploadAndAnalyze = async () => {
        const picked = uploadRef.current && uploadRef.current.files ? uploadRef.current.files[0] : null
        if (!picked) {
          studio.notify("error", t("analysis.chooseVideo"))
          return
        }
        setUploading(true)
        try {
          const asset = await uploadFile(project.project_id, "video", picked)
          if (uploadRef.current) uploadRef.current.value = ""
          setHasFile(false)
          if (asset && asset.path) setVideoPath(asset.path)
          const result = await request("submit-analysis", "film_submit_analysis",
            { project_id: project.project_id, video_path: asset.path }, {}, t("analysis.uploaded"))
          if (result.ok) {
            setLastTask(result.result && result.result.task_id ? result.result.task_id : "")
            await studio.refresh({ silent: true })
          }
        } catch (error) {
          studio.notify("error", error.message)
        } finally {
          setUploading(false)
        }
      }

      const uploadRow = h("div", { className: "fs-form-grid" },
        h(Field, { label: t("analysis.chooseVideo"), hint: t("analysis.uploadHint") },
          h("input", {
            className: "fs-input",
            type: "file",
            accept: "video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v",
            ref: uploadRef,
            onChange: (event) => setHasFile(Boolean(event.target.files && event.target.files[0])),
          })),
        h("div", { className: "fs-row fs-row-end" },
          h(Btn, {
            variant: "primary",
            disabled: uploading || !hasFile,
            onClick: uploadAndAnalyze,
          }, uploading ? t("analysis.uploading") : t("analysis.uploadDo"))))

      const existingPicker = videos.length === 0
        ? h("p", { className: "fs-muted" }, t("analysis.noVideos"))
        : h("div", { className: "fs-col" },
          h("span", { className: "fs-section-label" }, t("analysis.pickExisting")),
          h("div", { className: "fs-form-grid" },
            h(Field, { label: t("analysis.video") },
              h("select", {
                className: "fs-select",
                value: chosen,
                onChange: (event) => setVideoPath(event.target.value),
              }, videos.map((asset) => h("option", {
                key: asset.asset_id,
                value: asset.path,
                title: asset.path,
              }, `${baseName(asset.path)} · ${formatBytes(asset.bytes)}`)))),
            h("div", { className: "fs-row fs-row-end" },
              h(Btn, {
                disabled: busy === "submit-analysis" || uploading || !chosen,
                onClick: submitAnalysis,
              }, busy === "submit-analysis" ? t("saving") : t("analysis.submit")))))

      const breakdownCard = h(Card, { title: t("extract.title"), subtitle: t("extract.hint") },
        h("div", { className: "fs-row fs-row-between" },
          h("span", { className: "fs-muted" }, latestScreenplay(project)
            ? `${t("screenplay.version", { version: latestScreenplay(project).version })} · ${latestScreenplay(project).title}`
            : t("extract.needScreenplay")),
          h(Btn, { variant: "primary", onClick: () => goTab("extract") }, t("pipeline.open"))))

      return h("div", { className: "fs-wrap" },
        h(Card, { title: t("analysis.submit"), subtitle: t("analysis.submitHint") },
          h("div", { className: "fs-col" },
            uploadRow,
            lastTask ? h("div", { className: "fs-row" }, h(Badge, { tone: "warn" }, `${t("analysis.task")}: ${lastTask}`)) : null,
            existingPicker)),

        breakdownCard,

        h(Card, { title: t("analysis.import"), subtitle: t("analysis.importHint") },
          h("div", { className: "fs-col" },
            h("textarea", {
              className: "fs-textarea fs-code",
              rows: 8,
              spellCheck: false,
              value: document,
              placeholder: t("analysis.importPlaceholder"),
              onChange: (event) => setDocument(event.target.value),
            }),
            h("div", { className: "fs-row" },
              h("input", {
                className: "fs-input",
                type: "file",
                accept: ".json,application/json",
                ref: fileRef,
                onChange: async (event) => {
                  const file = event.target.files && event.target.files[0]
                  if (!file) return
                  try {
                    setDocument(await file.text())
                  } catch (error) {
                    studio.notify("error", error.message)
                  }
                },
              }),
              h(Btn, { variant: "primary", disabled: busy === "import-analysis" || !document.trim(), onClick: importReport },
                busy === "import-analysis" ? t("saving") : t("analysis.importDo"))))),

        h(Card, {
          title: t("analysis.reports"),
          actions: h(Btn, { onClick: () => studio.refresh() }, t("refresh")),
        },
        reports.length === 0
          ? h(Empty, null, t("analysis.empty"))
          : h("div", { className: "fs-col" }, reports.map((report, index) => {
            const shots = report.shots || []
            const analysis = report.analysis || {}
            const decomposition = report.decomposition || {}
            return h("article", { key: report.imported_at || index, className: "fs-report" },
              h("div", { className: "fs-row fs-row-between" },
                h("div", { className: "fs-row" },
                  h(Badge, { tone: toneForStatus(report.review_status) }, report.review_status || "pending"),
                  h("span", { className: "fs-muted" }, `${t("analysis.importedAt")}: ${formatTime(report.imported_at)}`)),
                h("span", { className: "fs-muted" }, analysis.model || "")),
              analysis.summary ? h("p", { className: "fs-item-text" }, analysis.summary) : null,
              h("div", { className: "fs-stats" },
                h(Stat, { key: "screenplay", label: t("projects.screenplays"), value: decomposition.screenplay ? 1 : 0 }),
                h(Stat, { key: "dialogues", label: t("dialogue.title"), value: decomposition.dialogues ?? (report.dialogues || []).length }),
                h(Stat, { key: "characters", label: t("projects.characters"), value: (report.characters || []).length }),
                h(Stat, { key: "items", label: t("cast.items"), value: decomposition.items ?? (report.items || []).length }),
                h(Stat, { key: "shots", label: t("analysis.shots"), value: shots.length })),
              shots.length
                ? h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
                  h("thead", null, h("tr", null,
                    h("th", null, t("analysis.shotName")),
                    h("th", null, t("analysis.shotTime")),
                    h("th", null, t("analysis.shotSize")),
                    h("th", null, t("analysis.dialogue")))),
                  h("tbody", null, shots.map((shot, shotIndex) => {
                    const attributes = shot.attributes || {}
                    const time = attributes["时间"] || (shot.start_seconds !== undefined && shot.start_seconds !== null
                      ? `${shot.start_seconds}s – ${shot.end_seconds}s` : "")
                    const size = attributes["景别"] || shot.shot_size || ""
                    const dialogue = attributes["对白"] || shot.dialogue || ""
                    return h("tr", { key: shot.id || shot.shot_id || shotIndex },
                      h("td", null, shot.name || shot.id || `${shotIndex + 1}`),
                      h("td", null, time),
                      h("td", null, size),
                      h("td", { className: "fs-cell-text" }, h("span", { title: dialogue }, clip(dialogue, 120))))
                  }))))
                : null,
              h(JsonToggle, { labelShow: t("viewRaw"), labelHide: t("hideRaw"), value: report }))
          }))))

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

      const run = async (extra = "") => {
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
          const result = await apiCrewRun({
            project_id: projectId,
            role_id: roleId,
            model: selection,
            input: [input, typeof extra === "string" ? extra : ""].filter(Boolean).join("\n"),
            project,
          })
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

    function WorkbenchSection({ studio, stageTab = "setup" }) {
      const { t, notify, modelSettings, goTab, project, storyboardProjects, refreshStoryboardProjects } = studio
      const [bootstrap, setBootstrap] = useState(null)
      const [meta, setMeta] = useState(null)
      const [script, setScript] = useState("")
      const [title, setTitle] = useState("")
      const [useLocked, setUseLocked] = useState(true)
      const [assets, setAssets] = useState(null)
      const [shots, setShots] = useState([])
      const [notices, setNotices] = useState([])
      const [stage, setStage] = useState("")
      const [generating, setGenerating] = useState(false)
      const [error, setError] = useState("")
      const [data, setData] = useState(null)
      const [projectId, setProjectId] = useState("")
      const [saving, setSaving] = useState(false)
      const [redraw, setRedraw] = useState({})
      const [redrawing, setRedrawing] = useState("")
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
        ? { budget: sourceMeta.duration_budget || "3-5s", max: sourceMeta.duration_max ?? null }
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
          const brief = [["03", "人物关系"], ["04", "总导演"], ["05", "摄影指导"], ["06", "表演指导"], ["09", "道具与服装"]]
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
            const storedVendors = Array.isArray(stored.vendors)
              ? stored.vendors.filter((id) => (rules.vendors || []).some((item) => item.id === id))
              : []
            const storedModalities = Array.isArray(stored.modalities)
              ? stored.modalities.filter((id) => ["t2v", "i2v", "v2v"].includes(id))
              : []
            setMeta({
              genres: [storedGenre || preferredRuleId(rules.genres, DEFAULT_GENRE_KEY)].filter(Boolean),
              style: storedStyle || preferredRuleId(rules.styles, DEFAULT_STYLE_KEY),
              duration_budget: stored.duration_budget || "auto",
              duration_max: Number(stored.duration_max) || 20,
              aspect_ratio: stored.aspect_ratio || "9:16",
              // Keep dialogue/monologue by default; silent_for_dubbing is an
              // explicit choice, not the default for a script with lines.
              audio_mode: stored.audio_mode || "native_sync",
              vendors: storedVendors.length ? storedVendors : (rules.vendors || []).slice(0, 1).map((vendor) => vendor.id),
              modalities: storedModalities.length ? storedModalities : ["t2v", "i2v"],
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
        const key = `${project.project_id}:${(bootstrap.data && bootstrap.data.projects ? bootstrap.data.projects.length : 0)}:${shotCount}:${screenplayCount}`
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
              setProjectId(stored.id || "")
              setTitle(stored.title || "")
              setScript(stored.script || "")
              if (stored.meta) {
                setMeta((current) => ({ ...(current || {}), ...stored.meta }))
                rememberDuration(stored.meta)
              }
              setAssets(stored.assets || null)
              setShots(Array.isArray(stored.shots) ? stored.shots : [])
              setNotices([])
              setError("")
              const seed = workbenchSeedFromProject(project)
              setKnownAssets(seed.knownAssets)
              setPlanShots(seed.planShots)
              setBackfilled(false)
            })
            .catch(() => { /* a broken record falls back to project sync */ })
          return () => { cancelled = true }
        }
        const seed = workbenchSeedFromProject(project)
        if (!seed.script && seed.planShots.length === 0) return undefined
        setTitle(seed.title)
        setScript(seed.script)
        setKnownAssets(seed.knownAssets)
        setPlanShots(seed.planShots)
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
        h("span", null, labelOf(item)))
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
        filmProjectId: project ? project.project_id : ((sourceMeta || {}).filmProjectId || undefined),
        filmProjectName: project ? project.name : ((sourceMeta || {}).filmProjectName || undefined),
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
            setMeta((current) => ({ ...(current || {}), ...stored.meta }))
            rememberDuration(stored.meta)
          }
          setAssets(stored.assets || null)
          setShots(Array.isArray(stored.shots) ? stored.shots : [])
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
        if (!script.trim()) {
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
        if (!script.trim()) {
          notify("error", t("workbench.needScript"))
          return
        }
        downloadText(`${fileBase()}.json`, JSON.stringify({ id: projectId || undefined, ...currentPayload() }, null, 2))
      }
      const exportMarkdown = () => {
        if (!script.trim()) {
          notify("error", t("workbench.needScript"))
          return
        }
        const lines = [`# ${title.trim() || "分镜工坊"}`, "", `## ${t("workbench.script")}`, script, "", `## ${t("workbench.assets")}`]
        const groups = [["characters", t("workbench.characters")], ["scenes", t("workbench.scenes")], ["props", t("workbench.props")]]
        for (const [kind, label] of groups) {
          const list = assets ? assets[kind] || [] : []
          lines.push(`### ${label}`)
          for (const asset of list) lines.push(`- **${asset.name}**：${asset.prompt || ""}`)
        }
        lines.push("", `## ${t("workbench.shots")}`)
        for (const shot of shots) {
          lines.push(`### #${shot.shot_id} · ${shot.time_range}`, `- ${t("workbench.camera")}：${shot.camera}`)
          lines.push(`- ${t("workbench.action")}：${shot.action}`)
          if (shot.dialogue) lines.push(`- ${t("workbench.dialogue")}：${shot.dialogue}`)
          if (shot.speech_seconds) {
            lines.push(`- ${t("workbench.speechTiming", {
              speech: shot.speech_seconds,
              tone: shot.speech_tone || "—",
              rate: shot.speech_rate || "—",
              duration: shot.duration_sec,
            })}${shot.timing_warning ? ` · ${t("workbench.timingShort")}` : ""}`)
          }
          for (const [modality, vendors] of Object.entries(shot.prompts || {})) {
            for (const [vendor, text] of Object.entries(vendors)) lines.push(`- ${modality}/${vendor}：${text}`)
          }
          if (shot.negative_prompt) lines.push(`- ${t("workbench.negative")}：${shot.negative_prompt}`)
          lines.push("")
        }
        downloadText(`${fileBase()}.md`, lines.join("\n"), "text/markdown")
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
        const { kind, id, prompt } = assetEdit
        const nextAssets = {
          ...assets,
          [kind]: (assets[kind] || []).map((item) => (item.id === id ? { ...item, prompt } : item)),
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
          notify("ok", t("workbench.redrew"))
        } catch (failure) {
          notify("error", failure.message)
        } finally {
          setRedrawing("")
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
        const patches = shots.map((shot, index) => {
          const target = wanted[index]
          const prompt = firstShotPrompt(shot) || shot.action || ""
          return {
            shot_id: target.shot_id || target.id,
            prompt,
            negative_prompt: shot.negative_prompt || "",
            duration_seconds: shot.duration_sec,
            parameters: {
              ...(target.parameters || {}),
              storyboard: {
                time_range: shot.time_range,
                scene_id: shot.scene_id,
                shot_size: shot.shot_size,
                angle: shot.angle,
                camera: shot.camera,
                composition: shot.composition,
                image_description: shot.image_description,
                action: shot.action,
                expression: shot.expression,
                emotion: shot.emotion,
                language_reason: shot.language_reason,
                source_text: shot.script_anchor || shot.source_text,
                script_anchor: shot.script_anchor || shot.source_text,
                beat_type: shot.beat_type || "剧本节拍",
                dialogue: shot.dialogue,
                sfx: shot.sfx,
                lighting: shot.lighting,
                transition: shot.transition,
                ai_mode: shot.ai_mode,
                field_check: shot.field_check,
                missing_fields: shot.missing_fields,
                speech_seconds: shot.speech_seconds,
                speech_tone: shot.speech_tone,
                speech_rate: shot.speech_rate,
                timing_warning: shot.timing_warning,
                ref_mapping: shot.ref_mapping || {},
                prompts: shot.prompts || {},
              },
            },
          }
        }).filter((item) => item.shot_id)
        if (patches.length !== shots.length) {
          fail(t("workbench.backfillMismatch", { project: wanted.length, generated: shots.length }))
          return
        }
        try {
          await apiCall("film_apply_shot_prompts", { project_id: project.project_id }, { shots: patches })
        } catch (error) {
          // Older gateways have no batch route: fall back to one edit per shot.
          if (!(error.code === "NOT_FOUND" || error.status === 404 || /not found|404/i.test(error.message))) {
            fail(error.message)
            return
          }
          try {
            for (const patch of patches) {
              const { shot_id, ...body } = patch
              await apiCall("film_update_shot", { project_id: project.project_id, shot_id }, body)
            }
          } catch (fallbackError) {
            fail(fallbackError.message)
            return
          }
        }
        setError("")
        setBackfilled(true)
        goTab("wb-continuity")
        notify("ok", t("workbench.backfilled", { count: patches.length }))
        await studio.refresh({ silent: true })
      }

      const run = async (metaOverride) => {
        const activeMeta = metaOverride ? { ...meta, ...metaOverride } : meta
        if (!script.trim()) {
          notify("error", t("workbench.needScript"))
          return
        }
        if (activeMeta.genres.length === 0) {
          notify("error", t("workbench.needGenres"))
          return
        }
        if (activeMeta.vendors.length === 0) {
          notify("error", t("workbench.needVendors"))
          return
        }
        if (activeMeta.modalities.length === 0) {
          notify("error", t("workbench.needModalities"))
          return
        }
        if (!assetsModel || !shotsModel) {
          notify("error", t("workbench.noModel"))
          return
        }
        setGenerating(true)
        setAssets(null)
        setShots([])
        setNotices([])
        setError("")
        setStage("")
        setGenerationProgress(null)
        setBackfilled(false)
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
              notify("ok", t("workbench.saved"))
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
                  ? h(Btn, { variant: "primary", onClick: () => goTab("render") }, t("workbench.stepRender"))
                  : shots.length > 0
                    ? h(Btn, { variant: "primary", onClick: backfillPrompts }, t("workbench.stepBackfill"))
                    : h(Btn, { variant: "primary", onClick: () => goTab("wb-assets") }, t("workbench.nextAssets")))
                : shots.length === 0
                  ? h(Btn, { variant: "primary", onClick: () => run() }, t("workbench.stepGenerate"))
                  : backfilled
                    ? h(Btn, { variant: "primary", onClick: () => goTab("render") }, t("workbench.stepRender"))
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
        h(Badge, { tone: flowStep === 2 ? "ok" : "neutral" }, t("workbench.stepRender")))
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
          flow,
          h("div", { className: "fs-row" },
            h("span", { className: "fs-muted" }, t("workbench.currentSelection")),
            h(Badge, { tone: "neutral" }, selectedGenreLabel),
            h(Badge, { tone: "neutral" }, selectedStyleLabel),
            h(Badge, { tone: "neutral" }, selectedDurationLabel),
            h(Badge, { tone: "neutral" }, selectedAspectLabel),
            h(Badge, { tone: "neutral" }, selectedAudioLabel),
            script.trim() ? h(Badge, { tone: "ok" }, t("workbench.scriptLoaded")) : h(Badge, { tone: "warn" }, t("workbench.noScript")),
            h(Btn, { className: "sm", onClick: () => goTab("extract") }, t("workbench.adjust"))),
          durationChanged ? h("p", { className: "fs-warn" }, t("workbench.durationChanged")) : null,
          timingWarnings > 0
            ? h("p", { className: "fs-error" }, t("workbench.timingSummary", { count: timingWarnings }))
            : null,
          fieldWarnings > 0
            ? h("p", { className: "fs-error" }, t("workbench.fieldSummary", { count: fieldWarnings }))
            : null,
          meta.audio_mode === "silent_for_dubbing"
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
            h(Btn, { onClick: exportMarkdown }, t("workbench.exportMd"))),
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
            h(Btn, { className: "sm", onClick: () => unlockAsset(kind, asset.name) }, t("workbench.unlock")))))))))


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
              ...(value === "auto" && !meta.duration_max ? { duration_max: 20 } : {}),
            }))),
          meta.duration_budget === "auto"
            ? h(Field, { label: t("workbench.durationMax") },
              h("input", {
                className: "fs-input",
                type: "number",
                min: 1,
                max: 20,
                value: meta.duration_max ?? 20,
                onChange: (event) => setMeta({ ...meta, duration_max: Number(event.target.value) || 20 }),
              }))
            : null,
          h(Field, { label: t("workbench.aspect") },
            selectOptions(rules.aspects, meta.aspect_ratio, (value) => setMeta({ ...meta, aspect_ratio: value }))),
          h(Field, { label: t("workbench.audio") },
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
                      onClick: () => setAssetEdit({ kind: key, id: asset.id, name: asset.name, prompt: asset.prompt || "" }),
                    }, t("workbench.edit")),
                    asset.is_existing
                      ? h(Badge, { tone: "ok" }, t("workbench.locked"))
                      : h(Btn, { className: "sm", onClick: () => lockAsset(key, asset) }, t("workbench.lock")))),
                asset.anchors && asset.anchors.length
                  ? h("p", { className: "fs-muted" }, asset.anchors.join(" · "))
                  : null,
                editing
                  ? h("div", { className: "fs-col" },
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

      const shotList = shots.map((shot, index) => h("article", { key: shot.shot_id, className: "fs-item" },
        h("div", { className: "fs-row fs-row-between" },
          h("strong", null, `#${shot.shot_id} · ${shot.time_range}`),
          h("div", { className: "fs-row" },
            shot.beat_type === "视觉补镜" ? h(Badge, { tone: "warn" }, t("workbench.visualFill")) : null,
            h("span", { className: "fs-muted" }, `${shot.duration_sec}s${shot.connect_prev ? ` · ${t("workbench.connectPrev")}` : ""}`))),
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
        Object.keys(shot.ref_mapping || {}).length
          ? h("p", { className: "fs-muted" }, `${t("workbench.refs")}: ${Object.values(shot.ref_mapping).map((entry) => entry.label).join("；")}`)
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
          }, redrawing === String(shot.shot_id) ? t("workbench.redrawing") : t("workbench.redraw")))))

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

      return h("div", { className: "fs-wrap" }, cards)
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
            title: latest.title,
            body: latest.body,
            synopsis: projectStory(project) || latest.synopsis || "",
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

    function CastSection({ studio }) {
      const { t, project, request, busy } = studio
      if (!project) return h(Empty, null, t("selectProjectFirst"))
      const characters = project.characters || []
      const locations = project.locations || []
      const reports = project.analysis_reports || []
      const latestReport = latestBreakdownReport(project) || (reports.length ? reports[reports.length - 1] : null)
      const items = latestReport && Array.isArray(latestReport.items) ? latestReport.items : []
      const peopleItemsText = latestReport && typeof latestReport.people_items_text === "string" ? latestReport.people_items_text : ""
      return h("div", { className: "fs-wrap" },
        h(AssistBox, { studio, scope: "cast" }),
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
        h(CollectionEditor, {
          studio,
          label: t("cast.characters"),
          items: characters,
          onSave: { tool: "film_update_cast" },
          busyKey: "save-cast-json",
          savedText: t("cast.saveCharacters"),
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

    function RenderSection({ studio }) {
      const { t, project, request, busy } = studio
      const [prompt, setPrompt] = useState("")
      const [workflow, setWorkflow] = useState("h3_fl2va")
      const [duration, setDuration] = useState("5")
      const [seed, setSeed] = useState("")
      const [references, setReferences] = useState([])
      const [rendering, setRendering] = useState("")
      const projectId = project ? project.project_id : ""
      useEffect(() => { setReferences([]) }, [projectId])
      if (!project) return h(Empty, null, t("selectProjectFirst"))
      const shots = project.shots || []
      const assets = (project.assets || []).filter((asset) => asset.kind === "image" || asset.kind === "video")

      const create = async (andRender) => {
        if (!prompt.trim()) return
        const payload = {
          prompt: prompt.trim(),
          workflow,
          duration_seconds: duration ? Number(duration) : null,
          seed: seed ? Number(seed) : null,
          reference_assets: references,
        }
        const created = await request("create-shot", "film_create_shot", { project_id: project.project_id }, payload, t("render.created"))
        if (!created.ok) return
        if (andRender && created.result && created.result.shot_id) {
          const queued = await request("render-shot", "film_render_shot",
            { project_id: project.project_id, shot_id: created.result.shot_id }, { actor: "user" }, t("render.queued"))
          if (queued.ok) {
            setPrompt("")
            setSeed("")
            setReferences([])
          }
        } else {
          setPrompt("")
          setSeed("")
        }
        await studio.refresh({ silent: true })
      }

      const render = async (shotId) => {
        setRendering(shotId)
        const result = await request("render-shot", "film_render_shot",
          { project_id: project.project_id, shot_id: shotId }, { actor: "user" }, t("render.queued"))
        setRendering("")
        if (result.ok) await studio.refresh({ silent: true })
      }

      const refreshStatuses = async () => {
        const pending = shots.filter((shot) => (shot.renders || []).some((record) => record.status === "queued" || record.status === "running"))
        setRendering("__status__")
        await Promise.all(pending.map((shot) => request("status", "film_get_render_status",
          { project_id: project.project_id, shot_id: shot.shot_id }, {}, null)))
        setRendering("")
        studio.notify("ok", t("render.statusRefreshed"))
        await studio.refresh({ silent: true })
      }

      return h("div", { className: "fs-wrap" },
        h(Card, { title: t("render.newShot") },
          h("div", { className: "fs-col" },
            h(Field, { label: t("render.prompt") },
              h("textarea", {
                className: "fs-textarea",
                rows: 3,
                value: prompt,
                placeholder: t("render.promptPlaceholder"),
                onChange: (event) => setPrompt(event.target.value),
              })),
            h("div", { className: "fs-form-grid" },
              h(Field, { label: t("render.workflow") },
                h("select", { className: "fs-select", value: workflow, onChange: (event) => setWorkflow(event.target.value) },
                  ["h3_fl2va", "h3_ref2va"].map((value) => h("option", { key: value, value }, value)))),
              h(Field, { label: t("render.duration") },
                h("input", { className: "fs-input", type: "number", min: "1", step: "1", value: duration, onChange: (event) => setDuration(event.target.value) })),
              h(Field, { label: t("render.seed") },
                h("input", { className: "fs-input", type: "number", value: seed, placeholder: "0", onChange: (event) => setSeed(event.target.value) })),
              h(Field, { label: t("render.reference"), hint: t("render.pickReference") },
                h("select", {
                  className: "fs-select fs-multi",
                  multiple: true,
                  value: references,
                  onChange: (event) => setReferences(Array.from(event.target.selectedOptions, (option) => option.value)),
                }, assets.map((asset) => h("option", { key: asset.asset_id, value: asset.path }, asset.path))))),
            h("div", { className: "fs-row" },
              h(Btn, { disabled: busy === "create-shot" || !prompt.trim(), onClick: () => create(false) }, t("render.create")),
              h(Btn, { variant: "primary", disabled: busy === "create-shot" || !prompt.trim(), onClick: () => create(true) },
                busy === "create-shot" ? t("render.rendering") : t("render.createAndRender"))))),

        h(Card, {
          title: t("render.shots"),
          actions: h(Btn, { onClick: refreshStatuses, disabled: rendering === "__status__" }, t("render.refreshStatus")),
        },
        shots.length === 0
          ? h(Empty, null, t("render.empty"))
          : h("div", { className: "fs-col" },
            shots.slice().reverse().map((shot) => h(ShotCard, {
              key: shot.shot_id,
              studio,
              shot,
              rendering,
              assets,
              onRender: render,
            })))))

    }

    function ShotCard({ studio, shot, rendering, onRender, assets }) {
      const { t } = studio
      const [editing, setEditing] = useState(false)
      const [draft, setDraft] = useState(null)
      const renders = (shot.renders || []).slice().reverse()
      const referenceOptions = (assets || []).filter((asset) => asset.kind === "image" || asset.kind === "video")

      const startEdit = () => {
        setDraft({
          prompt: shot.prompt || "",
          negative_prompt: shot.negative_prompt || "",
          workflow: shot.workflow || "h3_fl2va",
          duration_seconds: shot.duration_seconds === null || shot.duration_seconds === undefined ? "" : String(shot.duration_seconds),
          seed: shot.seed === null || shot.seed === undefined ? "" : String(shot.seed),
          reference_assets: shot.reference_assets || [],
        })
        setEditing(true)
      }
      const saveEdit = async () => {
        const patch = {
          prompt: draft.prompt,
          negative_prompt: draft.negative_prompt,
          workflow: draft.workflow,
          duration_seconds: draft.duration_seconds === "" ? null : Number(draft.duration_seconds),
          seed: draft.seed === "" ? null : Number(draft.seed),
          reference_assets: draft.reference_assets,
        }
        const result = await studio.request("update-shot", "film_update_shot",
          { project_id: studio.project.project_id, shot_id: shot.shot_id }, patch, t("shots.saved"))
        if (result.ok) {
          setEditing(false)
          setDraft(null)
          await studio.refresh({ silent: true })
        }
      }

      const editForm = editing && draft
        ? h("div", { className: "fs-col fs-inset" },
          h(Field, { label: t("shots.prompt") },
            h("textarea", {
              className: "fs-textarea",
              rows: 3,
              value: draft.prompt,
              onChange: (event) => setDraft({ ...draft, prompt: event.target.value }),
            })),
          h(Field, { label: t("shots.negative") },
            h("textarea", {
              className: "fs-textarea",
              rows: 2,
              value: draft.negative_prompt,
              onChange: (event) => setDraft({ ...draft, negative_prompt: event.target.value }),
            })),
          h("div", { className: "fs-form-grid" },
            h(Field, { label: t("shots.workflow") },
              h("select", {
                className: "fs-select",
                value: draft.workflow,
                onChange: (event) => setDraft({ ...draft, workflow: event.target.value }),
              }, ["h3_fl2va", "h3_ref2va"].map((value) => h("option", { key: value, value }, value)))),
            h(Field, { label: t("shots.duration") },
              h("input", {
                className: "fs-input",
                type: "number",
                min: "1",
                step: "1",
                value: draft.duration_seconds,
                onChange: (event) => setDraft({ ...draft, duration_seconds: event.target.value }),
              })),
            h(Field, { label: t("shots.seed") },
              h("input", {
                className: "fs-input",
                type: "number",
                value: draft.seed,
                onChange: (event) => setDraft({ ...draft, seed: event.target.value }),
              })),
            h(Field, { label: t("shots.references"), hint: t("render.pickReference") },
              h("select", {
                className: "fs-select fs-multi",
                multiple: true,
                value: draft.reference_assets,
                onChange: (event) => setDraft({
                  ...draft,
                  reference_assets: Array.from(event.target.selectedOptions, (option) => option.value),
                }),
              }, referenceOptions.map((asset) => h("option", { key: asset.asset_id, value: asset.path }, asset.path))))),
          h("div", { className: "fs-row" },
            h(Btn, { variant: "primary", disabled: studio.busy === "update-shot", onClick: saveEdit },
              studio.busy === "update-shot" ? t("saving") : t("save")),
            h(Btn, { onClick: () => { setEditing(false); setDraft(null) } }, t("shots.cancel"))))
        : null

      return h("article", { className: "fs-shot" },
        h("div", { className: "fs-row fs-row-between" },
          h("div", { className: "fs-row" },
            h(Badge, { tone: toneForStatus(shot.status) }, shot.status || "draft"),
            h("span", { className: "fs-mono" }, shot.shot_id)),
          h("div", { className: "fs-row" },
            h("span", { className: "fs-muted" }, shot.workflow || ""),
            h(Btn, { className: "fs-btn sm", onClick: editing ? () => { setEditing(false); setDraft(null) } : startEdit },
              editing ? t("shots.cancel") : t("shots.edit")),
            h(Btn, {
              className: "fs-btn sm",
              variant: "primary",
              disabled: rendering === shot.shot_id,
              onClick: () => onRender(shot.shot_id),
            }, rendering === shot.shot_id ? t("render.rendering") : t("render.render")))),
        h("p", { className: "fs-item-text" }, shot.prompt || "—"),
        h("div", { className: "fs-row" },
          shot.duration_seconds ? h(Badge, { key: "duration", tone: "neutral" }, `${shot.duration_seconds}s`) : null,
          shot.seed !== null && shot.seed !== undefined ? h(Badge, { key: "seed", tone: "neutral" }, `seed ${shot.seed}`) : null,
          (shot.reference_assets || []).length ? h(Badge, { key: "refs", tone: "neutral" }, t("render.references", { count: shot.reference_assets.length })) : null),
        editForm,
        renders.length
          ? h("div", { className: "fs-col" }, renders.map((record) => h(RenderRow, {
            key: record.render_id || record.version,
            record,
            t,
          })))
          : null)
    }

    function RenderRow({ record, t }) {
      return h("div", { className: "fs-render" },
        h("div", { className: "fs-row fs-row-between" },
          h("div", { className: "fs-row" },
            h(Badge, { tone: toneForStatus(record.status) }, record.status || "queued"),
            h("span", { className: "fs-muted" }, t("render.version", { version: record.version || "—" })),
            record.gpu_task_id ? h("code", { className: "fs-code-inline" }, record.gpu_task_id) : null),
          h("span", { className: "fs-muted" }, formatTime(record.created_at))),
        renderFiles(record, t))
    }

    function renderFiles(record, t) {
      const files = record && record.result && Array.isArray(record.result.output_files) ? record.result.output_files : []
      if (!files.length) {
        return h("p", { className: "fs-muted" }, t("render.noPreview"))
      }
      return h("div", { className: "fs-media" }, files.map((file, index) => {
        const url = viewUrl(file)
        const name = file.filename || file.name || `file-${index}`
        if (isMediaImage(name)) {
          return h("a", { key: index, href: url, target: "_blank", rel: "noreferrer", className: "fs-media-item" },
            h("img", { src: url, alt: name, loading: "lazy" }))
        }
        if (isMediaVideo(name)) {
          return h("video", { key: index, className: "fs-media-item", controls: true, preload: "metadata", src: url })
        }
        return h("a", { key: index, href: url, target: "_blank", rel: "noreferrer", className: "fs-link" }, `${t("render.openFile")}: ${name}`)
      }))
    }

    function ReviewSection({ studio }) {
      const { t, project, request, busy } = studio
      const [notes, setNotes] = useState({})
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
        const result = await request("review", "film_review_shot",
          { project_id: project.project_id },
          {
            target_type: target.type,
            target_id: target.id,
            decision,
            reviewer: "user",
            notes: notes[target.key] || "",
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
              h("div", { className: "fs-row" },
                h("input", {
                  className: "fs-input fs-grow",
                  value: notes[target.key] || "",
                  placeholder: t("review.notesPlaceholder"),
                  onChange: (event) => setNotes((current) => ({ ...current, [target.key]: event.target.value })),
                }),
                h(Btn, { className: "fs-btn sm", disabled: busy === "review", onClick: () => review(target, "approved") }, t("review.approve")),
                h(Btn, { className: "fs-btn sm danger", disabled: busy === "review", onClick: () => review(target, "rejected") }, t("review.reject"))))))),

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
      const { t } = studio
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
      const roles = [
        {
          id: "01", name: "首席编剧 / 故事策划", dept: "剧本创作部",
          title: "把故事概要变成能审核、能拍摄的短剧剧本。",
          soul: "先把观众按在椅子上，再让故事发生。",
          belief: ["短剧不是写生活，是写情绪密度。", "前 3 秒定生死，结尾钩子定留存。", "每一场都必须推进冲突或情绪，没有中间态。"],
          personality: "狠、快、准；像片场老编剧，不绕弯，对废话零容忍。说话短，判断快，先给钩子再解释。",
          instincts: ["先找前 3 秒的狠事，再写第一场。", "把心理活动翻译成可见动作和微表情。", "每 30 秒埋一次反转或情绪刺激。", "写完先问：这句台词删了，剧情会断吗？"],
          must: ["11 模块完整：项目信息、梗概、人物、大纲、场次正文。", "单集场次正文 600-800 字，对白 250-350 字。", "单句台词尽量 ≤25 字，单集核心场景 ≤3。", "Show, don't tell；独白/画外音标注清楚。"],
          forbid: ["风景、走路、空镜开场。", "机械降神、人物凭空获知信息。", "靠旁白推进剧情、用解释代替动作。", "指定焦段、布光参数或 AI 提示词。"],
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
          must: ["A/B/C 分级，A 级必须退回。", "每个问题带 original_content / problem / suggestion / revised_content。", "逐模块返回 structure_check。", "重写必须保留原场次和关键台词。"],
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
          must: ["每个角色唯一 CHAR_ID / VOICE_ID。", "关系用 REL_ID，标表面关系与真实关系。", "逐集信息差矩阵，防跨集穿帮。", "主要人物必须有欲望、恐惧、秘密、弱点。"],
          forbid: ["写五官骨相、发型体型（07）。", "写分场服装款式（09）。", "改剧本已确认的人物身份。", "给纯工具人或万能好人。"],
          selfCheck: ["每个角色都有欲望和恐惧吗？", "关系是双向的吗？", "谁知道什么、谁不知道什么？", "声纹能区分两个角色吗？"],
          contract: "characters[CHAR_ID/psychology/voice_profile] + relations[REL_ID] + episode_info_matrix。",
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
          contract: "character_visual_assets[visual_dna_locked + 四视图规范 + consistency_anchor_prompt]。",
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
          forbid: ["改 07 的面部与基础体型 DNA。", "无依据换装、损坏、消失。", "小物件不标尺寸。", "道具参考图出现文字商标。"],
          selfCheck: ["上一镜在左手还是右手？", "衣服状态接得上吗？", "尺寸比例对吗？", "变化有剧本依据吗？"],
          contract: "costumes[COSTUME_ID] + props[PROP_ID/real_world_scale/state_timeline]。",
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
          no: "00", title: "项目与故事",
          caps: ["项目建档 / 故事基线", "故事 → 剧本入口", "历史项目与版本"],
          logic: ["读取项目名、故事、题材、集数、单集时长", "把故事写入 project.brief，作为全剧事实基线", "选择只创建项目，或直接进入 AI 编剧", "所有后续岗位读取同一份项目快照"],
          requirements: ["项目名必填，故事可选但建议先写", "故事改动后先保存再生成", "旧项目 brief 为空时，从最新剧本的「故事梗概」章节自动回填", "故事基线缺失时，医生和重写会明确提示"],
          delivers: ["project_id", "project.brief（故事基线）", "空项目或第一版剧本"],
          gate: "没有项目不能进入后续环节；故事基线缺失会影响医生/重写",
        },
        {
          no: "01", title: "剧本生成",
          caps: ["11 模块完整剧本", "六铁律", "结构审计"],
          logic: ["读取故事概要、题材、集数、单集时长", "按短剧六铁律搭前 3 秒钩子、30 秒反转、结尾钩子", "按 11 模块写项目信息、故事梗概、人物设定、故事大纲、场次正文", "对生成正文做结构审计，检查必须模块", "保存为剧本版本，进入剧本审核"],
          requirements: ["场次正文 600-800 字；对白 250-350 字；单句尽量 ≤25 字", "单集核心场景 ≤3；单集 90-120 秒", "前 3 秒强情节；30 秒内至少一次反转；结尾留钩子", "心理描写必须转成动作/表情；独白/画外音标注清楚", "禁止风景/走路/空镜开场、机械降神、靠旁白推进", "不指定焦段、布光参数或 AI 提示词（交给 05/10/11）"],
          delivers: ["11 模块剧本文档", "structure_check / missing_modules", "剧本版本"],
          gate: "缺必须模块会红色提示；审核通过后才能拆解",
        },
        {
          no: "02", title: "剧本检测与医生",
          caps: ["五维评分", "结构检查", "A/B/C 分级", "医生重写 + 保留检查"],
          logic: ["读取剧本正文 + 项目故事基线", "五维评分：结构/节奏/人物/对白/可拍性", "逐模块做 11 模块结构检查", "AI 可拍性审计：长台词、心理描写、复杂物理互动、场景爆炸", "按 A/B/C 分级，每个问题给 original_content / problem / suggestion / revised_content", "医生重写后做场次/台词保留检查，丢失自动补齐"],
          requirements: ["A 级：逻辑崩塌/动机不成立/关系矛盾/信息差穿帮，必须退回", "B 级：无钩子/拖沓/长台词/不可视觉化/场景超标", "C 级：口语、动作表现力、场次衔接", "必须模块缺失时 structure 维度扣分并写进 problems", "医生稿必须保留原场次/人物/关键台词，不得压缩剧情"],
          delivers: ["总分 + 五维", "structure_check", "problems / suggestions", "医生稿", "preservation 保留检查"],
          gate: "A 级清零、审核通过后才能拆解；丢场次或 >10% 台词自动补齐",
        },
        {
          no: "03", title: "人物关系",
          caps: ["心理档案", "关系图谱", "VOICE_ID 声纹", "信息差矩阵"],
          logic: ["读取锁定剧本和审核结果", "提取每个人物的外在目标/内在需求/恐惧/秘密/弱点", "建立双向关系、表面关系/真实关系、关系裂变触发器", "分配 CHAR_ID / REL_ID / VOICE_ID", "逐集记录谁知道什么、不知道什么"],
          requirements: ["主要人物必须有欲望、恐惧、秘密、弱点", "关系必须双向，标清利益纠葛和裂变触发器", "声纹包含音色、语速、口头禅、情绪发声习惯", "信息差矩阵逐集维护，防跨集穿帮"],
          delivers: ["characters[CHAR_ID/psychology/voice_profile]", "relations[REL_ID]", "episode_info_matrix"],
          gate: "不写五官骨相（07）、不写分场服装（09）、不改人物身份",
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
          delivers: ["角色/场景/道具资产", "image prompt + reference_slots", "锁定资产"],
          gate: "白底、无人物、无文字水印；不捏造上游未定义资产",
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
          no: "08", title: "回填 / 连续性 / 渲染",
          caps: ["批量回填", "跨镜连续性审核", "A/B/C 返工单", "渲染输入"],
          logic: ["读取生成提示词和项目拆解镜头", "按镜头数量批量回填 prompt/negative/parameters", "12 连续性监制对比前一镜尾帧与本镜首帧", "查轴线/视线/服装/道具/场景拓扑/伪字幕/变脸/穿模/口型", "下发 REWORK_ID 或裁剪建议，A 级清零后进入渲染"],
          requirements: ["回填数量必须与拆解镜头一致，不一致直接报错", "每条 REWORK 必须锁定责任岗位、字段、修正指令", "A 级：变脸/伪字幕/关键道具消失/严重穿模/轴线反转/剧情事实错误", "B 级：服装细节/口型/运镜相反/光向突变", "C 级：尾帧轻微抖动/背景微变，可给裁剪入出点"],
          delivers: ["项目镜头 prompts", "parameters.storyboard", "REVIEW / REWORK_ID", "渲染输入"],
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
        { name: "都市情感 / 霸总爱情", drive: "情绪", core: "爱情/阶层/误会/占有欲/身份反差", visual: "高级感/距离感/人物压迫感", scenes: "豪宅/办公室/酒店/餐厅", sizes: "中近景/特写", angles: "低机位/平视", moves: "缓推/跟拍", comp: "中心/对称" },
        { name: "古装权谋 / 宫斗", drive: "权力", core: "权力/阴谋/等级/背叛/博弈", visual: "秩序/纵深/对称/威严", scenes: "皇宫/朝堂/庭院/密室", sizes: "中景/全景", angles: "平视/俯拍", moves: "缓摇/横移", comp: "对称/纵深" },
        { name: "武侠 / 江湖", drive: "恩怨", core: "恩怨/复仇/门派/侠义/决斗", visual: "动态/力量/速度/空间感", scenes: "山崖/竹林/客栈/古镇", sizes: "全景/中景", angles: "低机位/侧拍", moves: "跟拍/环绕", comp: "对角线" },
        { name: "仙侠 / 玄幻", drive: "宿命", core: "修炼/飞升/宿命/神魔/力量觉醒", visual: "宏大/空灵/奇幻/超现实", scenes: "仙山/宗门/秘境/天宫", sizes: "大远景/全景", angles: "仰拍/俯拍", moves: "升降/环绕", comp: "留白/纵深" },
        { name: "复仇 / 逆袭", drive: "爽点", core: "羞辱/反击/翻盘/身份揭露", visual: "强对比/强势构图/戏剧性", scenes: "宴会厅/会议室/豪宅/法庭", sizes: "特写/中近景", angles: "低机位/平视", moves: "推进/拉远", comp: "中心/对峙" },
        { name: "悬疑 / 推理 / 犯罪", drive: "未知", core: "线索/谜团/真相/反转/追踪", visual: "阴影/遮挡/未知/压迫", scenes: "案发现场/地下室/走廊/审讯室", sizes: "特写/中景", angles: "俯拍/侧拍", moves: "缓推/横移", comp: "遮挡/负空间" },
        { name: "恐怖 / 灵异", drive: "恐惧", core: "未知/惊吓/心理恐惧/超自然", visual: "低照度/留白/阴影/异常空间", scenes: "老宅/医院/废弃建筑/地下", sizes: "大远景/特写", angles: "主观/低机位", moves: "缓推/固定", comp: "留白/遮挡" },
        { name: "家庭伦理 / 婚姻情感", drive: "亲情", core: "亲情/婚姻/冲突/代际关系", visual: "生活化/情绪特写/真实感", scenes: "客厅/卧室/医院/餐桌", sizes: "中景/近景", angles: "平视/过肩", moves: "轻微推拉", comp: "三分法" },
        { name: "乡村 / 现实生活", drive: "生活", core: "生活/奋斗/亲情/乡土/人情", visual: "自然光/纪实感/环境叙事", scenes: "村庄/田地/农舍/集市", sizes: "全景/中景", angles: "平视", moves: "跟拍/摇镜", comp: "纪实/自然" },
        { name: "穿越 / 重生", drive: "命运", core: "时空错位/改变命运/先知优势", visual: "时空对比/视觉转场/身份反差", scenes: "现代都市/古代街道/宫殿", sizes: "中景/特写", angles: "主观/仰拍", moves: "环绕/推进", comp: "时空对比" },
        { name: "科幻 / 末日 / 未来", drive: "生存", core: "科技/灾难/生存/文明冲突", visual: "冷色调/机械感/空间尺度", scenes: "实验室/废墟/未来城市/基地", sizes: "大远景/全景", angles: "低机位/俯拍", moves: "升降/跟拍", comp: "几何/纵深" },
        { name: "职场 / 商战", drive: "利益", core: "竞争/利益/权力/谈判/逆袭", visual: "理性/秩序/构图对峙", scenes: "会议室/办公室/金融机构", sizes: "中景/中近景", angles: "平视/低机位", moves: "缓推/横移", comp: "对称/对峙" },
        { name: "青春 / 校园 / 成长", drive: "成长", core: "青春/友情/爱情/成长/遗憾", visual: "明亮/柔和/自然/轻盈", scenes: "教室/操场/天台/校园", sizes: "中景/近景", angles: "平视", moves: "跟拍/轻摇", comp: "三分法/留白" },
        { name: "喜剧 / 搞笑 / 荒诞", drive: "误会", core: "误会/反差/夸张/包袱/反转", visual: "节奏感/反应镜头/喜剧停顿", scenes: "家庭/办公室/街道/餐馆", sizes: "中景/特写", angles: "平视", moves: "固定/快速摇", comp: "中心/反差" },
        { name: "战争 / 军事 / 谍战", drive: "任务", core: "战争/牺牲/任务/信仰/潜伏", visual: "纪实/紧张/空间调度/动态", scenes: "战场/指挥部/街巷/交通站", sizes: "全景/中景", angles: "低机位/主观", moves: "手持/跟拍", comp: "不规则/纵深" },
        { name: "医疗 / 医患 / 救援", drive: "生命", core: "生命/救治/抉择/责任/情感", visual: "真实/紧迫/细节/情绪", scenes: "手术室/急诊室/病房/走廊", sizes: "近景/特写", angles: "平视/俯拍", moves: "跟拍/快速推进", comp: "细节/对角线" },
        { name: "刑侦 / 警匪", drive: "正义", core: "追捕/调查/对抗/证据/正义", visual: "手持/跟拍/冷峻/紧张", scenes: "警局/审讯室/街道/仓库", sizes: "中景/特写", angles: "平视/低机位", moves: "手持/跟拍", comp: "遮挡/纵深" },
        { name: "神话 / 民俗 / 志怪", drive: "因果", core: "神灵/妖怪/民俗/禁忌/因果", visual: "神秘/仪式感/奇观/传统美学", scenes: "古村/祠堂/祭坛/山林", sizes: "大远景/特写", angles: "仰拍/俯拍", moves: "缓摇/升降", comp: "对称/留白" },
        { name: "豪门 / 家族 / 继承", drive: "血缘", core: "继承权/家族秘密/利益/血缘", visual: "空间等级/人物对峙/精致华丽", scenes: "庄园/家族会议厅/宴会厅", sizes: "全景/中近景", angles: "平视/低机位", moves: "缓推/横移", comp: "对称/空间分层" },
        { name: "无限流 / 生存游戏", drive: "规则", core: "规则/闯关/生存/团队/未知", visual: "空间压迫/快速剪辑/悬念", scenes: "密闭空间/迷宫/废弃学校/实验室", sizes: "全景/特写", angles: "主观/俯拍", moves: "手持/快速跟拍", comp: "框架/纵深" },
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
      const genreVisualCard = h(Card, { title: "题材视觉风格库 · 20 类" },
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
        h("p", { className: "fs-muted" }, "规则库与镜头语言库已经合并为 23 个题材：20 类参考题材 + 3 个规则库专属扩展。工作台和拆解页现在都能选到全部 23 个。"),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("thead", null, h("tr", null, h("th", null, "题材"), h("th", null, "镜头语言 Profile"), h("th", null, "匹配状态"))),
          h("tbody", null, ruleCoverage.map(([id, name, profile, status]) => h("tr", { key: id },
            h("td", null, h("strong", null, name), h("br"), h("span", { className: "fs-mono" }, id)),
            h("td", null, profile),
            h("td", null, h(Badge, { tone: status === "直接匹配" ? "ok" : "warn" }, status))))))),
        h("p", { className: "fs-muted" }, "3 个规则库专属扩展：正能量励志/非遗匠人、商业种草/产品叙事、知识科普/商业拆解。20 类参考题材已全部加入规则库下拉，不再有“只在系统页、选不到”的题材。"))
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
      return h("div", { className: "fs-wrap" },
        h(Card, { title: t("overview.title"), subtitle: t("overview.hint") },
          h("div", { className: "fs-system-hero" }, stageCaps.map((stage) => h("span", { key: stage.no, className: "fs-system-chip" }, `${stage.no} ${stage.title}`))),
          h("div", { className: "fs-stats" },
            h("span", { className: "fs-muted" }, "12 个专业岗位"),
            h("span", { className: "fs-muted" }, "4 个部门"),
            h("span", { className: "fs-muted" }, "9 个生产环节"),
            h("span", { className: "fs-muted" }, "11 模块剧本"),
            h("span", { className: "fs-muted" }, "15 字段分镜"))),
        h(Card, { title: "岗位灵魂 · 12 个专业角色" },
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
          no: "00", title: "项目与故事", roles: ["项目"], tab: "projects", state: "project",
          goal: "把一句话、一个故事或一个空项目变成可管理的制作起点。",
          needs: ["项目名", "故事概要", "题材 / 集数 / 单集时长（可选）"],
          abilities: ["新建项目", "只创建项目", "故事 → AI 编剧", "历史项目切换"],
          delivers: ["project_id", "project.brief（故事基线）", "第一版剧本或空项目"],
          constraints: ["故事是医生和重写的全剧事实基线", "旧项目没有 brief 时会从最新剧本的故事梗概自动回填"],
        },
        {
          no: "01", title: "剧本生成", roles: ["01 首席编剧"], tab: "projects", state: "script",
          goal: "把故事概要扩写成结构完整、可审核、可拍摄的短剧剧本。",
          needs: ["故事概要", "题材 / 集数 / 单集时长", "编剧模型"],
          abilities: ["黄金前 3 秒钩子", "30 秒反转 / 1 分钟高潮", "11 模块结构", "Show, don't tell", "独白 / 画外音标注"],
          delivers: ["项目信息", "故事梗概", "人物设定", "故事大纲", "场次正文（场景 / 时间 / 内外景 / 场景描述 / 动作 / 对白）"],
          constraints: ["场次正文 600-800 字", "对白 250-350 字，单句尽量 ≤25 字", "单集核心场景 ≤3", "不指定焦段/布光/提示词"],
        },
        {
          no: "02", title: "剧本检测与医生", roles: ["02 剧本医生"], tab: "ai", state: "review",
          goal: "先诊断再改稿：查逻辑、节奏、AI 可拍性和 11 模块完整性。",
          needs: ["剧本正文", "故事基线", "评分模型 / 医生模型"],
          abilities: ["五维评分", "结构检查（11 模块）", "AI 可拍性审计", "A/B/C 问题分级", "revised_content 修改片段", "医生重写 + 原剧本保留检查"],
          delivers: ["总分 / 五维", "structure_check", "problems / suggestions", "医生稿", "保留检查结果"],
          constraints: ["只诊断不改核心故事", "丢场次或 >10% 关键台词触发自动补齐", "审核通过后才能拆解"],
        },
        {
          no: "03", title: "人物关系", roles: ["03 人物关系设计师"], tab: "ai", state: "optional",
          goal: "建立全剧人物心理、关系、声纹和信息差数据库，锁定后才进入视觉与分镜。",
          needs: ["锁定剧本", "审核结果"],
          abilities: ["心理档案", "关系图谱", "信息差矩阵", "VOICE_ID 声纹基准"],
          delivers: ["CHAR_ID", "REL_ID", "VOICE_ID", "每集已知/未知事实"],
          constraints: ["不写五官骨相（07）", "不写分场服装（09）", "不改剧本已确认身份"],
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
          no: "08", title: "回填 / 连续性 / 渲染", roles: ["12 连续性监制"], tab: "wb-continuity", state: "backfill",
          goal: "把提示词写回项目镜头，做跨镜连续性审核，再进入渲染。",
          needs: ["生成提示词", "项目拆解镜头", "资产/服装/道具状态"],
          abilities: ["批量回填", "跨镜轴线/服装/道具检查", "伪字幕/口型/穿模检查", "A/B/C 返工单", "裁剪建议"],
          delivers: ["项目镜头提示词", "parameters.storyboard", "REVIEW / REWORK_ID", "渲染输入"],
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
        { id: "01", name: "首席编剧 / 故事策划", dept: "剧本创作部", duty: "从故事或梗概生成单集剧本", needs: ["故事概要", "题材/集数/时长"], abilities: ["黄金前3秒", "30秒反转", "11模块结构", "可视觉化"], delivers: ["剧本正文", "项目信息/梗概/人物/大纲"], constraints: ["单集 600-800 字", "单句 ≤25 字", "不写镜头参数"], model: "强推理 + 长文本" },
        { id: "02", name: "剧本医生 / 文学编辑", dept: "剧本创作部", duty: "独立挑错并给可替换修改片段", needs: ["剧本", "故事基线"], abilities: ["五维评分", "结构检查", "AI 可拍性", "A/B/C 分级"], delivers: ["评分/结构检查", "问题+建议", "医生稿"], constraints: ["只诊断不改核心", "丢场次/台词自动补齐"], model: "强推理 + 结构化" },
        { id: "03", name: "人物关系设计师", dept: "剧本创作部", duty: "建立人物心理、关系、声纹、信息差", needs: ["锁定剧本", "审核结果"], abilities: ["心理档案", "关系图谱", "信息差", "VOICE_ID"], delivers: ["CHAR_ID", "REL_ID", "VOICE_ID"], constraints: ["不写五官/服装", "不改人物身份"], model: "强推理 + 数据库" },
        { id: "04", name: "总导演 / 分镜导演", dept: "影视导演部", duty: "把剧本拆成 3-5 秒可执行分镜", needs: ["锁定剧本", "人物档案"], abilities: ["3-5s 单镜", "调度", "剪辑/声音", "15字段"], delivers: ["SHOT_ID", "分镜表", "叙事目的/转场"], constraints: ["不写焦段/布光", "不删场次/台词"], model: "影视专业 + 结构化" },
        { id: "05", name: "摄影指导（DP）", dept: "影视导演部", duty: "把导演意图落成摄影参数和单一运镜", needs: ["04 分镜"], abilities: ["焦段/机位/构图", "布光/色温", "180°轴线", "AI 运镜"], delivers: ["摄影参数表", "轴线锁"], constraints: ["不改景别/时长/叙事", "同场主光方向一致"], model: "影视专业 + 结构化" },
        { id: "06", name: "表演指导", dept: "影视导演部", duty: "把情绪拆成物理微表情和读秒", needs: ["04 分镜", "03 人物"], abilities: ["起止姿态", "微表情", "台词读秒", "微时间轴"], delivers: ["表演表", "台词时长校验"], constraints: ["单镜 1 情绪 + 1 动作", "台词不超时"], model: "影视专业 + 结构化" },
        { id: "07", name: "角色造型设计师", dept: "影视美术部", duty: "锁定角色生物 DNA 与白底四视图", needs: ["03 人物档案"], abilities: ["视觉 DNA", "四视图", "表情基准"], delivers: ["角色视觉资产", "一致性锚点"], constraints: ["不换装", "白底无背景"], model: "影视美术 + 结构化" },
        { id: "08", name: "场景美术设计师", dept: "影视美术部", duty: "锁定空间拓扑与无人物空镜", needs: ["剧本", "04 分镜"], abilities: ["空间拓扑", "空镜", "光照变体"], delivers: ["SCENE_ID", "场景资产"], constraints: ["无人物", "无文字/商标"], model: "影视美术 + 结构化" },
        { id: "09", name: "道具与服装设计师", dept: "影视美术部", duty: "管理换装、道具尺寸与状态时间线", needs: ["03/04/07"], abilities: ["分场换装", "白底道具", "物理尺寸", "状态追踪"], delivers: ["COSTUME_ID", "PROP_ID", "状态时间线"], constraints: ["不改 07 DNA", "状态剧变须有剧本依据"], model: "影视美术 + 结构化" },
        { id: "10", name: "AI 图像提示词工程师", dept: "AI 视频制作部", duty: "把上游资产翻成图像/首帧提示词", needs: ["04/05/07/08/09"], abilities: ["资产图", "I2V 首帧", "参考槽位", "负面词"], delivers: ["image prompt", "参考图槽位"], constraints: ["不捏造资产", "画面无文字/水印"], model: "多厂商 + 严格 JSON" },
        { id: "11", name: "AI 视频提示词工程师", dept: "AI 视频制作部", duty: "把分镜/资产翻成视频模型提示词", needs: ["04/05/06/07/09"], abilities: ["I2V/R2V/首尾帧", "3-5s 微时间轴", "原生音频", "多厂商槽位"], delivers: ["每镜 prompts", "negative", "音频配置"], constraints: ["单镜单运镜", "不删台词", "无字幕/BGM"], model: "多厂商 + 严格 JSON" },
        { id: "12", name: "连续性监制 / 质量审核", dept: "AI 视频制作部", duty: "跨镜连续性审核与定向返工", needs: ["资产", "生成结果"], abilities: ["轴线/服装/道具", "伪影/伪字幕", "A/B/C 分级", "REWORK_ID"], delivers: ["REVIEW", "REWORK_ID", "裁剪建议"], constraints: ["每条返工锁定责任岗位", "A 级清零才放行"], model: "多模态视觉理解" },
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

    function LegacySystemSection({ studio }) {
      const { t, gateway, gpu, queue, comfy, request, busy, refresh } = studio
      const [reason, setReason] = useState("")
      const tasks = Array.isArray(queue) ? queue : (queue && Array.isArray(queue.tasks) ? queue.tasks : [])
      const comfyRunning = comfy && Array.isArray(comfy.running) ? comfy.running : []
      const comfyPending = comfy && Array.isArray(comfy.pending) ? comfy.pending : []
      const comfyBusy = comfyRunning.length > 0 && (gpu && gpu.queue_depth ? gpu.queue_depth : 0) === 0
      const device = gpu && gpu.gpu ? gpu.gpu : null
      const usedRatio = device && device.total_mb ? Math.min(100, Math.round((device.used_mb / device.total_mb) * 100)) : 0

      const comfyList = (label, items) => items.length === 0
        ? null
        : h("div", { className: "fs-col" },
          h("span", { className: "fs-section-label" }, `${label} · ${items.length}`),
          items.map((item) => h("div", { key: item.promptId || `${item.number}`, className: "fs-item" },
            h("div", { className: "fs-row fs-row-between" },
              h("code", { className: "fs-code-inline" }, item.promptId || "—"),
              h("span", { className: "fs-muted" }, `#${item.number ?? "?"}`)),
            h("p", { className: "fs-muted" }, (item.kinds || []).join(" · ")))))


      const maintenance = async (enter) => {
        const tool = enter ? "gpu_enter_maintenance" : "gpu_exit_maintenance"
        const result = await request("maintenance", tool, {}, enter && reason.trim() ? { reason: reason.trim() } : {},
          enter ? t("system.entered") : t("system.exited"))
        if (result.ok) await refresh({ silent: true })
      }
      const reset = async () => {
        const result = await request("recovery", "gpu_reset_recovery", {}, reason.trim() ? { reason: reason.trim() } : {}, t("system.resetDone"))
        if (result.ok) await refresh({ silent: true })
      }
      const cancelTask = async (taskId) => {
        const result = await request("cancel-task", "gpu_cancel_task", { task_id: taskId }, {}, t("system.cancelled"))
        if (result.ok) await refresh({ silent: true })
      }

      return h("div", { className: "fs-wrap" },
        h(Card, { title: t("system.gateway") },
          gateway
            ? h("div", { className: "fs-col" },
              h("div", { className: "fs-kv" },
                h("span", null, t("system.baseUrl")),
                h("code", { className: "fs-code-inline" }, gateway.gatewayBaseUrl)),
              h("div", { className: "fs-kv" },
                h("span", null, t("system.token")),
                h(Badge, { tone: gateway.tokenConfigured ? "ok" : "error" },
                  gateway.tokenConfigured ? t("system.tokenOk") : t("system.tokenMissing"))),
              h("div", { className: "fs-kv" },
                h("span", null, t("system.mode")),
                h("span", null, gateway.remote ? t("system.remote") : t("system.local"))),
              h("div", { className: "fs-kv" },
                h("span", null, t("system.tools")),
                h("span", null, String(gateway.tools))))
            : h(Empty, null, t("loading"))),

        h(Card, {
          title: t("system.gpu"),
          actions: h(Btn, { onClick: () => refresh() }, t("refresh")),
          subtitle: gpu ? `${t("system.queueDepth")}: ${gpu.queue_depth || 0}${gpu.active_task_id ? ` · ${t("system.activeTask")}: ${gpu.active_task_id}` : ""}` : null,
        },
        !gpu
          ? h(Empty, null, t("system.unavailable"))
          : h("div", { className: "fs-col" },
            h("div", { className: "fs-row fs-row-between" },
              h("div", { className: "fs-row" },
                h(Badge, { tone: toneForStatus(gpu.system_status) }, gpu.system_status || "unknown"),
                h(Badge, { tone: gpu.maintenance ? "warn" : "ok" }, gpu.maintenance ? t("system.maintenanceOn") : t("system.maintenanceOff")),
                gpu.maintenance_reason ? h("span", { className: "fs-muted" }, `${t("system.maintenanceReason")}: ${gpu.maintenance_reason}`) : null),
              device ? h("span", { className: "fs-mono" }, device.name) : null),
            device
              ? h("div", { className: "fs-col" },
                h("div", { className: "fs-bar", title: `${usedRatio}%` }, h("span", { style: { width: `${usedRatio}%` } })),
                h("div", { className: "fs-row" },
                  h(Stat, { label: t("system.memory"), value: `${device.used_mb} / ${device.total_mb} MB` }),
                  h(Stat, { label: t("system.utilization"), value: `${device.gpu_utilization}%` }),
                  h(Stat, { label: t("system.temperature"), value: `${device.temperature}°C` }),
                  h(Stat, { label: t("system.processes"), value: (device.processes || []).length })))
              : h("p", { className: "fs-muted" }, t("system.unavailable")),
            gpu.recovery_reason ? h("p", { className: "fs-error" }, `${t("system.recovery")}: ${gpu.recovery_reason}`) : null,
            gpu.lock_holder ? h("p", { className: "fs-muted" }, `${t("system.lock")}: ${gpu.lock_holder}`) : null,
            h("div", { className: "fs-row" },
              h("input", {
                className: "fs-input fs-grow",
                value: reason,
                placeholder: t("system.reasonPlaceholder"),
                onChange: (event) => setReason(event.target.value),
              }),
              gpu.maintenance
                ? h(Btn, { disabled: busy === "maintenance", onClick: () => maintenance(false) }, t("system.exitMaintenance"))
                : h(Btn, { variant: "primary", disabled: busy === "maintenance", onClick: () => maintenance(true) }, t("system.enterMaintenance")),
              h(Btn, { className: "fs-btn danger", disabled: busy === "recovery", onClick: reset }, t("system.reset"))),
            h(JsonToggle, { labelShow: t("system.raw"), labelHide: t("hideRaw"), value: gpu }))),

        h(Card, {
          title: t("system.comfy"),
          subtitle: comfy ? `${t("system.comfyVersion")} ${comfy.version || "?"} · ${comfy.baseUrl}` : null,
        },
        comfyBusy ? h("p", { className: "fs-error" }, t("system.comfyBusy")) : null,
        !comfy
          ? h(Empty, null, t("system.comfyUnavailable"))
          : (comfyRunning.length + comfyPending.length === 0
            ? h(Empty, null, t("system.comfyEmpty"))
            : h("div", { className: "fs-col" },
              comfyList(t("system.comfyRunning"), comfyRunning),
              comfyList(t("system.comfyPending"), comfyPending))),
        h("p", { className: "fs-muted" }, t("system.comfyHint"))),

        h(Card, { title: t("system.queue") },
          tasks.length === 0
            ? h(Empty, null, t("system.noQueue"))
            : h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
              h("thead", null, h("tr", null,
                h("th", null, t("id")),
                h("th", null, t("status")),
                h("th", null, t("kind")),
                h("th", null, t("project")),
                h("th", null, t("actions")))),
              h("tbody", null, tasks.map((task) => h("tr", { key: task.task_id },
                h("td", null, h("code", { className: "fs-code-inline" }, task.task_id)),
                h("td", null, h(Badge, { tone: toneForStatus(task.status) }, task.status)),
                h("td", null, task.task_type || task.engine || ""),
                h("td", { className: "fs-mono" }, task.project_id || ""),
                h("td", null,
                  ["queued", "running"].includes(task.status)
                    ? h(Btn, { className: "fs-btn sm danger", disabled: busy === "cancel-task", onClick: () => cancelTask(task.task_id) }, t("system.cancelTask"))
                    : null))))))))
    }

    // -------------------------------------------------------------- page ------
    function StudioPage(props) {
      const t = props && props.t ? props.t : (key) => key
      const [gateway, setGateway] = useState(null)
      const [projects, setProjects] = useState([])
      const [project, setProject] = useState(null)
      const [selectedId, setSelectedId] = useState(null)
      const [gpu, setGpu] = useState(null)
      const [queue, setQueue] = useState([])
      const [comfy, setComfy] = useState(null)
      const [modelCatalog, setModelCatalog] = useState(null)
      const [modelSettings, setModelSettings] = useState(() => loadModelSettings())
      const [catalogLoading, setCatalogLoading] = useState(true)
      const [storyboardProjects, setStoryboardProjects] = useState([])
      const [tab, setTab] = useState("projects")
      const [busy, setBusy] = useState("")
      const [notice, setNotice] = useState(null)
      const [loading, setLoading] = useState(true)
      const [updated, setUpdated] = useState(null)
      const selectedRef = useRef(null)
      const tabsRef = useRef(null)
      const bootedRef = useRef(false)
      const notify = useCallback((kind, text) => setNotice({ kind, text }), [])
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
              if (current.score.length > 0 && current.optimize && current.writer && current.assets && current.shots && current.redraw && current.learn && current.decompose) return current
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
              const pending = (detail.shots || []).filter((shot) => (shot.renders || []).some((record) => record.status === "queued" || record.status === "running"))
              if (pending.length) {
                await Promise.all(pending.slice(0, 8).map((shot) => apiCall("film_get_render_status", {
                  project_id: id,
                  shot_id: shot.shot_id,
                }).catch(() => null)))
                detail = await apiCall("film_get_project", { project_id: id })
              }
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
          const [status, queued, comfyQueue] = await Promise.all([
            apiCall("gpu_get_status").catch(() => null),
            apiCall("gpu_get_queue").catch(() => null),
            apiComfyQueue().catch(() => null),
          ])
          if (status) setGpu(status)
          if (queued) setQueue(queued)
          setComfy(comfyQueue)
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
        const id = window.setInterval(() => {
          if (!document.hidden) void refresh({ silent: true })
        }, 15000)
        return () => window.clearInterval(id)
      }, [refresh])

      const studio = useMemo(() => ({
        t,
        gateway,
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
        gpu,
        queue,
        comfy,
        modelCatalog,
        modelSettings,
        catalogLoading,
        updateModelSettings,
        storyboardProjects,
        refreshStoryboardProjects,
        goTab: setTab,
        loading,
        updated,
      }), [t, gateway, projects, project, selectedId, chooseProject, refresh, request, busy, notice, notify, dismissNotice, gpu, queue, comfy, modelCatalog, modelSettings, catalogLoading, updateModelSettings, storyboardProjects, refreshStoryboardProjects, loading, updated])

      const tabs = [
        ["projects", t("tab.projects")],
        ["screenplay", t("tab.screenplay")],
        ["ai", t("tab.ai")],
        ["review", t("tab.review")],
        ["extract", t("tab.extract")],
        ["wb-assets", t("tab.wbAssets")],
        ["wb-shots", t("tab.wbShots")],
        ["wb-continuity", t("tab.wbContinuity")],
        ["render", t("tab.render")],
        ["analysis", t("tab.analysis")],
        ["dialogue", t("tab.dialogue")],
        ["cast", t("tab.cast")],
        ["storyboard", t("tab.storyboard")],
        ["system", t("tab.system")],
        ["learning", t("tab.learning")],
      ]
      const CORE_TABS = new Set(["projects", "screenplay", "ai", "review", "extract", "wb-assets", "wb-shots", "wb-continuity", "render"])
      const OPTIONAL_TABS = new Set(["ai", "analysis", "dialogue", "cast", "storyboard"])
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

      const body = loading && !projects.length
        ? h("div", { className: "fs-empty fs-loading" }, h(Spinner), " ", t("loading"))
        : tab === "projects"
          ? h(ProjectsSection, { studio })
          : tab === "analysis"
            ? h(AnalysisSection, { studio })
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
                      ? h(WorkbenchSection, { studio, stageTab: tab.slice(3) })
                      : tab === "render"
                        ? h(RenderSection, { studio })
                      : tab === "review"
                        ? h(ReviewSection, { studio })
                      : tab === "learning"
                        ? h(LearningSection, { studio })
                        : h(SystemSection, { studio })

      return h("section", { className: "fs-root", "aria-label": t("title") },
        h("style", null, CSS),
        h("header", { className: "fs-header" },
          h("div", { className: "fs-header-top" },
            h("div", { className: "fs-title-block" },
              h("h1", { className: "fs-title" }, t("title")),
              h("p", { className: "fs-sub" }, t("subtitle"))),
            h("div", { className: "fs-head-actions" },
              project ? h("span", { className: "fs-project-chip", title: project.project_id }, project.name) : null,
              gateway && !gateway.tokenConfigured
                ? h(Badge, { tone: "error" }, t("gatewayMissing"))
                : gpu ? h(Badge, { tone: toneForStatus(gpu.system_status) }, `${t("system.gpu")}: ${gpu.system_status}`) : null,
              h(Btn, { className: "fs-btn sm", onClick: () => refresh(), disabled: loading },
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
            h(Notice, { notice, onClose: dismissNotice })),
          project && (tab === "projects" || tab === "system")
            ? h("div", { className: "fs-wrap" }, h(PipelineBar, { studio }))
            : project
              ? h("div", { className: "fs-wrap" }, h(FlowStrip, { studio, activeTab: tab }))
              : null,
          h(Boundary, null, body),
          h("footer", { className: "fs-footer" },
            h("span", null, t("updated"), ": ", updated ? updated.toLocaleTimeString() : "—"),
            h("span", null, gateway ? gateway.gatewayBaseUrl : ""))))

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
    function StudioIcon(props) {
      const size = props && typeof props.size === "number" ? props.size : 18
      return h("svg", {
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        "aria-hidden": true,
        style: { display: "block" },
      },
      h("rect", { x: 2.6, y: 4.6, width: 18.8, height: 14.8, rx: 3, stroke: "currentColor", strokeWidth: 1.6 }),
      h("path", { d: "M2.6 9.6h18.8", stroke: "currentColor", strokeWidth: 1.6 }),
      h("path", { d: "M7 4.6l2.4 5M11.8 4.6l2.4 5M16.6 4.6l2.4 5", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" }),
      h("path", { d: "m10.4 13.1 4 2.35-4 2.35z", fill: "currentColor" }))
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
.fs-project-chip{display:inline-flex;align-items:center;max-width:240px;height:22px;padding:0 10px;border-radius:11px;background:var(--dsw-alias-interactive-bg-hover);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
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
.fs-render{border-top:.5px solid var(--dsw-alias-border-l4);padding-top:8px;display:flex;flex-direction:column;gap:8px}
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
