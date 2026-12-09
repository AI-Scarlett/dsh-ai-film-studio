# Run the Film Integration Gateway on this Windows machine.
#
#   pwsh -File scripts/run-local-gateway.ps1
#
# The DSH plugin is configured for http://127.0.0.1:8780. The token comes from
# $FILM_STUDIO_API_TOKEN or ~/.dsh/film-studio.token. This gateway only serves
# project/screenplay/review/breakdown/storyboard prompt work.
param(
  [string]$Config = "",
  [int]$Port = 8780
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
if (-not $Config) { $Config = Join-Path $repo "config/film-studio.local.yaml" }

$python = Join-Path (Split-Path -Parent $repo) ".venv/Scripts/python.exe"
if (-not (Test-Path -LiteralPath $python)) { $python = "python" }

if (-not $env:FILM_STUDIO_API_TOKEN) {
  $tokenFile = Join-Path $env:USERPROFILE ".dsh/film-studio.token"
  if (Test-Path -LiteralPath $tokenFile) {
    $env:FILM_STUDIO_API_TOKEN = (Get-Content -LiteralPath $tokenFile -Raw).Trim()
  } else {
    throw "No gateway token. Set FILM_STUDIO_API_TOKEN or write ~/.dsh/film-studio.token."
  }
}

$env:FILM_STUDIO_CONFIG = $Config
$env:PYTHONPATH = @(
  (Join-Path $repo "shared"),
  (Join-Path $repo "gateway")
) -join [IO.Path]::PathSeparator

Write-Host "Film gateway: http://127.0.0.1:$Port"
Write-Host "Config: $Config"
Write-Host "Press Ctrl+C to stop."
& $python -m uvicorn --factory gateway.main:create_app --host 127.0.0.1 --port $Port
