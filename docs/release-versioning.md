# Release and package versioning

The repository root is the installable DSH Bundle. Its `package.json`, `cordis.patch.yml`, and `package-lock.json` are the canonical package and lock metadata. `dsh-plugin/package.json` mirrors the bundle's identity and version while describing the implementation subdirectory; it has no separate dependency lock because runtime dependencies are not duplicated there. `pnpm-lock.yaml` is not used.

`npm run lint` includes `scripts/verify-package-contract.mjs`, which checks both manifests, the canonical npm lock, entry points, and the bundle patch paths. Release preparation must update both package manifests, the root lock, README, INSTALL, CHANGELOG, and the versioned release manifest together.

This static contract check does not prove DSH Web/Desktop installation, runtime health, or generated-video quality.
