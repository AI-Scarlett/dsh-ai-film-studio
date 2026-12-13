/**
 * Resolve the authenticated request context supplied by either the current
 * DSH WebServer (owner Peer) or the legacy browser Connection API.
 *
 * Current DSH performs Host/Origin and credential admission before calling a
 * WebServer handler, then passes the admitted Peer. Older releases expose
 * requestRejection() instead. Never infer trust from request headers here.
 */
export function authorizeOwnerRequest({ connection, req, peer } = {}) {
  if (peer !== undefined) {
    return peer?.principal?.kind === "owner"
      ? { ok: true }
      : { ok: false, status: 403, code: "OWNER_REQUIRED" }
  }

  if (typeof connection?.requestRejection !== "function") {
    return { ok: false, status: 503, code: "CONNECTION_UNAVAILABLE" }
  }

  const rejection = connection.requestRejection(req)
  return rejection === undefined
    ? { ok: true }
    : { ok: false, status: Number.isInteger(rejection) ? rejection : 401, code: "UNAUTHORIZED" }
}
