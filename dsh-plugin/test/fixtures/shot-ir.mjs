export function validShotIR(overrides = {}) {
  const shot = {
    shot_id: "S1",
    scene_id: "SCENE_01",
    beat_id: "B1",
    duration_sec: 4,
    audience_focus:'林的右手',info_change:'揭示门的位置',sound_design:'静默等待',edit_cue:'指尖停住切门口',
    lighting_contrast:'medium contrast',light_quality:'soft light',shadow_detail:'faint shadow on the right',
    shot_size: "medium shot",
    angle: "eye level",
    focal_length:"50mm", aperture:"f/4", focus_target:"Lin's eyes", depth_of_field:"moderate depth of field",
    camera_anchor:"beside the desk", camera_facing:"toward Lin", camera_height:"1.5m", framing_must_include:["face"], color_temperature:"5000K",
    camera: "fixed medium shot",camera_motion:{primary:"static",relation:"simultaneous"},sfx:"",ai_mode:"t2v",
    composition: "Lin stands beside a desk, door visible in the background",
    image_description: "Lin stands beside the desk facing the closed door",
    action: "Lin raises her right hand and points toward the closed door",
    actions: [{action_id:"A1",actor_id:"C1",body_part:"right hand",verb:"points toward",target_id:"the closed door",source_position:"beside her hip",target_position:"chest height",state_before:"hand lowered",state_after:"index finger extended"}],
    action_phases: [{
      t: "0-4s",
      actor: "C1",action_id:"A1",
      moving_parts: ["right forearm", "right index finger"],
      motion: "raises the right hand and points toward the closed door",
      amplitude: "small",
      speed: "steady",
      still_parts: ["torso remains still", "gaze stays on the door"],
      contact_points: ["left shoe on the floor", "right shoe on the floor"],
      start_posture: "standing",
      end_posture: "standing",
      support: "both shoes on the tile floor",
    }],
    subjects: [{
      id: "C1",
      asset_id: "C1",
      name: "Lin",
      count: 1,
      posture: "standing",
      support: "both shoes on the tile floor",
      contact_points: ["left shoe on the floor", "right shoe on the floor"],
    }],
    start_state: { position_facing: "beside the desk facing the closed door", posture: "standing", held_props: [], door: "closed", characters: { C1: { position_facing: "beside the desk facing the closed door", posture: "standing", held_props: [], right_hand: "lowered" } }, props: {} },
    end_state: { position_facing: "beside the desk facing the closed door", posture: "standing", held_props: [], door: "closed", characters: { C1: { position_facing: "beside the desk facing the closed door", posture: "standing", held_props: [], right_hand: "pointing at the closed door" } }, props: {} },
    expression: "brows slightly drawn together",
    lighting: "soft white overhead light",
    dialogue: "",
    dialogue_speaker: "",
    refs: [],
    reference_images: [],
  }
  const merged = { ...shot, ...overrides }
  if (overrides.duration_sec != null && !overrides.action_phases) {
    merged.action_phases = shot.action_phases.map((phase) => ({ ...phase, t: `0-${merged.duration_sec}s` }))
  }
  if (merged.duration_sec >= 8 && !overrides.action_phases) {
    const mid = merged.duration_sec / 2
    const phase = shot.action_phases[0]
    merged.action_phases = [
      {...phase,t:"0-"+mid+"s",motion:"lifts the forearm"},
      {...phase,t:mid+"-"+merged.duration_sec+"s",motion:"extends the index finger",still_parts:["right elbow"],contact_points:["heels on the floor","toes on the tile"]},
    ]
  }
  return merged
}
