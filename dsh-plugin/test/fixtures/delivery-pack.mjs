const fence='\x60\x60\x60'
const block=s=>[fence+'text',s,fence].join('\n')
const unit=(s,meta='',range='6 秒')=>['### 单元 U1（'+range+'）',meta,block(s)].join('\n')
const meta=[
  'shot_size: 中景｜focal_length: 50mm｜aperture: f/2.8｜camera_height: 1.5m｜camera_angle: 平视｜composition: 人在画左',
  'framing_must_include: 手指｜focus_target: 杯子｜depth_of_field: 浅景深｜lighting: 左侧窗光｜color_temperature: 5000K｜camera_motion: 固定机位',
  'lighting_contrast: 低反差｜light_quality: 柔光｜shadow_detail: 墙面补光',
  'start_state：位置=窗边朝北；动作起点=抬手；道具=握杯；惯性=静止',
  'end_state：位置=窗边朝北；动作终点=放手；道具=杯在桌上；惯性=静止',
].join('\n')
const pack=[
  '## 资产清单','| 资产 ID | 类型 |','| --- | --- |','| SC_01 | 场景 |','| CHAR_01 | 角色 |',
  'coverage_qc.passed = true，missing_entities = []',
  '## 场景灯光登记表','| 场景 ID | 主光 | 色温 | 反差 | 光质 | 阴影 |','| --- | --- | --- | --- | --- | --- |',
  '| SC_01 | 窗外 | 5500K | 中 | 柔 | 墙补光 |',
  '## 双语生图提示词','### CHAR_01','中文：人物白底','English Prompt: portrait',
  '### SC_01','中文：无人空景','English Prompt: empty studio',
  unit('绑定图 @SCENE_01_画室 ｜ @CHAR_01_甲\n[0–6s] @CHAR_01_甲 在 @SCENE_01_画室 抬手。',meta)
].join('\n')

export {block,unit,meta,pack}
