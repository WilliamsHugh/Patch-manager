$ErrorActionPreference = 'Stop'
$agentRoot = Split-Path -Parent $PSScriptRoot
$scriptRoot = Join-Path $agentRoot 'src'
if (-not (Test-Path -LiteralPath (Join-Path $scriptRoot 'launch-install-consent.ps1'))) {
  $scriptRoot = Join-Path $agentRoot 'app'
}

$env:PATCH_CONSENT_SCRIPT = Join-Path $scriptRoot 'install-consent.ps1'
$env:PATCH_INSTALL_PLAN = 'Local window diagnostic - no server request'
$env:PATCH_INSTALL_DEVICE = 'This computer (diagnostic only)'
$env:PATCH_INSTALL_TITLE = 'No update will be downloaded or installed'
$env:PATCH_INSTALL_UPDATE_ID = '00000000-0000-0000-0000-000000000000'
$env:PATCH_DECISION_PATH = Join-Path ([System.IO.Path]::GetTempPath()) ('patchflow-consent-test-' + [guid]::NewGuid().ToString() + '.txt')

try {
  Write-Host 'Opening the same local consent window used by the agent. Choose D to test it.'
  & (Join-Path $PSHOME 'powershell.exe') -NoProfile -ExecutionPolicy Bypass -File (Join-Path $scriptRoot 'launch-install-consent.ps1')
  $exitCode = $LASTEXITCODE
  $decision = if (Test-Path -LiteralPath $env:PATCH_DECISION_PATH) {
    [System.IO.File]::ReadAllText($env:PATCH_DECISION_PATH).Trim([char]0xFEFF).Trim()
  } else { 'MISSING' }
  if ($decision -notin @('ACCEPT', 'DECLINED', 'CANCELLED', 'PROMPT_ERROR', 'MISSING')) { $decision = 'INVALID' }
  Write-Host "Launcher exit code: $exitCode; decision file: $decision"
  Write-Host 'This diagnostic did not call the API or Windows Update.'
} finally {
  Remove-Item -LiteralPath $env:PATCH_DECISION_PATH -ErrorAction SilentlyContinue
}
