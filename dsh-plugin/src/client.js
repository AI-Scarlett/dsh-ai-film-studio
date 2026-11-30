const STAGES = [
  ["项目", "新建项目、素材、版本"],
  ["分析", "视频分析与报告"],
  ["剧本", "故事、大纲、审核"],
  ["分镜", "镜头表与连续性"],
  ["人物场景", "角色、场景、参考"],
  ["生成", "逐镜任务与版本"],
  ["后期", "排序、字幕、导出"],
  ["系统", "GPU、队列、维护模式"],
]

export function renderStudio(state = {}) {
  const project = state.project || { name: "未选择项目", stage: "created" }
  const gpu = state.gpu || { system_status: "unknown" }
  return {
    title: "DSH AI Film Studio",
    project: project.name,
    stage: project.stage,
    gpu: gpu.system_status,
    sections: STAGES,
    assistant: "AI 导演按需打开，只调用 Gateway，不直接操作模型。",
  }
}
