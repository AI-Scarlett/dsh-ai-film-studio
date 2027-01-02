# AI 影视工作室（dsh-ai-film-studio）

A standalone-by-default short-drama production workbench for DeepSeek Harness (DSH). It combines a visual sidebar, an embedded project backend, DSH-routed AI assistance, 12 virtual production roles, and a storyboard prompt workshop.

Automatic drafts include a downloadable creative review. It records the purpose of scenes and dialogue, character choices, and a separate picture, sound and combined review of each final prompt. These observations refer to text only. Lighting contrast, quality and shadow detail are carried from cinematography to scene art, dramatic frames and video instructions.

The camera view now determines screen position at each cut. The set plan preserves seats, furniture, object locations and openings. Copyable prompts list stable image aliases on the first line and repeat them at first mention. Select the matching images in the target app. API requests retain the vendor's native slots. The delivery pack also checks frame reuse and lists local and edited mask times.

Automatic and unattended runs accept an optional list of required story events. The checker maps prompt evidence and post-production cues to the planned cut. Without an independent list, it checks only detectable cues and production records. See the [delivery guide](docs/full-pack-standard.md).

**Stable release 1.18.27** · [GitHub Release downloads](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v1.18.27) · [Download ZIP](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/v1.18.27/dsh-ai-film-studio-1.18.27.zip) · [SHA-256](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/v1.18.27/dsh-ai-film-studio-1.18.27.zip.sha256) · MIT License

**Compatibility boundary:** DSH 0.3.0-rc.1 WebServer owner-Peer and official Plugin Manager contracts are supported, with legacy authentication fallback retained. Only `web` is declared in `compatibility.profiles`; DSH Desktop runtime acceptance has not been performed.


- Repository: <https://github.com/AI-Scarlett/dsh-ai-film-studio>
- Install spec: `github:AI-Scarlett/dsh-ai-film-studio`
- License: MIT

## Quick workflow

Use the [reading guide](docs/full-pack-standard.md) and [twelve-section template](docs/full-pack-template.md). Asset prompts immediately precede the video prompts. Run `node pre-check.bundle.mjs --accept --reading film.md` beside the standalone checker to review the exported Markdown.

For a saved project, follow **Project → Screenplay → Script review and approval → Breakdown & setup → Shot assets → Shot prompts → Continuity**. Start with the story card or paste a screenplay and save it. Approve that version before running the breakdown. Write the breakdown back into the project before preparing assets and prompts.

**Standalone production** works one text stage at a time. Download the result before leaving. For an automatic draft, open **Production planning** and select **Unattended · automatic text checks**. Choose the source and model, set the request cap and start the run. The cap counts calls including separately metered format repairs. Unconfirmed requests stay on hold.

When adapting a story, the optional brief separates the original source from the adaptation goal, visible cast, offscreen voices, locked lines, audience cues and asset limits. Cue matches are literal text matches. Check their meaning against the actual scenes. Check the combined file with `--accept` after editing. Confirm the receipt hash and `ready` before handoff. Formal approval and video generation remain separate steps.

## Features

- Read and revise a complete story before generating asset profiles, or keep an existing manuscript intact and add profiles only.
- Resume long scripts from saved batches when inputs match. Review dialogue, action direction and source references before exporting shot prompts.
- Project and screenplay version management with story briefs and restore history.
- AI screenwriting, review scoring, structural checks, doctor edits, and review-guided rewrites.
- Review gate before screenplay breakdown; breakdown extracts dialogue, characters, props, scenes, and connected shots, with coverage checks and long-script chunking.
- Character profile fields `ethnicity` and `cultural_style` are separate. Project defaults may be inherited, while each character can override each field independently.
- Twelve virtual production roles, including character design (07), costume/prop design (09), image/video prompt roles, and continuity review.
- Storyboard Studio generates reusable asset prompts and per-vendor shot prompts, accepts a fixed shot plan, supports one-shot redraws, asset locking, and prompt learning.
- Model-facing tools are registered with the DSH Host; model selection uses DSH's configured provider/model routes.
- Production constraints run preflight checks, inject cross-stage rules, perform postflight semantic audits, and allow evidence-backed human decisions (intentional/fixed/dismissed) in System and Storyboard views. Automatic results are persisted when a Film Studio project ID is available; manual decisions merge on deduplicated source versions. Deterministic matches are candidates, not verdicts; semantic model failures report `partial`.

### Character identity: two separate axes

| Field | Meaning | Examples |
|---|---|---|
| `ethnicity` | Biological ethnicity, people group, or species; used as an appearance-DNA anchor | `East Asian`, `Middle Eastern / Arab`, `Elf`, `Cyborg / Android` |
| `cultural_style` | Cultural and era-specific attire system; guides garments, fabrics, patterns, and accessories | `Modern urban business`, `Traditional Chinese historical attire`, `Cyberpunk techwear` |

The effective value for a field is character override first, then project default. If both are blank, the model may infer from the script, but must not infer clothing, religion, personality, or background from ethnicity alone. Role 07 turns the ethnicity label into concrete visual anchors (skin tone, facial structure, eyes, and hair) and keeps the base attire consistent with `cultural_style` and the script's era. Role 09 designs scene/block-specific costume looks without altering locked appearance DNA. The system page documents these duties; the project UI allows users to edit defaults and character overrides.

## Install in DSH

For automatic updates use the full commit-pinned source from the v1.18.27 Release notes in DSH Plugin Manager. The tag below is for fixed installations only:

```text
github:AI-Scarlett/dsh-ai-film-studio#v1.18.27
```

Release assets and SHA-256 are listed at [the 1.18.27 release page](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v1.18.27); the download archive does not itself install or mutate a DSH Profile.

When an upgrade is available but the current source is not updatable, use the copyable commit source shown by the checker or the [v1.18.27 release notes](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v1.18.27). No migration is required just to check the current version.

DSH's `updateBundle()` API only updates Git bundles pinned to a full commit. Existing tag-pinned installations need this one-time manual migration; after that, Film Studio updates the current Profile through DSH's official plugin manager.

If the installer accepts a URL, use:

```text
https://github.com/AI-Scarlett/dsh-ai-film-studio
```

Then reload the plugin (or restart DSH if requested), open **AI 影视工作室** in the sidebar, and create a project. Configure at least one DSH model route for AI writing/review/breakdown/generation features. A DSH restart may be needed to load changed Host-side code after an update.

## Default local mode

The Host embeds the project backend. No separate FastAPI Gateway, gateway token, ComfyUI, GPU worker, or port `8780` is needed for the current default workflow.

Project and screenplay data are stored under:

```text
$DSH_HOME/film-studio-data
```

When `DSH_HOME` is unset, the usual location is `~/.dsh/film-studio-data` (Windows: `%USERPROFILE%\\.dsh\\film-studio-data`). The virtual crew and Storyboard Studio keep their own data under DSH's home directory. Production audit reports are stored at `$DSH_HOME/film-studio-audits/audits.json`; at most 30 reports per project are retained, including bounded evidence excerpts that may contain private screenplay content (the full audited artifact is not stored again). Treat this file as private project data. Back up user data before uninstalling or moving a DSH home.

## Optional legacy remote Gateway

Only use this when deliberately connecting to a separately operated compatible legacy Gateway. Configure the plugin row, for example:

```yaml
mode: remote
gatewayBaseUrl: https://<gateway-host>:8780
allowRemoteGateway: true
allowedGatewayHosts:
  - <gateway-host>
requestTimeoutMs: 30000
```

Remote mode requires the Gateway to be deployed separately and the same bearer token on both ends. DSH can read `gatewayToken` from plugin config, the environment variable named by `gatewayTokenEnv` (default `FILM_STUDIO_API_TOKEN`), or `~/.dsh/film-studio.token`. Keep tokens out of source control and logs. Remote mode is opt-in; non-local destinations are rejected unless explicitly enabled and allowlisted.

## Scope and limitations

The current plugin scope is:

```text
project/story → screenplay → review → breakdown → visual assets → shot prompts → project shot backfill
```

Final prompts receive a version-bound eight-dimension executability audit. Event coverage checks structured actions and independent per-shot semantic reviews; continuity validation also checks state changes inside a shot. See the repository's [Prompt Delivery Benchmark guide](../docs/prompt-delivery-benchmark.md) for the maintainer benchmark format.

Video analysis, direct video rendering, ComfyUI operation, and GPU scheduling are not part of the current plugin workflow. Storyboard Studio creates prompts for external generation products; it does not render finished video or generate frame images. The keyframe prompt compiler prepares first/last frame instructions, but real image files must be supplied before those modes pass preflight. See the [user review guide](docs/user-review-judgment-guide.md) for the human review boundary.

## Development and tests

Requirements: a supported Node.js runtime for the installed DSH environment; Python 3 for the optional Gateway/shared contract tests.

```bash
npm run build:client
npm test
npm run lint
python3 -m pytest -q
npm pack --dry-run
```

The repository root is the installable package; implementation is under `dsh-plugin/`. Client copy and transport sources are under `client-src/`; `npm run build:client` writes the self-contained runtime bundle to `src/client.js`, and tests run this build automatically. The package contains the generated runtime bundle and needs no install-time `prepare` script. Passing local tests is not the same as verifying installation or UI rendering in a real DSH Profile.

## Security and data handling

- The browser Client sends requests to same-origin DSH Host routes; it does not store model-provider keys or Gateway bearer tokens.
- Automatic update checks use DSH's authenticated Connection Fetch route (`/api/dsh-ai-film-studio/update`); confirmed installs call the official `ctx.pluginManager.updateBundle()` service and never search for a `dsh` CLI executable. The first migration from an older version-tag install must be installed once from a full commit SHA, which enables DSH's safe Git update path.
- Local mode writes project-owned data under DSH home; it does not contact an external Gateway.
- Optional remote mode uses a bounded API allowlist, Host/Origin and browser-session checks, host allowlisting, and request size limits. See [`SECURITY.md`](SECURITY.md).
- No DSH core code or official DSH package is modified or shadowed.

See [`docs/DETAIL.md`](docs/DETAIL.md) for the full workflow and [`SECURITY.md`](SECURITY.md) for the security boundary.

### Local draft readback in 0.18.17

Run the bundled pre-check with `--full --strict draft.md` on a production prompt pack. Use `--all --strict` for a full project with a story bible, script and review sections. Exit 0 indicates structural acceptance, 1 indicates blockers and 2 indicates unresolved warnings. These checks never record a human decision or verify that a vendor accepted an upload.

A second reader can provide a separate, optional coverage appendix via `appendCoverageReview(markdown, review)` in `src/production/coverage-appendix.mjs`. The original export must be preserved byte for byte. Supply its SHA-256 in `markdownHash`, the independent check's `passed` and `missing` fields, and `result` containing the following evidence.

- `events` must cover every event exactly once, with `id`, `ids` listing its asset IDs and `evidence` documenting the source interpretation.
- `assets` must list the actual `id`, `shot`, a continuous `quote` from that shot's prompt body, the reason in `basis` and the verified `use` as `direct` or `single_prop`. A text-only prop must belong to exactly one clip. Verify its material, quantity, holder and visibility against the script and the prop record. Do not classify a missing reference as a text-only prop.
- `coverage_qc` records the independent reader's `passed` and `missing_entities`. Missing evidence, scope mismatches and stale source hashes require review. The checksum detects changed drafts and does not authenticate a reader.

Appending is an explicit second step. The authoring pass cannot self-certify these results. See the synthetic example in `test/history-intake.test.js`.
