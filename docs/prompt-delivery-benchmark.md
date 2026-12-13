# Prompt Delivery Benchmark

The benchmark runner applies the production compiler and its **10-dimension** executability audit (separating `prompt_quality_score` from `execution_feasibility_score`) to a reviewed set of shots. It checks expected hard blockers, minimum scores, required/forbidden prompt phrases, and summarizes per-category pass rates without copying full prompt text into the report.

## v0.11 100-Case Quality Benchmark (`scripts/fixtures/prompt-delivery-benchmark-100.json`)

The v0.11 benchmark suite contains **100 deterministic cases** (both positive executable shots and negative blocker-catching shots across `kling30@fal`, `wan27@aliyun-bailian`, and `minimax-h3@api`) spanning all 10 Chapter 12 categories:

| Category | Cases | Coverage |
|---|---|---|
| `single_person` | 15 | Single-subject action, state lock, abstract-verb & duration blockers |
| `multi_person` | 15 | Multi-subject 2-phase timeline, offscreen speaker & posture conflict blockers |
| `prop_handoff` | 10 | Prop state transition (`holder`/`location`/`state`), unapproved reference blockers |
| `emotion_performance` | 10 | Observable micro-expressions, abstract emotion-verb blockers |
| `complex_camera` | 10 | Camera motion vocabulary, split-screen & montage blockers |
| `continuous_action` | 10 | Continuous phases, action-count & duration overflow blockers |
| `cross_shot_continuity` | 10 | State lock continuity, legacy `@Rxx` & missing start-state blockers |
| `scene_change` | 10 | Scene/lighting transitions, flashback & unregistered subtitle blockers |
| `dialogue_audio` | 5 | Native sync dialogue with `voice_profile`, undeclared speaker blocker |
| `start_end_keyframe` | 5 | Approved start/end keyframes, mixed frame + reference-image blocker |

Run the 100-case benchmark locally:

```bash
node scripts/prompt-delivery-benchmark.mjs --input scripts/fixtures/prompt-delivery-benchmark-100.json --output /tmp/v011-benchmark-report.json
```

You can also start from [`benchmarks/prompt-delivery.template.json`](../benchmarks/prompt-delivery.template.json) to build a project-specific dataset of consented real short-drama shots. Compiler and audit pass rates verify deterministic prompt quality and model compatibility; real external video-model generation quality still requires live vendor execution and human visual review.
