param(
  [int]$MaxDepth = 5,
  [string[]]$Roots = @()
)

$ErrorActionPreference = "SilentlyContinue"

function Is-SdkRoot([string]$dir) {
  if ([string]::IsNullOrWhiteSpace($dir)) { return $false }
  $adb = Join-Path $dir "platform-tools\\adb.exe"
  return (Test-Path -LiteralPath $adb)
}

function Enqueue-Children([System.Collections.Generic.Queue[object]]$q, [string]$dir, [int]$depth) {
  if ($depth -ge $MaxDepth) { return }
  Get-ChildItem -LiteralPath $dir -Directory -ErrorAction SilentlyContinue | ForEach-Object {
    $q.Enqueue(@($_.FullName, $depth + 1))
  }
}

$defaultRoots = @(
  (Join-Path $env:USERPROFILE ".android"),
  (Join-Path $env:LOCALAPPDATA "Android"),
  (Join-Path $env:LOCALAPPDATA "Sdk"),
  (Join-Path $env:LOCALAPPDATA "Android\\Sdk"),
  (Join-Path $env:LOCALAPPDATA "Android\\android-sdk"),
  (Join-Path $env:LOCALAPPDATA "Programs"),
  "C:\\Android\\Sdk",
  "C:\\AndroidSDK",
  "C:\\Sdk\\Android",
  "C:\\Sdk"
)

if ($Roots.Count -gt 0) {
  $searchRoots = $Roots
} else {
  $searchRoots = $defaultRoots
}

$seen = New-Object 'System.Collections.Generic.HashSet[string]'
$q = New-Object 'System.Collections.Generic.Queue[object]'

foreach ($r in ($searchRoots | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique)) {
  $q.Enqueue(@($r, 0))
}

while ($q.Count -gt 0) {
  $item = $q.Dequeue()
  $dir = $item[0]
  $depth = [int]$item[1]
  if (-not $seen.Add($dir)) { continue }

  if (Is-SdkRoot $dir) {
    Write-Output ("ANDROID_SDK_ROOT: {0}" -f $dir)
    exit 0
  }

  # Prune obviously huge roots early.
  if ($dir -match 'Windows\\\\?$') { continue }
  if ($dir -match 'Program Files\\\\?$' -and $depth -ge 2) { continue }

  Enqueue-Children $q $dir $depth
}

Write-Output "NOT_FOUND"
exit 1

