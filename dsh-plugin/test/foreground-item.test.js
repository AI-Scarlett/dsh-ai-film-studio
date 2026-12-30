import assert from 'node:assert/strict'
import test from 'node:test'
import {foregroundProps} from '../src/production/oii-source.mjs'
import {parseSource} from '../src/production/source.mjs'
import {complexCuts} from '../src/production/complex-cuts.mjs'
const assets=[{id:'p',name:'白色透明塑料袋'},{id:'q',name:'蓝色帆布袋'}]
test('明确的前景道具按唯一底档登记，颜色歧义、否定或引文不推断',()=>{
 assert.deepEqual(foregroundProps(assets,'三分法，前景热气与塑料袋形成自然虚化遮挡'),['p'])
 assert.deepEqual(foregroundProps(assets,'前景帆布袋虚化'),['q'])
 const both=[...assets,{id:'r',name:'黑色塑料袋'}]
 assert.deepEqual(foregroundProps(both,'前景塑料袋虚化'),[])
 assert.deepEqual(foregroundProps(both,'前景黑色塑料袋虚化'),['r'])
 for(const c of ['前景红色塑料袋虚化','前景无塑料袋','前景塑料袋不入画','前景“塑料袋”虚化','前景塑料袋标志','前景塑料袋或帆布袋','前景透明袋虚化','后景塑料袋虚化']){
   assert.deepEqual(foregroundProps(assets,c),[],c)
 }
})
test('道具进入原镜清单，开场前景手持物不强制挂到后续另一物件的特写',()=>{
 const text=['模块三：前期素材准备清单','角色 A：师傅','道具 A：白色透明塑料袋','道具 B：手工糕点与红豆糕','模块四：全片逐镜头精细脚本','镜头 01',
 '时间：时长 4.0s｜开始 00:00:00.000｜结束 00:00:04.000','画面描述：师傅正在忙碌；紧接着切至红豆糕特写。',
 '角色：师傅、前景顾客手部','台词对白：无','景别：中近景 → 极特写','构图：前景塑料袋虚化','运镜方法：固定镜头','焦距与景深：浅景深'].join('\n')
 const source=parseSource(text),shot=source.shots[0]
 assert.deepEqual(shot.oii.foregroundPropIds,['P001'])
 assert.ok(shot.oii.propIds.includes('P001'))
 const parts=complexCuts(source,{refs:shot.refs},shot,[])
 assert.deepEqual(parts.map(p=>p.refs.includes('P001')),[true,false])
})
