# Install DSH AI Film Studio 0.11.13

- Product: DSH Bundle (`dsh-ai-film-studio`)
- License: MIT (see `LICENSE` in the release archive)
- Source: https://github.com/AI-Scarlett/dsh-ai-film-studio
- Release: https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v0.11.13
- SHA-256: https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/v0.11.13/dsh-ai-film-studio-0.11.13.zip.sha256
- Release manifest: https://raw.githubusercontent.com/AI-Scarlett/dsh-ai-film-studio/v0.11.13/release/0.11.13/manifest.json

## Install via DSH

Use the official DSH plugin manager and install the fixed release source:

```text
github:AI-Scarlett/dsh-ai-film-studio#v0.11.13
```

For automatic updates, perform a one-time migration by replacing the tag above with the release's full 40-character commit SHA in DSH Plugin Manager:

```text
github:AI-Scarlett/dsh-ai-film-studio#<the 40-character commit SHA for v0.11.13>
```

DSH's official `updateBundle()` API updates Git bundles pinned to a full commit. A tag-pinned installation can run the plugin, but it must be migrated once to this commit-pinned source before automatic updates are available.

If downloading the GitHub archive directly, it is a source/bundle archive; it does not install or mutate a DSH Profile. Install through the official DSH plugin manager. Back up DSH Film Studio data before upgrade.

The published `dsh-ai-film-studio-0.11.13.zip` is a convenience archive containing the installable repository package at `package/` plus this install guide and the MIT license. Verify its adjacent `.sha256` file before use.
