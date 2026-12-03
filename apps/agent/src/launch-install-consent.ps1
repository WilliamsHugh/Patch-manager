$ErrorActionPreference = 'Stop'
$consentScript = $env:PATCH_CONSENT_SCRIPT
if (-not $consentScript -or -not (Test-Path -LiteralPath $consentScript -PathType Leaf)) {
  exit 125
}

# Start-Process gives Read-Host its own interactive console. The parent agent
# waits for the decision without passing its stdin or agent credential.
$arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $consentScript + '"'
$child = $null
try {
  $child = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList $arguments -WindowStyle Normal -PassThru
  if (-not $child.WaitForExit(120000)) {
    try { $child.Kill() } catch { }
    exit 124
  }
  exit $child.ExitCode
} catch {
  exit 125
} finally {
  if ($child) { $child.Dispose() }
}
