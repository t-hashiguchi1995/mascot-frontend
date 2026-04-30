param(
  [string[]]$ExtraRoots = @()
)

$ErrorActionPreference = "SilentlyContinue"

function Test-JavaHome([string]$home) {
  if ([string]::IsNullOrWhiteSpace($home)) { return $false }
  $java = Join-Path $home "bin\java.exe"
  return (Test-Path -LiteralPath $java)
}

function Emit([string]$label, [string]$value) {
  if (-not [string]::IsNullOrWhiteSpace($value)) {
    Write-Output ("{0}: {1}" -f $label, $value)
  }
}

$roots = @()
$roots += $ExtraRoots
$roots += @(
  "$env:ProgramFiles\Android\Android Studio",
  "$env:LOCALAPPDATA\Programs\Android\Android Studio",
  "$env:ProgramFiles\Android Studio",
  "$env:LOCALAPPDATA\Android\Android Studio",
  "$env:LOCALAPPDATA\JetBrains\Toolbox\apps\AndroidStudio",
  "$env:ProgramFiles\JetBrains\Toolbox\apps\AndroidStudio"
)

$roots = $roots | Where-Object { -not [string]::IsNullOrWhiteSpace($_) } | Select-Object -Unique

$hits = New-Object System.Collections.Generic.List[string]

foreach ($r in $roots) {
  if (-not (Test-Path -LiteralPath $r)) { continue }

  # Direct installs: <root>\jbr
  $direct = Join-Path $r "jbr"
  if (Test-JavaHome $direct) { $hits.Add($direct) }

  # Toolbox installs: <root>\<channel>\<version>\*
  Get-ChildItem -LiteralPath $r -Directory | ForEach-Object {
    Get-ChildItem -LiteralPath $_.FullName -Directory | ForEach-Object {
      Get-ChildItem -LiteralPath $_.FullName -Directory | ForEach-Object {
        $jbr = Join-Path $_.FullName "jbr"
        if (Test-JavaHome $jbr) { $hits.Add($jbr) }
      }
    }
  }
}

if ($env:JAVA_HOME -and (Test-JavaHome $env:JAVA_HOME)) {
  $hits.Add($env:JAVA_HOME)
}

$hits = $hits | Select-Object -Unique

if ($hits.Count -eq 0) {
  Write-Output "NOT_FOUND"
  exit 1
}

Emit "JAVA_HOME" $hits[0]
foreach ($h in $hits) { Emit "CANDIDATE" $h }

