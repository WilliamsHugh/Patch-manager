[CmdletBinding()]
param(
  [string]$ConfigPath,
  [string]$StateDirectory
)

$ErrorActionPreference = 'Stop'
$bundleDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
$agentEnvPath = Join-Path $bundleDirectory '.env'
$launcherPath = Join-Path $bundleDirectory 'start-agent.cmd'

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
  foreach ($directory in @($bundleDirectory, $downloadsDirectory)) {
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
  if (Test-Path -LiteralPath $agentEnvPath -PathType Leaf) { return $agentEnvPath }
  throw 'No agent-enrollment.env found. Download it from Devices > Pending requests or pass -ConfigPath.'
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
  $address = $Values['AGENT_API_URL']
  try { $uri = [System.Uri]::new($address, [System.UriKind]::Absolute) }
  catch { throw 'The agent API URL is invalid. Download a new configuration.' }

  $path = $uri.AbsolutePath.TrimEnd('/')
  $loopback = @('localhost', '127.0.0.1', '::1') -contains $uri.Host
  $privateIpv4 = $uri.Host -match '^(?:10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+)$'
  $allowedHttp = $uri.Scheme -eq 'http' -and ($loopback -or ($allowLanHttp -and $privateIpv4))
  if (($uri.Scheme -ne 'https' -and -not $allowedHttp) -or $uri.UserInfo -or $uri.Query -or
      $uri.Fragment -or -not $path.EndsWith('/api', [System.StringComparison]::Ordinal)) {
    throw 'Use an HTTPS API URL ending in /api, or enable LAN HTTP for a private IPv4 address.'
  }
  return @{ ApiUrl = $uri.GetLeftPart([System.UriPartial]::Authority) + $path; Code = $code; AllowLanHttp = $allowLanHttp }
}

try {
  if (-not (Test-Path -LiteralPath $launcherPath -PathType Leaf)) {
    throw 'start-agent.cmd is missing. Extract the complete Windows agent bundle before setup.'
  }
  if (-not (Test-Path -LiteralPath (Join-Path $bundleDirectory 'node.exe') -PathType Leaf)) {
    throw 'node.exe is missing. Extract the complete Windows agent bundle before setup.'
  }

  $selectedConfig = Find-AgentConfig -RequestedPath $ConfigPath
  $config = Get-ValidatedConfig -Values (Read-AgentEnv -Path $selectedConfig)
  $previous = @{}
  if (Test-Path -LiteralPath $agentEnvPath -PathType Leaf) { $previous = Read-AgentEnv -Path $agentEnvPath }

  if ($previous['AGENT_DEVICE_ID'] -or $previous['AGENT_API_TOKEN']) {
    $answer = Read-Host 'Manual credentials are configured. Switch to batch enrollment? [y/N]'
    if ($answer -notin @('y', 'Y')) { throw 'Setup cancelled; manual credentials were preserved.' }
  }

  $resolvedStateDirectory = $StateDirectory
  if (-not $resolvedStateDirectory) { $resolvedStateDirectory = $previous['AGENT_STATE_DIR'] }
  if (-not $resolvedStateDirectory) { $resolvedStateDirectory = Join-Path $env:LOCALAPPDATA 'PatchManagementAgent' }
  $resolvedStateDirectory = [Environment]::ExpandEnvironmentVariables($resolvedStateDirectory)
  if (-not [System.IO.Path]::IsPathRooted($resolvedStateDirectory)) {
    $resolvedStateDirectory = Join-Path $bundleDirectory $resolvedStateDirectory
  }
  $resolvedStateDirectory = [System.IO.Path]::GetFullPath($resolvedStateDirectory)
  $identityPath = Join-Path $resolvedStateDirectory 'enrollment.json'
  $resetIdentity = $false

  if (Test-Path -LiteralPath $identityPath) {
    if (-not (Test-Path -LiteralPath $identityPath -PathType Leaf)) {
      throw 'The enrollment identity path is not a file. Contact the administrator.'
    }
    $savedApiUrl = $null
    try {
      $identity = Get-Content -LiteralPath $identityPath -Raw | ConvertFrom-Json
      if ($identity.apiUrl -is [string] -and $identity.installationId -match '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' -and
          $identity.token -cmatch '^pma_[A-Za-z0-9_-]{43}$') {
        $savedApiUrl = $identity.apiUrl
      }
    } catch { Write-Host 'The saved identity cannot be read safely.' }

    if ($savedApiUrl -ceq $config.ApiUrl) {
      $answer = Read-Host 'Existing identity found. [R]euse (default), [N]ew enrollment, [C]ancel'
      if (-not $answer -or $answer -in @('r', 'R')) {
        Write-Host 'Reusing this workstation identity.'
      } elseif ($answer -in @('n', 'N')) {
        $resetIdentity = $true
      } else { throw 'Setup cancelled; the existing identity was preserved.' }
    } else {
      Write-Host 'The saved identity is invalid or belongs to another API and cannot be reused.'
      $answer = Read-Host '[N]ew enrollment (back up the old identity), [C]ancel (default)'
      if ($answer -in @('n', 'N')) { $resetIdentity = $true }
      else { throw 'Setup cancelled; the existing identity was preserved.' }
    }
  }

  $contents = "AGENT_API_URL=`"$($config.ApiUrl)`"`r`nAGENT_ENROLLMENT_CODE=$($config.Code)`r`n"
  if ($config.AllowLanHttp) { $contents += "AGENT_ALLOW_LAN_HTTP=1`r`n" }
  # Node's env-file parser turns \n inside double quotes into a newline.
  # Forward slashes are accepted by Windows and keep the directory intact.
  $envStateDirectory = $resolvedStateDirectory.Replace('\', '/')
  $contents += "AGENT_STATE_DIR=`"$envStateDirectory`"`r`n"
  $temporaryEnv = Join-Path $bundleDirectory ('.env-' + [System.Guid]::NewGuid().ToString('N') + '.tmp')
  $encoding = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($temporaryEnv, $contents, $encoding)

  $backupPath = $null
  $previousEnvBackup = $null
  try {
    if ($resetIdentity) {
      $backupPath = Join-Path $resolvedStateDirectory ('enrollment.backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [System.Guid]::NewGuid().ToString('N') + '.json')
      [System.IO.File]::Move($identityPath, $backupPath)
    }
    if (Test-Path -LiteralPath $agentEnvPath -PathType Leaf) {
      $previousEnvBackup = Join-Path $bundleDirectory ('.env-backup-' + [System.Guid]::NewGuid().ToString('N') + '.tmp')
      [System.IO.File]::Replace($temporaryEnv, $agentEnvPath, $previousEnvBackup)
    } else {
      [System.IO.File]::Move($temporaryEnv, $agentEnvPath)
    }
  } catch {
    if ($previousEnvBackup -and (Test-Path -LiteralPath $previousEnvBackup -PathType Leaf) -and
        -not (Test-Path -LiteralPath $agentEnvPath)) {
      [System.IO.File]::Move($previousEnvBackup, $agentEnvPath)
    }
    if ($backupPath -and -not (Test-Path -LiteralPath $identityPath)) {
      [System.IO.File]::Move($backupPath, $identityPath)
    }
    Remove-Item -LiteralPath $temporaryEnv -ErrorAction SilentlyContinue
    throw
  }
  if ($previousEnvBackup) { [System.IO.File]::Delete($previousEnvBackup) }

  if ($backupPath) { Write-Host "Previous identity backed up to $backupPath. Admin approval is required again." }
  Write-Host "Agent configured for $($config.ApiUrl). Starting it now."
  Start-Process -FilePath $launcherPath -WorkingDirectory $bundleDirectory
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
