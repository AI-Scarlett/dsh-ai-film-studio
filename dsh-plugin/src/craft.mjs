import {geometryBrief,inheritedLayout} from './production/scene-space.mjs'
// One professional brief per responsibility. Keep analysis outside the rendered story and prompt.
export const dramaticValue='逐场做删戏测试，逐句做对白必要性检查。删后会失去哪一处因果、人物揭示、关系或认知变化、风险升级、情感积累、伏笔回收、艰难选择或必要的节奏留白？结合前后反应和潜台词判断，例如争吵后盛饭问“饭吃了没”可能是道歉。无损才删并、压缩或以动作代替未锁定的重复解释。锁定的原句、发言人、声源、顺序、事件和时长必须保留，冗余用停顿、听者反应处理或标注冲突。'
export const distinctCast='逐人做换人测试：隐去名字，互换一句话或一个动作，结合成长和职业环境、外形习惯、措辞、关系与反差，指出何处不成立。若可随意互换，重塑有依据的独特细节。A 写初始认知→触发→内心冲突→压力下的选择→代价→认知、关系、行为或观众理解的变化，允许人物坚持不变。B 有自身诉求和独特取舍，C 留一个可辨认的行为或声线。缺依据不编背景。'
export const directing=geometryBrief+'逐镜用 audience_focus 写观众先看谁或何物，info_change 写何时揭示什么、暂时藏什么或如何延续悬念，edit_cue 写承接前镜、此刻切或停的理由与下一镜落点。sound_design 写声画关系：按需交代对白、环境或动作音的来源、画内外、远近及同步、先入或延续，静默交代理由。静音或后配只写意图，不能强行发声、补造台词或音源。'
export const acting='把小传中的内心冲突落实为受刺激后可观察的一次眼神、呼吸、手势或重心变化，说明收势及听者反应，不能只写心理标签。'
export const lightBrief='逐镜明确 lighting_contrast（高反差、中反差或低反差）、light_quality（硬光、柔光或混合光）、shadow_detail（阴影落点和辅光或无补光）。以固定地标核对主光和实景光方向、冷暖及质感。同场连续镜保持一致，换时空或有依据的调光在 lighting_change 说明触发，反打不自动翻转光源。'
export const sceneLight='场景空间与光影并列。按现有平面图在 spatial_topology_locked.layout 保留家具、背景和格位，空镜提示词写准总数、摆法和桌面格位，禁止增减。中文明确写总数、家具名和 facing 原文，固定道具逐一写成格位名+物件名。'+inheritedLayout+'每场根据05首个用光方案设定 light_source 主光来源和方向、color_temperature 色温冷暖、lighting_contrast、light_quality、shadow_detail 和 lighting_purpose 叙事作用。无人剧情空镜中英文提示词体现该设计，中文逐项保留前五项原词。时段或光照变化分列 lighting_variants，每项写 shot_id、prompt 和 prompt_en，按对应镜头的灯光变化分别写空镜。中文保留该镜色温、反差、光质，英文须对应且保留开尔文数值，反差写 high/medium/low contrast，光质写 soft/hard/mixed light。白底设定图只登记灯光资料，不能画成剧情照。'
export const screening='按本镜实际交付文本模拟三遍审片，不声称看过成片。每镜 visual_check 写静音仅看画面能读出的动作与信息，audio_check 只写实际安排的声音、入点与听觉局限。无声源时明确没有可辨信息，不推断画面。无台词不等于无音效。只听时不引用字幕、正文说明或视觉动作。仅凭掌声不能确认精确人数或是否起立，未被说出的事实不得当成听到的内容。combined_check 写声画合看时潜台词、切点与揭示能否成立。每项写具体依据和结果，不能只写通过。引号中的文字必须从本镜最终正文逐字摘取。问题逐镜交唯一责任岗做最小修订，重审新版本。'
export const craftByRole={
  '01':dramaticValue+distinctCast,'02':dramaticValue+distinctCast,'03':distinctCast,'04':directing,
  '06':acting+'保留角色自身左右，核对朝向和视线。','08':sceneLight,'10':'剧情首尾帧继承05的光向、色温、反差、光质和阴影，身份与白底设定图不混入剧情光影。',
  '05':'依据04世界点位、当前机位与取景范围核对构图、景深、背景、主光来源和画面侧。反打不要继承上一镜画面左右。','11':'每次切机位按本镜重写人物、物件和背景的画面位置，保留自身侧及另一侧无。投喂正文保留05的景别、机位、角度、焦距、景深、运动、光向、冷暖、反差、光质与阴影，按音频路由表达。','12':screening+'按世界点位、本镜光轴和取景范围核对每次切镜的前后左右、遮挡、背景与道具格位，核对单侧状态及对侧无。',
}
export const directionFields=['audience_focus','info_change','edit_cue','sound_design']
export const screeningFields=['visual_check','audio_check','combined_check']
export function specific(s){
  return typeof s==='string' && s.trim().length>=2 && !/^(?:通过|合格|无误|一致|同上|正常|已查|没问题|无问题|待定|待补|未填|略|OK|pass|approved|N\/?A|[.。…-]+)[。！! .]*$/iu.test(s.trim())
}
export function craftErrors(id,row,prompt){
  const fields=id==='04'?directionFields:id==='12'?screeningFields:[]
  const errors=fields.filter(k=>!specific(row?.[k]) || id==='12' && row[k].trim().length<6).map(k=>'缺 '+k)
  if(id==='12' && !errors.length && new Set(fields.map(k=>row[k].trim())).size!==3)errors.push('三遍审片不能重复同一条结论')
  if(id==='12' && typeof row?.audio_check==='string'){
    const heard=row.audio_check.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu,'')
    if(heard.split(/[，。；,;\n]/u).some(t=>/(?:正文|文稿|字幕|剧本|文字说明)(?:中|里)?(?:明确)?(?:标明|注明|写明|显示|标注|交代|指出|写着)/u.test(t) &&
      !/不能|不可|无法|不能凭|不应|并非|未能|不以|不依赖|不能确定/u.test(t)))
      errors.push('audio_check 只写可听依据和听觉局限，不能用书面说明证明声音内容。文字与画面另在 combined_check 核对')
  }
  if(id==='12' && prompt)for(const k of fields){
    for(const [,quote] of String(row?.[k]||'').matchAll(/[“「]([^”」]+)[”」]/gu)){
      if(!prompt.includes(quote))errors.push(k+' 引文未出现在本镜最终正文')
    }
  }
  return errors
}
