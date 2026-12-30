# Install DSH AI Film Studio 0.18.21 (local build)

Use the locally built npm archive for 0.18.21. The links below refer to the previous public release, 0.18.16.

- Product: DSH Bundle (`dsh-ai-film-studio`)
- License: MIT (see `LICENSE` in the release archive)
- Source: https://github.com/AI-Scarlett/dsh-ai-film-studio
- Release: https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v0.18.16
- SHA-256: https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/v0.18.16/dsh-ai-film-studio-0.18.16.zip.sha256
- Release manifest: https://raw.githubusercontent.com/AI-Scarlett/dsh-ai-film-studio/v0.18.16/release/0.18.16/manifest.json

v0.18.21 is an unpublished test build. The following checksum URL is reserved for a future release.

`https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/v0.18.21/dsh-ai-film-studio-0.18.21.zip.sha256`

The root bundle includes its public workflow files in `package/.dsh/skills/`. Keep them with the extracted package. To check a delivery after extraction, run `node .dsh/skills/storyboard-and-prompt-engineer/pre-check.mjs path/to/prompt-pack.json` from `package/`.

For offline checks, copy only `package/.dsh/skills/storyboard-and-prompt-engineer/pre-check.bundle.mjs`. Run `node pre-check.bundle.mjs --full --strict film.md`. Exit codes 0, 1 and 2 mean passed, blocked and review required. Node 18.20.4 was tested for this standalone checker. The studio requires Node 22 or later.

## Install via DSH

For automatic updates, copy the full commit-pinned source from the GitHub Release notes into DSH Plugin Manager. The tag below is for fixed installations only:

```text
github:AI-Scarlett/dsh-ai-film-studio#v0.18.16
```

When an upgrade is available but the current source is not updatable, use the copyable commit source shown by the checker or the [v0.18.16 release notes](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v0.18.16). No migration is required just to check the current version.

DSH's official `updateBundle()` API updates Git bundles pinned to a full commit. A tag-pinned installation can run the plugin, but it must be migrated once to this commit-pinned source before automatic updates are available.

If downloading the GitHub archive directly, it is a source/bundle archive; it does not install or mutate a DSH Profile. Install through the official DSH plugin manager. Back up DSH Film Studio data before upgrade.

The `dsh-ai-film-studio-0.18.16.zip` is a convenience archive containing the installable repository package at `package/` plus this install guide and the MIT license. Verify its adjacent `.sha256` file before use.
