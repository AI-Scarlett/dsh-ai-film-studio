import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {profileRule,profileErrors,profileTerms} from '../src/story-profiles.mjs'

// Integration tests can import a fresh, independently editable object without
// inheriting tests or any dependencies on the chronological planner.
export function profileFixture() {
  return {
    world:{era:'1998年',country:'中国',region:'华东湿润沿海',culture:'江南市井',society:'城镇工薪家庭',technology:'磁卡公话',architecture:'砖木瓦房',costume:'羊毛外套',transport:'绿皮火车',props:'手工皮具',lighting:'白炽灯',tone_style:'暗青暖黄',forbidden_items:'智能手机',
      en:{era:'1998',country:'China',region:'humid east coast',culture:'Jiangnan street life',technology:'phone cards',architecture:'brick and tile',costume:'wool coats',transport:'green train',props:'handmade leather',lighting:'incandescent light',tone_style:'dark teal and amber'}},
    characters:[{
      name:'林夏',species:'人类',gender:'女',nationality:'法国',nation:'汉族',ethnicity:'华裔',race:'待确认',culture:'法国城市文化',fictional_race:'不适用',civilization:'现代文明',lineage:'待确认',faction:'不适用',birthplace:'巴黎',upbringing:'里昂',birth_date:'1972-04-01',age:26,age_look:'青年面貌',job:'翻译',social_class:'工薪阶层',
      height:'165cm',weight:'50kg',proportions:'七头身，肩宽37cm',build:'瘦削直背',skin:'暖肤细纹',hand:'右撇子',gait:'小步快走',face:'鹅蛋脸高额，平眉杏眼深棕瞳',features:'直鼻薄唇圆下巴贴耳',marks:'左眼下一颗痣',hair:'黑短发弧形发际线',costume:'平领蓝呢扣衫配斜袋直袖，白棉衫打底、黑腰带皮鞋白袜',accessories:'左腕银表',
      language:'法语',accent:'里昂口音',voice:'青年清亮中音，快速轻声，紧张时降调',speech:'短句，常说好吧',wetness:'干燥',condition:'衣物整洁，身体健康',position:'面北站在门口',
      en:{name:'Lin Xia',species:'human',gender:'woman',nationality:'French',nation:'Han',ethnicity:'Chinese',race:'pending',culture:'urban France',fictional_race:'not applicable',civilization:'modern',lineage:'pending',faction:'not applicable',age_look:'youthful',job:'translator',proportions:'seven heads tall, 37cm shoulders',build:'slim upright',skin:'warm fine lines',hand:'right handed',gait:'quick short steps',face:'oval high forehead, straight brows, almond brown eyes',features:'straight nose, thin lips, round chin, close ears',marks:'mole below left eye',hair:'short black hair, arched hairline',costume:'flat collar blue wool button jacket, slant pockets, white cotton liner, black belt, leather shoes, white socks',accessories:'silver watch on left wrist',language:'French',accent:'Lyon',voice:'young clear mid voice, fast quiet, drops when nervous',speech:'short phrases, often says fine',wetness:'dry',condition:'clean clothes, healthy',position:'facing north at door'},
    }],
    scenes:[{name:'候车室',hemisphere:'north',location:'车站室内',size:'18×9×4.5m',layout:'南门东窗北闸',fixtures:'西墙挂钟',surfaces:'白灰墙',weather:'晴朗',lighting:'顶灯暖黄',ambience:'远处汽笛',wetness:'干燥',damage:'无',condition:'开放',en:{name:'Waiting room',location:'station interior',layout:'south door, east window, north gate',fixtures:'clock on west wall',surfaces:'white lime walls',weather:'clear',lighting:'warm overhead',ambience:'distant whistle',wetness:'dry',damage:'none',condition:'open'}}],
    props:[{name:'皮箱',size:'60×40×20cm',color:'深棕色',material:'牛皮',shape:'圆角矩形',details:'右下角刻花',use:'手提收纳',position:'林夏右手',wetness:'干燥',damage:'无',condition:'旧箱合拢',en:{name:'Suitcase',color:'dark brown',material:'leather',shape:'round corners',details:'engraved bottom right',use:'hand carry',position:'Lin Xia right hand',wetness:'dry',damage:'none',condition:'old and closed'}}],
    timeline:[],
  }
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  test('模板与必填字段同源，主档案和全部英文键缺失可定位',()=>{
    const sample=profileFixture()
    assert.deepEqual(profileErrors(sample),[])
    const schema=JSON.parse(profileRule.split('\n').at(-1))
    for(const [kind,list] of Object.entries(schema)) {
      const tpl=Array.isArray(list)?list[0]:list
      for(const k of [...Object.keys(tpl),...Object.keys(tpl.en).map(key=>`en.${key}`)]) {
        const copy=profileFixture()
        const row=kind==='world'?copy.world:copy[kind][0]
        if(k.startsWith('en.')) delete row.en[k.slice(3)]
        else delete row[k]
        assert.ok(profileErrors(copy).some(e=>e.includes(k)),`${kind}.${k}`)
      }
    }
  })
  test('分开记录国籍、民族、族裔和环境，未确认身份不推断也不投喂',()=>{
    const b=profileFixture(), c=b.characters[0]
    const {zh,en}=profileTerms('characters',c)
    assert.match(zh,/国籍：法国，民族：汉族，族裔：华裔/)
    assert.doesNotMatch(zh,/待确认|不适用|种族|中国|巴黎/)
    assert.match(en,/nationality: French, ethnic group: Han, ancestry: Chinese/)
    assert.doesNotMatch(en,/pending|not applicable|\p{Script=Han}/u)
    c.nationality='待确认'
    assert.ok(profileErrors(b).some(e=>e.includes('en.nationality')))
    c.en.nationality='pending'
    assert.deepEqual(profileErrors(b),[])
    assert.doesNotMatch(profileTerms('character',c).zh,/国籍/)
  })
  test('中英文状态覆盖同字段旧值，保留其余细节，年龄零岁有效，身份不可被临时覆盖',()=>{
    const b=profileFixture(), c=b.characters[0], snapshot=structuredClone(c)
    const delta=(value,en)=>({value,en,reason:'剧情转场'})
    const {zh,en}=profileTerms('character',c,{costume:delta('白裙','white dress'),weight:delta('52kg','52kg'),voice:delta('沙哑低音','hoarse bass'),ethnicity:delta('伪造','invented')},0)
    assert.match(zh,/0岁.*52kg.*白裙.*沙哑低音/)
    assert.match(en,/0 years old.*52kg.*white dress.*hoarse bass/)
    assert.doesNotMatch(zh,/26岁|50kg|蓝呢|清亮|伪造/)
    assert.doesNotMatch(en,/26 years|50kg|blue wool|clear mid|invented/)
    assert.deepEqual(c,snapshot)
    assert.doesNotMatch(profileTerms('scenes',b.scenes[0],{weather:delta('阴雨','rain')}).en,/clear/)
    assert.doesNotMatch(profileTerms('prop',b.props[0],{position:delta('地面','floor')}).zh,/林夏/)
  })
  test('架空文明、种族、血统、阵营各自进入画面依据，临时加入新国籍不改其他身份',()=>{
    const b=profileFixture(), c=b.characters[0]
    Object.assign(c,{species:'精灵',fictional_race:'星原族',civilization:'苇城文明',lineage:'长老一脉',faction:'南卫队',nationality:'不适用'})
    Object.assign(c.en,{species:'elf',fictional_race:'Starfolk',civilization:'Reed City',lineage:'elder family',faction:'south guard',nationality:'not applicable'})
    assert.deepEqual(profileErrors(b),[])
    const terms=profileTerms('人物',c,{nationality:{value:'苇城',en:'Reed City',reason:'入籍'}})
    assert.match(terms.zh,/国籍：苇城.*虚构种族：星原族.*苇城文明.*长老一脉.*南卫队/)
    assert.match(terms.en,/nationality: Reed City.*Starfolk.*elder family.*south guard/)
    assert.equal(c.nationality,'不适用')
  })
  test('拒绝日期溢出、模糊值、错误单位、乱码翻译、缺键、重名、占位模板与非对象',()=>{
    const b=profileFixture()
    for(const birth_date of ['1999-02-29','1999-1-01','0000-02-02']) assert.ok(profileErrors({...b,characters:[{...b.characters[0],birth_date}]}).length)
    b.characters[0].birth_date='待确认'
    assert.deepEqual(profileErrors({...b,props:[]}),[])
    Object.assign(b.characters[0],{height:'165',weight:'-3kg',age:'26',hair:'普通'})
    b.scenes[0].size='0×2m'
    b.scenes[0].hemisphere='west'
    b.props[0].en.color='棕色'
    b.props.push(b.props[0])
    const text=profileErrors(b).join(' ')
    for(const key of ['height','weight','age','hair','size','hemisphere','en.color','名称重复']) assert.ok(text.includes(key),key)
    for(const x of [null,{},[],{world:[],characters:[null]},JSON.parse(profileRule.split('\n').at(-1))]) assert.ok(profileErrors(x).length)
  })
}
