$ErrorActionPreference = 'Stop'
$consentScript = $env:PATCH_CONSENT_SCRIPT
if (-not $consentScript -or -not (Test-Path -LiteralPath $consentScript -PathType Leaf)) {
  Write-Output 'PATCH_CONSENT:SCRIPT_MISSING'
  exit 125
}

# Start-Process gives Read-Host its own interactive console. The parent agent
# waits for the decision without passing its stdin or agent credential.
$arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $consentScript + '"'
$child = $null
try {
  Write-Output 'PATCH_CONSENT:LAUNCHING'
  $child = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList $arguments -WindowStyle Normal -PassThru
  Write-Output 'PATCH_CONSENT:WINDOW_STARTED'
  if (-not $child.WaitForExit(120000)) {
    try { $child.Kill() } catch { }
    Write-Output 'PATCH_CONSENT:PROMPT_TIMEOUT'
    exit 124
  }
  Write-Output ('PATCH_CONSENT:PROMPT_EXIT_' + $child.ExitCode)
  exit $child.ExitCode
} catch {
  Write-Output 'PATCH_CONSENT:LAUNCH_FAILED'
  exit 125
} finally {
  if ($child) { $child.Dispose() }
}
