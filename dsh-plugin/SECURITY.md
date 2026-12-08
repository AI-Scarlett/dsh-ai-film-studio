# Security

This plugin is a thin client for Film Integration Gateway. The default is a
localhost gateway; a reviewed LAN deployment can opt in explicitly.

## Gateway credentials

- Default gateway address is `127.0.0.1`. Non-local gateway URLs are rejected unless the host config sets `allowRemoteGateway: true`, and `allowedGatewayHosts` can pin the exact host.
- Remote gateways must still use a bearer token; plain HTTP is only acceptable on a trusted LAN or through an SSH tunnel.
- The API token is read from the config, the environment variable named by `gatewayTokenEnv` (default `FILM_STUDIO_API_TOKEN`), or `~/.dsh/film-studio.token`. It is not written to logs, page state, or tool results.

## Browser bridge

The workbench page runs in the same window as DSH, so it reaches the gateway
through the Host route `/film-studio` instead of holding credentials:

- Every request is admitted by DSH Connection (`requestRejection`): Host/Origin fence plus browser-session authentication. An unauthenticated page receives 401/403 before any gateway call.
- The route is a closed allowlist of catalogued operations (`/film-studio/api/call`); it is not an open HTTP proxy, and unknown operation names are refused.
- JSON command bodies are capped at 4 MiB; project ids and upload file names are validated before use.
- Uploads stream the browser body to the gateway ingest endpoint, and render previews stream gateway bytes back; neither writes files on the DSH machine.
- `/film-studio/api/state` reports the gateway URL, remote/local mode, and whether a token is configured — never the token itself.

## Behaviour

- The plugin does not start Qwen, ComfyUI, or FFmpeg itself.
- Model or node updates are not exposed as tools or buttons.
- Overwriting approved screenplays, deleting assets, and editing ComfyUI workflows require an explicit confirmation at the gateway; none of those confirmation-free paths are wired into the page.
