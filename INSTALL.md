# Install DSH AI Film Studio 0.16.0

- Product: DSH Bundle (`dsh-ai-film-studio`)
- License: MIT (see `LICENSE` in the release archive)
- Source: https://github.com/AI-Scarlett/dsh-ai-film-studio
- Release: https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v0.16.0
- SHA-256: https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/v0.16.0/dsh-ai-film-studio-0.16.0.zip.sha256
- Release manifest: https://raw.githubusercontent.com/AI-Scarlett/dsh-ai-film-studio/v0.16.0/release/0.16.0/manifest.json

## Install via DSH

For automatic updates, copy the full commit-pinned source from the GitHub Release notes into DSH Plugin Manager. The tag below is for fixed installations only:

```text
github:AI-Scarlett/dsh-ai-film-studio#v0.16.0
```

When an upgrade is available but the current source is not updatable, use the copyable commit source shown by the checker or the [v0.16.0 release notes](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v0.16.0). No migration is required just to check the current version.

DSH's official `updateBundle()` API updates Git bundles pinned to a full commit. A tag-pinned installation can run the plugin, but it must be migrated once to this commit-pinned source before automatic updates are available.

If downloading the GitHub archive directly, it is a source/bundle archive; it does not install or mutate a DSH Profile. Install through the official DSH plugin manager. Back up DSH Film Studio data before upgrade.

The published `dsh-ai-film-studio-0.16.0.zip` is a convenience archive containing the installable repository package at `package/` plus this install guide and the MIT license. Verify its adjacent `.sha256` file before use.
