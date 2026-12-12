export function validShotIR(overrides = {}) {
  const shot = {
    shot_id: "S1",
    scene_id: "SCENE_01",
    beat_id: "B1",
    duration_sec: 4,
    shot_size: "medium shot",
    angle: "eye level",
    camera: "fixed medium shot",
    composition: "Lin stands beside a desk, door visible in the background",
    image_description: "Lin stands beside the desk facing the closed door",
    action: "Lin raises her right hand and points toward the closed door",
    actions: ["Lin raises her right hand and points toward the closed door"],
    action_phases: [{
      t: "0-4s",
      actor: "C1",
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
    start_state: "Lin stands beside the desk with both shoes on the floor and her right hand lowered",
    end_state: "Lin stands beside the desk with her right index finger pointing at the closed door",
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
  return merged
}
