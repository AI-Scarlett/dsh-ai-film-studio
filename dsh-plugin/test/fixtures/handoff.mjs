import {GATE0_RULES} from '../../src/production/story-acts.mjs'

const bible={
  era_env_lock:{exact_era:'2000年',era_tech_rules:{anachronism_blacklist:['折叠屏']}},
  world_and_assets:{core_scenes:[{}],core_props:[{}]},
  five_act_narrative:{acts:[...'一二三四五'].map((n,i)=>({act:i+1,body:'第'+n+'朵花开了。'}))},
}
const fence='\x60\x60\x60'
const unit=(text,meta='')=>['### 单元 U1（6 秒）',meta,fence+'text',text,fence].join('\n')
const prompt=unit('[0–6s] 甲：「走吧。」')
const intro='## 四、场次剧本\n甲：[对白] 走吧。\n## 五、剧本质检\n'
const gate=['## 二、Gate 0 审查','| 规则 ID | 状态 | 证据 |','| --- | --- | --- |',
  ...GATE0_RULES.map(id=>'| '+id+' | PASS | '+(id==='DRAMA_FLAT_ENDING'?'第五朵':'第一朵')+' |')].join('\n')
const full=['## 一、故事圣经',...bible.five_act_narrative.acts.map((act,i)=>'### 第'+'一二三四五'[i]+'幕\n'+act.body),
  gate,'## 三、节拍表',intro,'## 六、资产清单','## 七、双语提示词','## 八、分镜',prompt,
  '## 附录',fence+'json',JSON.stringify(bible),fence].join('\n')

export {bible,full,prompt,intro,gate,unit}
