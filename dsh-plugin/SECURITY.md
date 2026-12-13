# Security

## Default local mode

The normal workflow uses the Host-embedded project backend. Project data is written under `$DSH_HOME/film-studio-data` (usually `~/.dsh/film-studio-data` when `DSH_HOME` is unset). The Client does not hold model-provider credentials; AI work uses the model routes configured in DSH. The plugin does not start ComfyUI, FFmpeg, GPU workers, or a separate Gateway in local mode.

## Optional legacy remote Gateway

Remote mode is opt-in. Non-local Gateway URLs are rejected unless `allowRemoteGateway: true` is set, and `allowedGatewayHosts` can constrain the exact target host. Deployments should use HTTPS or a trusted encrypted tunnel; plain HTTP should only be used on a protected network. The bearer token is read by the Host from plugin config, the environment variable named by `gatewayTokenEnv` (default `FILM_STUDIO_API_TOKEN`), or `~/.dsh/film-studio.token`. It is never placed in browser page state or returned in route responses.

## Browser bridge

- `/film-studio` requests are admitted by `connection.requestRejection` before business logic runs; the route only accepts catalogued API operations and is not an open HTTP proxy.
- Automatic update checks and confirmed installs use the exact DSH Connection Fetch route `/api/dsh-ai-film-studio/update`. DSH authenticates these requests before invoking the plugin; the plugin does not substitute caller-controlled Host/Origin headers or an unsigned token.
- JSON command bodies have a configured size bound; project IDs and upload names are validated.
- The Client calls same-origin Host endpoints and never sends a Gateway token itself.

## Data and scope

- Project, screenplay, crew, storyboard, and logic audit data are user-owned local files. Audit history is stored in `$DSH_HOME/film-studio-audits/audits.json`, keeps at most 30 records per project, and stores bounded evidence excerpts (which may contain private screenplay text) but not full audited artifacts. Automatic audit history is keyed to the selected Film Studio project when that ID is supplied; otherwise the UI shows the returned report but history is unattached. Back up and protect it as private creative data; it is not automatically deleted on plugin uninstall.
- Character `ethnicity` and `cultural_style` are explicit creative inputs. The plugin keeps them orthogonal and does not infer clothing, religion, personality, or background from ethnicity.
- The current plugin does not offer video analysis, ComfyUI controls, GPU scheduling, or direct video rendering.
- The plugin does not modify DSH core code or official DSH packages.

For vulnerability reports, use the repository's private security contact where available. Do not include bearer tokens, model keys, private screenplays, or complete user-data directories in public issues.
