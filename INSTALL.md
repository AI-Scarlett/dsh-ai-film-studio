# Install DSH AI Film Studio 0.10.36

- Product: DSH Bundle (`dsh-ai-film-studio`)
- License: MIT (see `LICENSE` in the release archive)
- Source: https://github.com/AI-Scarlett/dsh-ai-film-studio
- Release: https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v0.10.36
- SHA-256: https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/v0.10.36/dsh-ai-film-studio-0.10.36.zip.sha256

## Install via DSH

Use the official DSH plugin manager and install the fixed release source:

```text
github:AI-Scarlett/dsh-ai-film-studio#v0.10.36
```

To enable Film Studio's automatic updater, use this release's full 40-character commit SHA instead of the version tag above. DSH's official `updateBundle()` API updates Git bundles pinned to a full commit; an installation pinned only to `v0.10.36` works but requires a one-time manual migration to the commit-pinned source.

If downloading the GitHub archive directly, it is a source/bundle archive; it does not install or mutate a DSH Profile. Install through the official DSH plugin manager. Back up DSH Film Studio data before upgrade.

The published `dsh-ai-film-studio-0.10.36.zip` is a convenience archive containing the installable repository package at `package/` plus this install guide and the MIT license. Verify its adjacent `.sha256` file before use.
