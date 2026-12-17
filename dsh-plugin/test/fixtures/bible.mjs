export function validBible() {
  const pad = "屋檐雨水顺着木窗格不断滑落，门外巷口路灯在积水中拉出细长倒影，木桌边茶壶余温尚在，茶馆里每个人的呼吸与脚步都清晰可辨，谁都没有先移开视线。"
  return {
    project_setup: { logline: "雨夜茶馆里，三个人围绕一只旧铜壶展开对峙。" },
    era_env_lock: {
      exact_era: "2024年秋",
      region_and_climate: "南方沿海雨夜",
      social_class_env: "老城区社区茶馆",
      visual_tone: "冷蓝雨夜与暖黄室内灯对比",
      era_tech_rules: { allowed_tech: ["智能手机"], anachronism_blacklist: ["飞船"] },
      era_dialogue_rules: { register: "现代口语", forbidden_terms: ["竟然"] },
    },
    world_and_assets: {
      characters: [
        { id: "CHAR_001", name: "林晚", voice_profile: { timbre: "冷静" } },
        { id: "CHAR_002", name: "周沉", voice_profile: { timbre: "低沉" } },
        { id: "CHAR_003", name: "老陈", voice_profile: { timbre: "沙哑" } },
      ].map((a,i)=>({...a,visual_lock:`【人物锁】${a.name}｜${30+i}岁｜170cm｜挺直瘦削｜长脸浓眉｜黑短发｜灰衣｜Actor ${30+i}, 170cm, thin upright, long face thick brows, short black hair, grey shirt`})),
      core_scenes: [
        { id: "SCENE_01", name: "老茶馆室内",visual_lock:'【场景锁】老茶馆室内｜8×5×3m｜朝南｜木桌｜Tea room 8×5×3m, south facing, wood table' },
        { id: "SCENE_02", name: "雨夜巷口",visual_lock:'【场景锁】雨夜巷口｜20×3m｜东西向｜石阶｜Rainy alley 20×3m, east-west, stone steps' },
      ],
      core_props: [{ id: "PROP_001", name: "铜壶", physical_material: "黄铜",visual_lock:'【道具锁】铜壶｜20×15cm｜暗金色｜黄铜｜圆腹｜Dark gold brass kettle, round, 20×15cm' }],
    },
    five_act_narrative: {
      act_1_setup: `${pad}暴雨敲打老茶馆木窗，林晚推开木门，将湿透的黑伞靠在门框边，鞋底在青石板留下水痕。她抖落袖口雨水，穿过两排空木桌停在柜台前，目光扫过墙上泛黄的旧钟与半掩的后厨门，随后稳稳停在擦拭茶杯的老陈脸上。室内只有水壶咕嘟轻响与门外急促雨声交织，空气紧绷得几乎凝固。「账本呢？」`,
      act_2_escalation: `${pad}角落木椅轻轻一响，周沉放下报纸站起身，理了理深色外套衣领，拎起一只沉甸甸的旧黄铜壶缓步走到方桌前，将壶底稳稳放在桌中央，金属摩擦木面发出一声低响。林晚微微侧身，没有立刻伸手，目光顺着壶嘴和壶身暗淡的刻纹仔细扫过，又抬头观察周沉的神情与站姿，确认周围没有其他同行者。「先验货。」`,
      act_3_twist: `${pad}林晚伸出右手按住微凉的铜壶盖，指节微微发白，左手扶住桌沿稳住重心，借着斜射过来的桌灯光仔细辨认壶盖边缘的细微划痕。窗外一道闪电掠过，映亮她紧锁的眉头与周沉按在衣袋边的手腕。柜台后的老陈停下擦杯动作，缓缓放下瓷杯，转身伸手拉下柜台边那道锈迹斑斑的旧木闸。「壶里不是账本。」`,
      act_4_climax: `${pad}暖黄色吊灯光线骤然落下，照亮木桌中央每一道纹理。林晚顺势掀开铜壶盖，动作平稳地从干燥的内胆夹层里取出一张折得方正的泛黄老照片，展开后轻轻推到桌灯正下方。周沉俯身靠近桌面，看清照片背面的手写日期与旧印章，呼吸明显一滞，手指收紧按住桌角，猛然抬眼看向柜台后的老陈。「真相在这。」`,
      act_5_resolution: `${pad}老陈低头将抹布叠整齐放在木台面上，长长吐出一口气，没有再做任何辩解。周沉沉默两秒，伸手小心收起老照片放进外套内袋，朝林晚微微点头后转身拉开门走入雨夜巷口，背影很快融进湿漉漉的街灯里。木门轻轻合拢，林晚将铜壶盖回原位，站在暖灯下望向窗外渐弱的雨幕。「结束了。」`,
    },
    visual_events: [
      { event_id: "EV_01", description: "Lin points at the closed door", scene_id: "SCENE_01", importance: "core", required_visual_evidence: ["points toward the closed door"], required_characters: ["C1"], required_props: [], required_actions: ["points toward the closed door"], preconditions: { door: "closed" }, end_state: { door: "closed" } },
      { event_id: "EV_02", description: "Lin points at the closed door in the second scene", scene_id: "SCENE_02", importance: "major", required_visual_evidence: ["points toward the closed door"], required_characters: ["C1"], required_props: [], required_actions: ["points toward the closed door"], preconditions: { door: "closed" }, end_state: { door: "closed" } },
    ],
  }
}
