[CmdletBinding()]
param(
  [string]$ConfigPath,
  [string]$StateDirectory
)

$ErrorActionPreference = 'Stop'
$scriptDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
$sourceAgentDirectory = Split-Path -Parent $scriptDirectory
$repositoryDirectory = $null
if ($sourceAgentDirectory) {
  $sourceParent = Split-Path -Parent $sourceAgentDirectory
  if ($sourceParent) { $repositoryDirectory = Split-Path -Parent $sourceParent }
}
$portable = (Test-Path -LiteralPath (Join-Path $scriptDirectory 'node.exe') -PathType Leaf) -and
  (Test-Path -LiteralPath (Join-Path $scriptDirectory 'app\index.js') -PathType Leaf)
$source = $repositoryDirectory -and (Test-Path -LiteralPath (Join-Path $sourceAgentDirectory 'src\index.ts') -PathType Leaf) -and
  (Test-Path -LiteralPath (Join-Path $repositoryDirectory 'package-lock.json') -PathType Leaf)
$targetDirectory = if ($portable) { $scriptDirectory } else { $sourceAgentDirectory }
$agentEnvPath = Join-Path $targetDirectory '.env'
$launcherPath = Join-Path $scriptDirectory 'start-agent.cmd'

function Read-AgentEnv {
  param([string]$Path)

  $values = @{}
  foreach ($line in [System.IO.File]::ReadAllLines($Path)) {
    $text = $line.Trim()
    if (-not $text -or $text.StartsWith('#')) { continue }
    if ($text -notmatch '^([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$') {
      throw "Invalid line in $([System.IO.Path]::GetFileName($Path)). Download a new agent configuration."
    }
    $name = $Matches[1]
    $value = $Matches[2].Trim()
    if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or
        ($value.StartsWith("'") -and $value.EndsWith("'")))) {
      $value = $value.Substring(1, $value.Length - 2)
    }
    if ($values.ContainsKey($name)) { throw "Duplicate $name in agent configuration." }
    $values[$name] = $value
  }
  return $values
}

function Find-AgentConfig {
  param([string]$RequestedPath)

  if ($RequestedPath) {
    $file = Get-Item -LiteralPath $RequestedPath -ErrorAction Stop
    if ($file.PSIsContainer) { throw 'The configuration path must be a file.' }
    return $file.FullName
  }

  $downloadsDirectory = Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads'
  $candidates = @()
  foreach ($directory in @($targetDirectory, $scriptDirectory, $downloadsDirectory)) {
    if (Test-Path -LiteralPath $directory -PathType Container) {
      $candidates += @(Get-ChildItem -LiteralPath $directory -Filter 'agent-enrollment*.env' -File)
    }
  }
  $candidates = @($candidates | Sort-Object -Property FullName -Unique)
  if ($candidates.Count -eq 1) { return $candidates[0].FullName }
  if ($candidates.Count -gt 1) {
    Write-Host 'Choose the configuration downloaded from Devices > Pending requests:'
    for ($index = 0; $index -lt $candidates.Count; $index++) {
      Write-Host ("{0}. {1} ({2})" -f ($index + 1), $candidates[$index].FullName, $candidates[$index].LastWriteTime)
    }
    $answer = Read-Host 'Configuration number (blank to cancel)'
    $selection = 0
    if (-not [int]::TryParse($answer, [ref]$selection) -or $selection -lt 1 -or $selection -gt $candidates.Count) {
      throw 'Setup cancelled. Select a valid configuration file.'
    }
    return $candidates[$selection - 1].FullName
  }
  if (Test-Path -LiteralPath $agentEnvPath -PathType Leaf) {
    $embedded = Read-AgentEnv -Path $agentEnvPath
    if ($embedded['AGENT_ENROLLMENT_CODE'] -and -not $embedded['AGENT_DEVICE_ID'] -and -not $embedded['AGENT_API_TOKEN']) {
      return $agentEnvPath
    }
  }
  $picked = Select-AgentEnvFile -Title 'Select the downloaded agent-enrollment.env file'
  if ($picked) { return $picked }
  throw 'No batch configuration found. Download agent-enrollment.env from Devices > Pending requests.'
}

function Get-AgentApiUrl {
  param([string]$Address, [bool]$AllowLanHttp)
  try { $uri = [System.Uri]::new($address, [System.UriKind]::Absolute) }
  catch { throw 'The agent API URL is invalid. Download a new configuration.' }

  $path = $uri.AbsolutePath.TrimEnd('/')
  $loopback = @('localhost', '127.0.0.1', '::1') -contains $uri.Host
  $privateIpv4 = $uri.Host -match '^(?:10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+)$'
  $allowedHttp = $uri.Scheme -eq 'http' -and ($loopback -or ($AllowLanHttp -and $privateIpv4))
  if (($uri.Scheme -ne 'https' -and -not $allowedHttp) -or $uri.UserInfo -or $uri.Query -or
      $uri.Fragment -or -not $path.EndsWith('/api', [System.StringComparison]::Ordinal)) {
    throw 'Use an HTTPS API URL ending in /api, or enable LAN HTTP for a private IPv4 address.'
  }
  return $uri.GetLeftPart([System.UriPartial]::Authority) + $path
}

function Get-ValidatedConfig {
  param([hashtable]$Values)

  if ($Values.ContainsKey('AGENT_DEVICE_ID') -or $Values.ContainsKey('AGENT_API_TOKEN')) {
    throw 'Use a batch enrollment configuration without manual device credentials.'
  }
  $code = $Values['AGENT_ENROLLMENT_CODE']
  if ($code -cnotmatch '^pme_[A-Za-z0-9_-]{43}$') {
    throw 'The enrollment code is missing or invalid. Download a new configuration.'
  }
  $allowLanHttp = $Values['AGENT_ALLOW_LAN_HTTP'] -eq '1'
  return @{ ApiUrl = Get-AgentApiUrl -Address $Values['AGENT_API_URL'] -AllowLanHttp $allowLanHttp; Code = $code; AllowLanHttp = $allowLanHttp }
}

function Get-ManualConnection {
  param([hashtable]$Values, [string]$Path)

  if (-not $Values['AGENT_DEVICE_ID'] -and -not $Values['AGENT_API_TOKEN']) { return $null }
  if ($Values['AGENT_DEVICE_ID'] -notmatch '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' -or
      $Values['AGENT_API_TOKEN'] -cnotmatch '^pma_[A-Za-z0-9_-]{43}$' -or $Values['AGENT_ENROLLMENT_CODE']) {
    Write-Host "Found an unusable manual agent configuration at $Path. Its Device ID must be a UUID and its token must be the issued pma_ credential."
    return $null
  }
  try {
    $url = Get-AgentApiUrl -Address $Values['AGENT_API_URL'] -AllowLanHttp ($Values['AGENT_ALLOW_LAN_HTTP'] -eq '1')
    return @{ ApiUrl = $url; DeviceId = $Values['AGENT_DEVICE_ID']; Token = $Values['AGENT_API_TOKEN']; Path = $Path; AllowLanHttp = ($Values['AGENT_ALLOW_LAN_HTTP'] -eq '1') }
  } catch {
    Write-Host "Found manual credentials at $Path, but the API URL is invalid for setup."
    return $null
  }
}

function Find-SourceAgentEnv {
  $directory = $scriptDirectory
  for ($depth = 0; $depth -lt 7; $depth++) {
    $candidate = Join-Path $directory 'apps\agent\.env'
    if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
    $parent = Split-Path -Parent $directory
    if (-not $parent -or $parent -eq $directory) { break }
    $directory = $parent
  }
  return $null
}

function Get-SavedIdentity {
  param([string]$Directory)

  $file = Join-Path $Directory 'enrollment.json'
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $null }
  try {
    $identity = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
    if ($identity.installationId -notmatch '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' -or
        $identity.token -cnotmatch '^pma_[A-Za-z0-9_-]{43}$') { throw 'invalid identity' }
    $allowLanHttp = $identity.apiUrl -match '^http://(?:10\.|172\.|192\.168\.)'
    $apiUrl = Get-AgentApiUrl -Address $identity.apiUrl -AllowLanHttp $allowLanHttp
    if ($apiUrl -cne $identity.apiUrl) { throw 'different URL format' }
    return @{ Directory = $Directory; ApiUrl = $apiUrl; File = $file; AllowLanHttp = $allowLanHttp }
  } catch {
    Write-Host "Found an unreadable enrollment identity at $file; it will not be reused."
    return @{ Directory = $Directory; File = $file; Invalid = $true }
  }
}

function Resolve-StateDirectory {
  param([string]$Value, [string]$BaseDirectory)

  if (-not $Value) { return $null }
  $expanded = [Environment]::ExpandEnvironmentVariables($Value)
  if (-not [System.IO.Path]::IsPathRooted($expanded)) { $expanded = Join-Path $BaseDirectory $expanded }
  return [System.IO.Path]::GetFullPath($expanded)
}

function Request-NewEnrollment {
  param([hashtable]$Config)

  # Submit the new installation while the previous local configuration is still intact.
  # A successful response also reserves this identity if the batch expires before launch.
  $bytes = New-Object byte[] 32
  $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $random.GetBytes($bytes) } finally { $random.Dispose() }
  $token = 'pma_' + [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
  $identity = @{ apiUrl = $Config.ApiUrl; installationId = [System.Guid]::NewGuid().ToString(); token = $token }
  $operatingSystem = 'Windows ' + [Environment]::OSVersion.Version.ToString()
  $details = @{}
  try {
    $computer = Get-CimInstance -ClassName Win32_ComputerSystem -ErrorAction Stop
    $osInfo = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop
    $bios = Get-CimInstance -ClassName Win32_BIOS -ErrorAction Stop
    if ($osInfo.Caption) { $operatingSystem = $osInfo.Caption }
    $fields = @{ manufacturer = $computer.Manufacturer; model = $computer.Model; serialNumber = $bios.SerialNumber }
    foreach ($name in $fields.Keys) {
      $value = ([string]$fields[$name] -replace '\p{C}', '').Trim()
      if ($value) { $details[$name] = $value.Substring(0, [Math]::Min(120, $value.Length)) }
    }
  } catch { Write-Host 'Hardware details were unavailable; continuing with basic Windows identity.' }
  $operatingSystem = ($operatingSystem -replace '\p{C}', '').Trim()
  $operatingSystem = $operatingSystem.Substring(0, [Math]::Min(120, $operatingSystem.Length))
  $body = @{ installationId = $identity.installationId; hostname = [Environment]::MachineName; operatingSystem = $operatingSystem; agentVersion = 'agent-1.0.0' }
  foreach ($key in $details.Keys) { $body[$key] = $details[$key] }
  $url = $Config.ApiUrl + '/agent/enrollment/requests'
  try {
    $response = Invoke-RestMethod -Uri $url -Method Post -ContentType 'application/json' -Headers @{ 'x-enrollment-code' = $Config.Code; 'x-agent-token' = $token } -Body ($body | ConvertTo-Json -Compress) -TimeoutSec 15
  } catch {
    $status = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 }
    if ($status -eq 401) { throw 'The enrollment batch is expired or invalid. The existing agent configuration and identity were preserved. Download a fresh batch or rerun setup and choose Reuse.' }
    throw "The API could not accept the new enrollment (HTTP $status). The existing agent configuration and identity were preserved."
  }
  if ($response.status -ne 'PENDING') {
    throw 'The API did not accept the new enrollment as pending. The existing agent configuration and identity were preserved.'
  }
  return $identity
}

function Select-AgentEnvFile {
  param([string]$Title)

  if ($env:OS -ne 'Windows_NT') { return $null }
  Add-Type -AssemblyName System.Windows.Forms
  $dialog = New-Object System.Windows.Forms.OpenFileDialog
  $dialog.Title = $Title
  $dialog.Filter = 'Agent environment (.env)|*.env|All files|*.*'
  $dialog.FileName = '.env'
  if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { return $dialog.FileName }
  return $null
}

try {
  if (-not $portable -and -not $source) {
    throw 'Run setup-agent.cmd from a complete portable bundle or the apps/agent source folder.'
  }
  if ($portable -and -not (Test-Path -LiteralPath $launcherPath -PathType Leaf)) {
    throw 'start-agent.cmd is missing. Extract the complete Windows agent bundle before setup.'
  }

  $knownEnvs = @()
  $sourceEnvPath = Find-SourceAgentEnv
  $visited = @{}
  foreach ($path in @($agentEnvPath, $sourceEnvPath)) {
    if (-not $path -or $visited.ContainsKey($path)) { continue }
    $visited[$path] = $true
    if (Test-Path -LiteralPath $path -PathType Leaf) {
      $knownEnvs += @{ Path = $path; Values = Read-AgentEnv -Path $path }
    }
  }

  $manual = $null
  foreach ($entry in $knownEnvs) {
    $candidate = Get-ManualConnection -Values $entry.Values -Path $entry.Path
    if ($candidate) { $manual = $candidate; break }
  }

  $stateSources = @(@{ Value = $StateDirectory; Base = $targetDirectory })
  foreach ($entry in $knownEnvs) {
    $stateSources += @{ Value = $entry.Values['AGENT_STATE_DIR']; Base = (Split-Path -Parent $entry.Path) }
  }
  $stateSources += @{ Value = (Join-Path $env:LOCALAPPDATA 'PatchManagementAgent'); Base = $targetDirectory }
  $stateDirectories = @()
  $seenDirectories = @{}
  foreach ($item in $stateSources) {
    $directory = Resolve-StateDirectory -Value $item.Value -BaseDirectory $item.Base
    if ($directory -and -not $seenDirectories.ContainsKey($directory)) {
      $seenDirectories[$directory] = $true
      $stateDirectories += $directory
    }
  }

  $identities = @()
  foreach ($directory in $stateDirectories) {
    $found = Get-SavedIdentity -Directory $directory
    if ($found) { $identities += $found }
  }
  $identity = $null
  if ($identities.Count -eq 1) { $identity = $identities[0] }
  if ($identities.Count -gt 1) {
    Write-Host 'Several local enrollment identities were found. Choose the installation to use:'
    for ($index = 0; $index -lt $identities.Count; $index++) {
      $label = if ($identities[$index].Invalid) { 'unreadable' } else { $identities[$index].ApiUrl }
      Write-Host ("{0}. {1} ({2})" -f ($index + 1), $identities[$index].Directory, $label)
    }
    $answer = Read-Host 'Identity number (blank to cancel)'
    $selection = 0
    if (-not [int]::TryParse($answer, [ref]$selection) -or $selection -lt 1 -or $selection -gt $identities.Count) {
      throw 'Setup cancelled; no identity was selected.'
    }
    $identity = $identities[$selection - 1]
  }

  if (-not $manual -and -not $identity) {
    Write-Host 'No local agent identity was found. A Device created manually in the web inventory has no local enrollment.json.'
    $answer = Read-Host 'Press Enter for new enrollment, or B to select a previous agent .env file'
    if ($answer -in @('b', 'B')) {
      $oldEnvPath = Select-AgentEnvFile -Title 'Select the previous agent .env file'
      if (-not $oldEnvPath) { throw 'Setup cancelled; no previous configuration was selected.' }
      $manual = Get-ManualConnection -Values (Read-AgentEnv -Path $oldEnvPath) -Path $oldEnvPath
      if (-not $manual) { throw 'The selected file has no usable manual credentials. Existing files were preserved.' }
    } elseif ($answer) { throw 'Setup cancelled.' }
  }

  $choice = 'N'
  if ($manual -and $identity -and -not $identity.Invalid) {
    Write-Host "Manual API: $($manual.ApiUrl); enrolled API: $($identity.ApiUrl)."
    $answer = Read-Host 'Found manual credentials and an enrollment identity. [M]anual (default), [R]euse enrollment, [N]ew enrollment, [C]ancel'
    if (-not $answer) { $answer = 'M' }
    $choice = $answer.ToUpperInvariant()
  } elseif ($manual) {
    $answer = Read-Host "Found a manually registered device for $($manual.ApiUrl). [M]anual reuse (default), [N]ew enrollment, [C]ancel"
    if (-not $answer) { $answer = 'M' }
    $choice = $answer.ToUpperInvariant()
  } elseif ($identity -and -not $identity.Invalid) {
    $answer = Read-Host "Found an enrollment identity for $($identity.ApiUrl). [R]euse (default), [N]ew enrollment, [C]ancel"
    if (-not $answer) { $answer = 'R' }
    $choice = $answer.ToUpperInvariant()
  } elseif ($identity) {
    $answer = Read-Host 'The saved identity cannot be reused. [N]ew enrollment, [C]ancel (default)'
    if (-not $answer) { $answer = 'C' }
    $choice = $answer.ToUpperInvariant()
  }
  if ($choice -notin @('M', 'R', 'N') -or ($choice -eq 'M' -and -not $manual) -or
      ($choice -eq 'R' -and (-not $identity -or $identity.Invalid))) {
    throw 'Setup cancelled; existing files were preserved.'
  }

  if ($choice -eq 'M') {
    $config = @{ ApiUrl = $manual.ApiUrl; DeviceId = $manual.DeviceId; Token = $manual.Token; AllowLanHttp = $manual.AllowLanHttp }
    Write-Host "Reusing the manual Device registration from $($manual.Path)."
  } elseif ($choice -eq 'R') {
    $config = @{ ApiUrl = $identity.ApiUrl; AllowLanHttp = $identity.AllowLanHttp }
    Write-Host "Reusing the enrollment identity in $($identity.Directory)."
  } else {
    $selectedConfig = Find-AgentConfig -RequestedPath $ConfigPath
    $config = Get-ValidatedConfig -Values (Read-AgentEnv -Path $selectedConfig)
    if ($manual) { Write-Host 'A new enrollment must be linked to the existing Device by the Admin to replace its old credential.' }
  }

  Write-Host 'Real Windows Update installation is disabled unless explicitly enabled here.'
  Write-Host 'Only Manager-approved plans can request an install, and this computer will ask for consent again before each download.'
  $installAnswer = Read-Host 'Enable real installation for this agent? [Y]es, [N]o (default)'
  if ($installAnswer -and $installAnswer -notin @('Y', 'y', 'N', 'n')) { throw 'Setup cancelled; choose Y or N for installation mode.' }
  $enableRealInstall = $installAnswer -in @('Y', 'y')
  if ($enableRealInstall) {
    $principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
      throw 'Real installation requires an interactive Administrator session. Right-click setup-agent.cmd and choose Run as administrator.'
    }
  }

  $resolvedStateDirectory = $stateDirectories[0]
  if ($identity -and $choice -ne 'M') { $resolvedStateDirectory = $identity.Directory }
  if (-not $resolvedStateDirectory) { throw 'No writable local state directory was found.' }

  if ($source -and -not $portable) {
    if (-not (Get-Command 'npm.cmd' -ErrorAction SilentlyContinue)) {
      throw 'npm is unavailable. Use a portable agent bundle or install Node.js before running from source.'
    }
    $rootTsx = Join-Path $repositoryDirectory 'node_modules/.bin/tsx.cmd'
    $agentTsx = Join-Path $sourceAgentDirectory 'node_modules/.bin/tsx.cmd'
    if (-not (Test-Path -LiteralPath $rootTsx -PathType Leaf) -and
        -not (Test-Path -LiteralPath $agentTsx -PathType Leaf)) {
      Write-Host 'Installing source dependencies. This may take a few minutes.'
      Push-Location $repositoryDirectory
      try {
        & npm.cmd ci
        if ($LASTEXITCODE -ne 0) { throw 'npm ci failed. Review the output above.' }
      } finally { Pop-Location }
    }
  }

  $newIdentity = $null
  if ($choice -eq 'N') {
    Write-Host 'Checking the enrollment batch with the API before changing local agent files...'
    $newIdentity = Request-NewEnrollment -Config $config
  }

  $contents = "AGENT_API_URL=`"$($config.ApiUrl)`"`r`n"
  if ($choice -eq 'M') {
    $contents += "AGENT_DEVICE_ID=$($config.DeviceId)`r`nAGENT_API_TOKEN=$($config.Token)`r`n"
  } else {
    $contents += "AGENT_REQUIRE_EXISTING_IDENTITY=1`r`n"
  }
  if ($config.AllowLanHttp) { $contents += "AGENT_ALLOW_LAN_HTTP=1`r`n" }
  if ($enableRealInstall) { $contents += "AGENT_ENABLE_REAL_INSTALL=1`r`n" }
  # Node's env-file parser turns \n inside double quotes into a newline.
  $envStateDirectory = $resolvedStateDirectory.Replace('\', '/')
  $contents += "AGENT_STATE_DIR=`"$envStateDirectory`"`r`n"
  $temporaryEnv = Join-Path $targetDirectory ('.env-' + [System.Guid]::NewGuid().ToString('N') + '.tmp')
  $encoding = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($temporaryEnv, $contents, $encoding)

  $identityBackup = $null
  $newIdentityFile = $null
  $temporaryIdentity = $null
  $newIdentityPublished = $false
  $previousEnvBackup = $null
  $manualEnvBackup = $null
  try {
    $currentEnv = $knownEnvs | Where-Object { $_.Path -eq $agentEnvPath } | Select-Object -First 1
    if ($choice -ne 'M' -and $currentEnv -and
        ($currentEnv.Values['AGENT_DEVICE_ID'] -or $currentEnv.Values['AGENT_API_TOKEN'])) {
      $manualEnvBackup = Join-Path $targetDirectory ('.env.manual-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [System.Guid]::NewGuid().ToString('N') + '.txt')
      [System.IO.File]::Copy($agentEnvPath, $manualEnvBackup, $false)
    }
    if ($choice -eq 'N' -and $identity) {
      $identityBackup = Join-Path $identity.Directory ('enrollment.backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [System.Guid]::NewGuid().ToString('N') + '.json')
      [System.IO.File]::Move($identity.File, $identityBackup)
    }
    if ($newIdentity) {
      [System.IO.Directory]::CreateDirectory($resolvedStateDirectory) | Out-Null
      $newIdentityFile = Join-Path $resolvedStateDirectory 'enrollment.json'
      $temporaryIdentity = Join-Path $resolvedStateDirectory ('enrollment-' + [System.Guid]::NewGuid().ToString('N') + '.tmp')
      [System.IO.File]::WriteAllText($temporaryIdentity, ($newIdentity | ConvertTo-Json -Compress), $encoding)
      [System.IO.File]::Move($temporaryIdentity, $newIdentityFile)
      $newIdentityPublished = $true
    }
    if (Test-Path -LiteralPath $agentEnvPath -PathType Leaf) {
      $previousEnvBackup = Join-Path $targetDirectory ('.env-backup-' + [System.Guid]::NewGuid().ToString('N') + '.tmp')
      [System.IO.File]::Replace($temporaryEnv, $agentEnvPath, $previousEnvBackup)
    } else {
      [System.IO.File]::Move($temporaryEnv, $agentEnvPath)
    }
  } catch {
    if ($newIdentityPublished -and (Test-Path -LiteralPath $newIdentityFile)) {
      [System.IO.File]::Delete($newIdentityFile)
    }
    if ($temporaryIdentity) { Remove-Item -LiteralPath $temporaryIdentity -ErrorAction SilentlyContinue }
    if ($previousEnvBackup -and (Test-Path -LiteralPath $previousEnvBackup -PathType Leaf) -and
        -not (Test-Path -LiteralPath $agentEnvPath)) {
      [System.IO.File]::Move($previousEnvBackup, $agentEnvPath)
    }
    if ($identityBackup -and -not (Test-Path -LiteralPath $identity.File)) {
      [System.IO.File]::Move($identityBackup, $identity.File)
    }
    if ($manualEnvBackup) { [System.IO.File]::Delete($manualEnvBackup) }
    Remove-Item -LiteralPath $temporaryEnv -ErrorAction SilentlyContinue
    throw
  }
  if ($previousEnvBackup) { [System.IO.File]::Delete($previousEnvBackup) }

  if ($manualEnvBackup) { Write-Host "Previous manual configuration backed up to $manualEnvBackup." }
  if ($identityBackup) { Write-Host "Previous enrollment identity backed up to $identityBackup. Admin approval is required again." }
  Write-Host "Agent configured for $($config.ApiUrl). Starting it now."
  if ($portable) {
    Start-Process -FilePath $launcherPath -WorkingDirectory $targetDirectory
  } else {
    Start-Process -FilePath 'cmd.exe' -ArgumentList '/k', 'npm.cmd run start' -WorkingDirectory $targetDirectory
  }
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
