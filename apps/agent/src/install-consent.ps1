$ErrorActionPreference = 'Stop'
try { $Host.UI.RawUI.WindowTitle = 'PatchFlow - Windows Update approval' } catch { }
Write-Host ''
Write-Host 'PatchFlow requests permission to install a Windows update on this computer.'
Write-Host "Plan: $env:PATCH_INSTALL_PLAN"
Write-Host "Device: $env:PATCH_INSTALL_DEVICE"
Write-Host "Update: $env:PATCH_INSTALL_TITLE"
Write-Host "Update ID: $env:PATCH_INSTALL_UPDATE_ID"
Write-Host 'Source: the Windows Update service configured on this computer.'
Write-Host 'The update may require a restart later. This agent will not restart this computer.'
Write-Host ''
Write-Host 'Press A to allow download and installation, or D to decline.'
try {
  $answer = Read-Host 'Choose A or D'
  $decision = if ($answer -ceq 'A' -or $answer -ceq 'a') { 'ACCEPT' } elseif ($answer -ceq 'D' -or $answer -ceq 'd') { 'DECLINED' } else { 'CANCELLED' }
  [System.IO.File]::WriteAllText($env:PATCH_DECISION_PATH, $decision, [System.Text.Encoding]::UTF8)
} catch {
  [System.IO.File]::WriteAllText($env:PATCH_DECISION_PATH, 'PROMPT_ERROR', [System.Text.Encoding]::UTF8)
  Write-Host ('The approval prompt could not read input (' + $_.Exception.GetType().Name + ').')
  Start-Sleep -Seconds 5
  exit 125
}
