$ErrorActionPreference = 'Stop'
function Emit-Result($status, $code, $summary) {
  [PSCustomObject]@{ status = $status; errorCode = $code; errorSummary = $summary } | ConvertTo-Json -Compress
}
try {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Emit-Result 'FAILED' 'ELEVATION_REQUIRED' 'Run the interactive agent as Administrator on the selected Windows VM.'
    exit 0
  }
  $updateId = $env:PATCH_INSTALL_UPDATE_ID
  if ($updateId -notmatch '^[0-9a-fA-F-]{36}$') { throw 'Invalid Windows update ID' }
  $session = New-Object -ComObject Microsoft.Update.Session
  $searcher = $session.CreateUpdateSearcher()
  $search = $searcher.Search("IsInstalled=0 and Type='Software'")
  $matched = @(foreach ($candidate in $search.Updates) {
    if ($candidate.Identity.UpdateID -eq $updateId) { $candidate }
  })
  if ($matched.Count -ne 1) {
    Emit-Result 'FAILED' 'UPDATE_UNAVAILABLE' 'The selected update is no longer available from the configured Windows Update source.'
    exit 0
  }
  $update = $matched[0]
  if (-not $update.EulaAccepted) {
    Emit-Result 'FAILED' 'EULA_REQUIRED' 'Windows Update requires a separate license acceptance for this update.'
    exit 0
  }
  $collection = New-Object -ComObject Microsoft.Update.UpdateColl
  [void]$collection.Add($update)
  $downloader = $session.CreateUpdateDownloader()
  $downloader.Updates = $collection
  $download = $downloader.Download()
  if ($download.ResultCode -ne 2) {
    Emit-Result 'FAILED' 'DOWNLOAD_FAILED' "Windows Update download result: $($download.ResultCode); HRESULT: $($download.HResult)."
    exit 0
  }
  Write-Output 'PHASE:INSTALLING'
  $installer = $session.CreateUpdateInstaller()
  $installer.Updates = $collection
  $installation = $installer.Install()
  $item = $installation.GetUpdateResult(0)
  if ($installation.ResultCode -ne 2 -or $item.ResultCode -ne 2) {
    Emit-Result 'FAILED' 'INSTALL_FAILED' "Windows Update installation result: $($installation.ResultCode); HRESULT: $($item.HResult)."
    exit 0
  }
  if ($installation.RebootRequired) {
    Emit-Result 'RESTART_REQUIRED' $null $null
  } else {
    Emit-Result 'INSTALLED' $null $null
  }
} catch {
  $message = $_.Exception.Message
  if ($message.Length -gt 400) { $message = $message.Substring(0, 400) }
  Emit-Result 'FAILED' 'WINDOWS_UPDATE_ERROR' $message
}
