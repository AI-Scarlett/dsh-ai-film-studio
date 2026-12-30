import {bioVersion} from '../../src/story-biographies.mjs'

const events=['小秋接管了货箱','小秋查阅名册','小秋在码头找到货箱']
const body=[events[0],'天亮了。',events[1],'一周后。',events[2]].join('\n')
const bios=[{name:'小秋',tier:'A',portrait:'衣袖卷起',inner:'担心遗失',relationships:'怕辜负托付',choice:'追回货箱',behavior:'查阅名册',evidence:events[1]}]
const prose={body,events,character_bios:bios,bio_version:bioVersion(body,bios)}
const plan=()=>({
  project_setup:{logline:'寻找货箱'},
  world_and_assets:{characters:[{character_id:'C1',name:'小秋',motivation:'寻回货箱',voice_profile:'无声'}],
    core_scenes:[{scene_id:'L1',name:'码头'}],core_props:[{prop_id:'P1',name:'货箱',physical_material:'木'},{prop_id:'P2',name:'名册',physical_material:'纸'}]},
  era_env_lock:{exact_era:'1999年夏',region_and_climate:'南方',social_class_env:'工薪',visual_tone:'暖',
    era_tech_rules:{allowed_tech:['电灯'],anachronism_blacklist:['智能手机']},era_dialogue_rules:{register:'口语',forbidden_terms:['直播间']}},
  visual_events:events.map((description,i)=>({
    event_id:'E'+(i+1),description,scene_id:'L1',importance:'core',required_characters:['C1'],required_actions:[description],
    required_visual_evidence:[description],required_props:[i===1?'P2':'P1'],speech:[],
    preconditions:[{P1:'交付前'},{P2:'小秋手中'},{P1:'码头'}][i],
    end_state:[{P1:'小秋库房'},{P2:'仍在手中'},{P1:'在码头找到'}][i]
  }))
})
export {events,body,prose,plan}
