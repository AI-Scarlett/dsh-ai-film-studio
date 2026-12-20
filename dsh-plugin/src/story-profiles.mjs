// Keep generation, validation and rendering on one field catalogue. The timeline
// owns the legality/order of changes; this module renders a resolved snapshot.
const fields = {
  world: {
    era:'年代与纪年', country:'国家或政权', region:'地域与气候', culture:'文化习俗', society:'社会制度与阶层',
    technology:'可用技术', architecture:'建筑与陈设体系', costume:'时代服饰体系', transport:'交通工具',
    props:'器物工艺', lighting:'实景光源', tone_style:'影调', forbidden_items:'禁用物件与时代错置',
  },
  characters: {
    name:'姓名', species:'物种', gender:'性别', nationality:'国籍', nation:'民族', ethnicity:'族裔', race:'种族自述', culture:'文化背景',
    fictional_race:'虚构种族', civilization:'所属文明', lineage:'血统', faction:'阵营', birthplace:'出生地', upbringing:'成长地区',
    birth_date:'出生日期', age:'年龄', age_look:'年龄外观', job:'职业', social_class:'社会阶层',
    height:'身高', weight:'体重', proportions:'头身比与肩宽', build:'体型与站姿', skin:'肤色与皮肤质感', hand:'惯用手', gait:'步态与步速',
    face:'脸型、额头、眉眼与虹膜颜色', features:'鼻唇、下巴与耳形', marks:'痣疤胎记与左右位置', hair:'发型、发色与发际线',
    costume:'时代风格、内外层、款式色料纹理、领袖扣袋、鞋袜腰带', accessories:'配饰与佩戴侧',
    language:'母语与方言', accent:'口音', voice:'声龄、音色音高、语速音量、情绪表达', speech:'说话习惯与口头禅',
    wetness:'干湿程度', condition:'衣物新旧、污损及身体状态', position:'初始站位与朝向',
  },
  scenes: {
    name:'场景名', hemisphere:'半球或热带', location:'地理位置与内外景', size:'空间尺寸', layout:'朝向、门窗、通道与相对位置',
    fixtures:'固定陈设及位置', surfaces:'结构、材质与色彩', weather:'天气', lighting:'光源方向与色温', ambience:'环境声',
    wetness:'地面干湿', damage:'损坏情况', condition:'使用状态',
  },
  props: {
    name:'道具名', size:'实际尺寸', color:'颜色', material:'材质', shape:'形状与结构', details:'纹理、标记及方位',
    use:'功能与操作方式', position:'初始归属与位置', wetness:'干湿程度', damage:'损坏情况', condition:'新旧与开合等状态',
  },
}
// Never infer a sparse role merely because a live profile is incomplete.
export const limitedRoles = Object.freeze({
  photo: {label:'仅照片',keys:['name','face','hair']},
  voice: {label:'仅画外音',keys:['name','voice','speech']},
})
export const limitedRole = item => typeof item?.appearance_type==='string' && Object.hasOwn(limitedRoles,item.appearance_type) ? limitedRoles[item.appearance_type] : null
const labels={world:'世界',characters:'人物',scenes:'场景',props:'道具'}
const types={character:'characters',scene:'scenes',prop:'props',人物:'characters',场景:'scenes',道具:'props',世界:'world'}
const unresolved=new Set(['nationality','nation','ethnicity','race','culture','fictional_race','civilization','lineage','faction','birthplace','upbringing','gender','language','accent','social_class','job'])
const optional=new Set(['fictional_race','civilization','lineage','faction','nation','race','ethnicity','nationality'])
const none=new Set(['marks','accessories','damage','forbidden_items','accent'])
const metadata=new Set(['birth_date','birthplace','upbringing','hemisphere','social_class','society','forbidden_items'])
const invariant=new Set(['age','height','weight','size'])
const isObject=x=>!!x && typeof x==='object' && !Array.isArray(x)
const numeric=s=>s.match(/\d+(?:\.\d+)?/gu) || []
const dimension=/^(?:0|[1-9]\d*)(?:\.\d+)?(?:×(?:0|[1-9]\d*)(?:\.\d+)?){1,2}(?:mm|cm|m)$/u
const clean=s=>typeof s==='string' && s===s.trim() && s.length>0 && s.length<=240 && !/[\p{Cc}｜|]/u.test(s)
const enKeys=kind=>Object.keys(fields[kind]).filter(k=>!invariant.has(k) && !metadata.has(k))
const examples={age:26,birth_date:'YYYY-MM-DD',height:'165cm',weight:'50kg',hemisphere:'north',size:'6×4×3m'}
function template(kind) {
  const item={...fields[kind]}
  for(const k of Object.keys(item)) if(Object.hasOwn(examples,k)) item[k]=examples[k]
  if(kind==='props') item.size='60×40×20cm'
  item.en=Object.fromEntries(enKeys(kind).map(k=>[k,'']))
  return item
}
export const profileRule=`按模板填写全剧档案，所有键必填，用简短中文短语替换占位，每实体一项，名称全程一致。示例数值不是默认事实，无道具用[]。en内列出的键逐项给英文短语（数字原样保留，姓名音译），未列出的日期、量值及背景字段无需翻译。单项不得有竖线、换行或重复其他字段的可变状态。\n人物身份各自独立，只照原文或已确认设定，不按姓名、外貌、语言、地域、国家或族裔推断其他身份、五官、肤色、服装或声音。${[...unresolved].map(k=>fields.characters[k]).join('、')}无依据写待确认（en填pending）；明确不适用的虚构或身份分类写不适用（en填not applicable）。出生日期用YYYY-MM-DD或待确认。年龄为基准时非负整数周岁，身高cm、体重kg。无痣疤、配饰、损坏等明确写无。口头禅仅作风格依据，不增写台词。\n特例：只在照片或画像中出现的人物，优先把图像特征写入道具details，也可独立建档 appearance_type="photo"，仅需 name、face、hair 及这三项en；仅画外音且从不现身者 appearance_type="voice"，仅需 name、voice、speech 及这三项en。其余无关字段省略，不编造生日、步态或体重。真人哪怕仅出现一次也不得使用这两个类型。\n半球用north/south/tropical。尺寸为正数长×宽×高（外景或平面物可长×宽），末尾统一单位mm/cm/m。可变项只写初态，固定描述勿混入天气、位置或换装等状态。\n${JSON.stringify({world:template('world'),characters:[template('characters')],scenes:[template('scenes')],props:[template('props')]})}`

function validDate(s) {
  if(s==='待确认') return true
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s) || s.startsWith('0000')) return false
  const d=new Date(`${s}T00:00:00Z`)
  return Number.isFinite(d.getTime()) && d.toISOString().startsWith(s)
}
function validValue(kind,key,v) {
  if(key==='age') return Number.isSafeInteger(v) && v>=0
  if(!clean(v)) return false
  if(key==='birth_date') return validDate(v)
  if(key==='hemisphere') return ['north','south','tropical'].includes(v)
  if(key==='height') return /^[1-9]\d*(?:\.\d+)?cm$/.test(v)
  if(key==='weight') return /^(?:0|[1-9]\d*)(?:\.\d+)?kg$/.test(v) && parseFloat(v)>0
  if(key==='size') return dimension.test(v) && numeric(v).every(n=>Number(n)>0)
  if(v==='待确认') return kind==='characters' && unresolved.has(key)
  if(v==='不适用') return kind==='characters' && optional.has(key)
  if(v==='无') return none.has(key)
  if(key==='name') return /[\p{L}\p{N}]/u.test(v) && !/^(?:姓名|场景名|道具名|名称|未知|待定|TBD|unknown|pending)$/iu.test(v)
  return /\p{Script=Han}/u.test(v) && v!==fields[kind][key] && !/待定|待确认|未知|不详|未提供|不适用|^(普通|默认|正常|适中|一般|略|同上)$/u.test(v)
}
function validEnglish(zh,en) {
  if(/^\d{4}年$/u.test(zh) && en===zh.slice(0,-1)) return true
  if(!clean(en) || !/[a-z]/iu.test(en) || /\p{Script=Han}/u.test(en)) return false
  if(zh==='无') return /^(?:none|no\b.*|absent|undamaged|intact|unmarked|neutral)$/i.test(en)
  if(zh==='待确认') return /^pending$/i.test(en)
  if(zh==='不适用') return /^(?:not applicable|n\/a)$/i.test(en)
  return !/^(?:pending|unknown|TBD|not applicable|n\/a)$/i.test(en) && numeric(zh).join(',')===numeric(en).join(',')
}
export function profileErrors(bible) {
  if(!isObject(bible)) return ['故事档案须为对象']
  const errors=[]
  for(const [kind,keys] of Object.entries(fields)) {
    const list=kind==='world'?[bible.world]:bible[kind]
    if(!Array.isArray(list) || (!list.length && kind!=='props')) {
      errors.push(`${labels[kind]}档案须为${kind==='props'?'数组（无道具填[]）':'非空数组'}`)
      continue
    }
    const names=new Set()
    for(const [i,item] of list.entries()) {
      const id=labels[kind]+(kind==='world'?'':clean(item?.name)?`「${item.name}」`:`第${i+1}项`)
      if(!isObject(item)) { errors.push(`${id}缺少档案对象`); continue }
      if(kind!=='world' && clean(item.name)) {
        if(names.has(item.name)) errors.push(`${id}名称重复`)
        names.add(item.name)
      }
      const missing=[], badEn=[]
      const role=kind==='characters' && limitedRole(item)
      const translated=new Set(enKeys(kind))
      for(const [key,label] of Object.entries(keys)) {
        const v=item[key]
        if(role && !role.keys.includes(key) && (v==null || v==='' || v==='不适用' || v==='待确认')) continue
        if(!validValue(kind,key,v)) missing.push(`${label}(${key})`)
        else if(translated.has(key) && (!isObject(item.en) || !validEnglish(v,item.en[key]))) badEn.push(`${label}(en.${key})`)
      }
      if(missing.length) errors.push(`${id}必填项缺失或格式不符：${missing.join('、')}`)
      if(badEn.length) errors.push(`${id}英文缺失、格式或数字不一致：${badEn.join('、')}`)
    }
  }
  return errors
}

const mutable={
  characters:new Set(['costume','hair','weight','height','build','proportions','age_look','nationality','job','marks','wetness','position','accessories','voice','condition']),
  scenes:new Set(['weather','lighting','wetness','damage','condition']),
  props:new Set(['wetness','damage','position','condition']),
}
const short={age_look:'外观年龄',proportions:'比例',build:'体态',skin:'皮肤',gait:'步态',face:'面部',features:'五官',marks:'标记',hair:'头发',costume:'服饰',accessories:'配饰',language:'语言',voice:'声音',speech:'说话风格',wetness:'干湿',condition:'状态',position:'位置',layout:'布局',fixtures:'陈设',surfaces:'表面',lighting:'光线',shape:'造型',details:'特征',use:'用途',damage:'损坏'}
const enLabels={nationality:'nationality',nation:'ethnic group',ethnicity:'ancestry',race:'race',culture:'culture',fictional_race:'fictional race',civilization:'civilization',lineage:'lineage',faction:'faction',job:'job',language:'language',accent:'accent',voice:'voice',speech:'speech',marks:'marks',accessories:'accessories',damage:'damage'}
export function profileTerms(kind,item,state={},age=null) {
  if(Object.hasOwn(types,kind)) kind=types[kind]
  if(!Object.hasOwn(fields,kind) || !isObject(item)) return {zh:'',en:''}
  const zh=[], en=[]
  for(const [key,label] of Object.entries(fields[kind])) {
    if(metadata.has(key)) continue
    const change=mutable[kind]?.has(key)?state?.[key]:null
    const value=key==='age' && Number.isSafeInteger(age) && age>=0 ? age : change?.value ?? item[key]
    if(value==null || value==='' || value==='待确认' || value==='不适用') continue
    const english=change ? change.en ?? (invariant.has(key)?value:null) : invariant.has(key)?value:item.en?.[key]
    if(key==='age') { zh.push(`${value}岁`); en.push(`${value} years old`); continue }
    zh.push(key==='name'?value:`${short[key] || label}：${value}`)
    if(english) en.push(enLabels[key]?`${enLabels[key]}: ${english}`:english)
  }
  return {zh:zh.join('，'),en:en.join(', ')}
}
