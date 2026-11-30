# Security

This plugin is a localhost client for Film Integration Gateway.

- Default gateway address is `127.0.0.1`. Non-local gateway URLs are rejected by the client.
- The API token is read from `FILM_STUDIO_API_TOKEN` and is not written to logs or tool results.
- The plugin does not start Qwen, ComfyUI, or FFmpeg itself.
- Model or node updates are not exposed as tools.
- Overwriting approved screenplays, deleting assets, and editing ComfyUI workflows require an explicit confirmation at the gateway.
