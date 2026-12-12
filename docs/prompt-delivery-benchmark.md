# Prompt Delivery Benchmark

The benchmark runner applies the production compiler and its eight-dimension executability audit to a reviewed set of shots. It checks expected hard blockers, minimum scores, and required/forbidden prompt phrases. It writes prompt fingerprints and audit results without copying full prompt text into the report.

Start from [`benchmarks/prompt-delivery.template.json`](../benchmarks/prompt-delivery.template.json), then replace the example with consented, anonymized real short-drama cases. Each case needs a stable ID, source version, vendor profile, modality, delivery kind, Shot IR, and reviewer-approved expectations. A benchmark without real reviewed cases is only a runner setup; it is not evidence of production quality.

Run locally with:

```bash
node scripts/prompt-delivery-benchmark.mjs --input benchmarks/prompt-delivery.json --output /tmp/prompt-delivery-report.json
```

Review every failure against the source shot. Do not tune expectations to silence a failure without a recorded human decision. Keep human reviewers, sample provenance, and vendor-generation outcomes alongside the dataset; compiler pass rates alone do not prove that a video model generated the intended result.
