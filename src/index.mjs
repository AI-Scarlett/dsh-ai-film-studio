/**
 * Root-package host entry.
 *
 * The DSH plugin manager expects the installed package root to expose `main`
 * and a Cordis patch. The implementation stays in `dsh-plugin/` so the
 * standalone plugin package and the monorepo keep one source of truth.
 */
export * from "../dsh-plugin/src/index.mjs"
