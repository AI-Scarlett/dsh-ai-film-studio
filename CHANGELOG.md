# Changelog

## 0.10.23

- Fall back to the canonical GitHub latest-release redirect and `git ls-remote` when the GitHub Releases API cannot be reached; surface both network causes if fallback also fails.
- Resolve DSH CLI locations with Windows-native paths and `dsh.exe`; add Windows Node CI coverage.

## 0.10.22

- Enforced server-side review, screenplay-version, story completion, skip-reason, and delivery gates.
- Unified local and Gateway project ID checks, streamed 200 MiB uploads, and allowed file extensions.
- Added structured Shot IR checks, vendor request preflight, bilingual asset validation, and per-shot production package output.
- Persisted storyboard metadata and crew plans on the film project; added JSON/SQLite readback checks and legacy revision-file compatibility.
- Added explicit confirmation and pinned-commit verification to plugin updates.
- Bound each update confirmation to a five-minute plan containing the target version, full commit, installed Profile list, and package-manifest/lockfile hashes; added single-use execution, a durable transaction journal, rollback, and recovery-required blocking.
- Restricted updates to Profiles that already declare this plugin; no longer adds the plugin to unrelated Profiles.
- Replaced outdated render/GPU setup documentation with the current prompt-production scope.
- Added project engine constraints, CI lint/Python checks, and dependency lockfiles.
- See the [0.10.22 release](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v0.10.22).

## 0.10.21

- See the [0.10.21 release](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v0.10.21).
