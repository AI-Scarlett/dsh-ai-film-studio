# Install DSH AI Film Studio 1.18.26

- Product: DSH Bundle (`dsh-ai-film-studio`)
- License: MIT (see `package/dsh-plugin/LICENSE` in the release archive)
- Source: https://github.com/AI-Scarlett/dsh-ai-film-studio
- Release: https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v1.18.26
- SHA-256: https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/v1.18.26/dsh-ai-film-studio-1.18.26.zip.sha256
- Release manifest: https://raw.githubusercontent.com/AI-Scarlett/dsh-ai-film-studio/v1.18.26/release/1.18.26/manifest.json

The root bundle includes its public workflow files in `package/.dsh/skills/`. Keep them with the extracted package. To check a delivery after extraction, run `node .dsh/skills/storyboard-and-prompt-engineer/pre-check.mjs --accept path/to/film.md` from `package/`.

For offline checks, copy only `package/.dsh/skills/storyboard-and-prompt-engineer/pre-check.bundle.mjs`. Run `node pre-check.bundle.mjs --accept film.md`. Exit codes 0, 1 and 2 mean passed, blocked and review required. For cross-agent comparisons, use the same file and standalone checker. Compare both SHA-256 values in `receipt` and check `ready` and `status` before delivery. The studio requires Node 22 or later.

For the twelve-section Markdown edition, see `package/dsh-plugin/docs/full-pack-standard.md` and `package/dsh-plugin/docs/full-pack-template.md`. Run `node pre-check.bundle.mjs --accept --reading film.md` beside the standalone checker for a Chinese text report. The technical archive is available separately.

## Install via DSH

For automatic updates, copy the full commit-pinned source from the GitHub Release notes into DSH Plugin Manager. The tag below is for fixed installations only:

```text
github:AI-Scarlett/dsh-ai-film-studio#v1.18.26
```

When an upgrade is available but the current source is not updatable, use the copyable commit source shown by the checker or the [v1.18.26 release notes](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v1.18.26). No migration is required just to check the current version.

DSH's official `updateBundle()` API updates Git bundles pinned to a full commit. A tag-pinned installation can run the plugin, but it must be migrated once to this commit-pinned source before automatic updates are available.

If downloading the GitHub archive directly, it is a source/bundle archive; it does not install or mutate a DSH Profile. Install through the official DSH plugin manager. Back up DSH Film Studio data before upgrade.

The `dsh-ai-film-studio-1.18.26.zip` is a convenience archive containing the installable repository package at `package/` plus this install guide and the MIT license. Verify its adjacent `.sha256` file before use.
