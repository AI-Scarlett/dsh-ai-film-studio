# Copy the 0.7.0 gateway changes to the Ubuntu GPU host and restart it.
#
#   pwsh -File scripts/deploy-gateway.ps1
#   pwsh -File scripts/deploy-gateway.ps1 -TargetHost 192.168.3.26 -User admin1
#
# The script only copies the two runtime files the new pipeline needs; it does
# not touch the virtualenv, config, model weights or ComfyUI. SSH must already
# work for the target account (a Tailscale SSH browser check is fine: run the
# command, visit the printed URL, then run the script again).
param(
  [string]$TargetHost = "100.106.208.57",
  [string]$User = "admin1",
  [string]$RemoteRoot = "/home/admin1/film-studio",
  [string]$Service = "film-gateway"
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$target = "$User@$TargetHost"

Write-Host "Checking SSH to $target ..."
& ssh -o BatchMode=yes -o ConnectTimeout=8 $target "true"
if ($LASTEXITCODE -ne 0) {
  Write-Host ""
  Write-Host "SSH is not ready. If Tailscale printed an authorization URL, open it in a browser once, then rerun this script." -ForegroundColor Yellow
  Write-Host "Manual alternative:" -ForegroundColor Yellow
  Write-Host "  scp shared/film_studio/repository.py ${target}:${RemoteRoot}/shared/film_studio/repository.py"
  Write-Host "  scp gateway/gateway/main.py        ${target}:${RemoteRoot}/gateway/gateway/main.py"
  Write-Host "  ssh ${target} 'sudo systemctl restart $Service'"
  exit 1
}

$files = @(
  @{ Local = "shared/film_studio/repository.py"; Remote = "shared/film_studio/repository.py" },
  @{ Local = "gateway/gateway/main.py"; Remote = "gateway/gateway/main.py" }
)
foreach ($file in $files) {
  $localPath = Join-Path $repo $file.Local
  if (-not (Test-Path -LiteralPath $localPath)) { throw "missing local file: $localPath" }
  $remotePath = "$RemoteRoot/$($file.Remote)"
  Write-Host "Copying $($file.Local) -> ${target}:$remotePath"
  & scp $localPath "${target}:$remotePath"
  if ($LASTEXITCODE -ne 0) { throw "scp failed for $($file.Local)" }
}

Write-Host "Restarting $Service ..."
& ssh $target "sudo systemctl restart $Service"
if ($LASTEXITCODE -ne 0) { throw "service restart failed" }

Write-Host "Gateway health:"
& ssh $target "curl -s http://$TargetHost:8780/health"
if ($LASTEXITCODE -ne 0) { throw "health check failed" }
Write-Host ""
Write-Host "Done. The plugin's 'write prompts back to project' should now use the batch endpoint." -ForegroundColor Green
