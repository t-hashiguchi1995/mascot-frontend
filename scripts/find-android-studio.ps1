param(
  [string[]]$Roots = @()
)

$ErrorActionPreference = "SilentlyContinue"

function Add-Root([string]$p) {
  if ([string]::IsNullOrWhiteSpace($p)) { return }
  if (-not (Test-Path -LiteralPath $p)) { return }
  $script:allRoots.Add($p) | Out-Null
}

$allRoots = New-Object System.Collections.Generic.List[string]

if ($Roots.Count -gt 0) {
  foreach ($r in $Roots) { Add-Root $r }
} else {
  Add-Root (Join-Path $env:LOCALAPPDATA "Programs")
  Add-Root $env:ProgramFiles
  if ($env:ProgramFiles -and (Test-Path -LiteralPath ($env:ProgramFiles + " (x86)"))) {
    Add-Root ($env:ProgramFiles + " (x86)")
  }
}

foreach ($r in ($allRoots | Select-Object -Unique)) {
  Write-Output ("SEARCH_ROOT: {0}" -f $r)
  $hits = Get-ChildItem -LiteralPath $r -Recurse -Filter studio64.exe -File -ErrorAction SilentlyContinue |
    Select-Object -First 10
  foreach ($h in $hits) {
    Write-Output ("FOUND_STUDIO: {0}" -f $h.FullName)
    $binDir = Split-Path -Parent $h.FullName
    $installDir = Split-Path -Parent $binDir
    Write-Output ("INSTALL_DIR: {0}" -f $installDir)

    $javaCandidates = @(
      (Join-Path $installDir "jbr\\bin\\java.exe"),
      (Join-Path $installDir "jre\\bin\\java.exe"),
      (Join-Path $installDir "jbr\\bin\\javaw.exe"),
      (Join-Path $installDir "jre\\bin\\javaw.exe")
    )
    foreach ($j in $javaCandidates) {
      if (Test-Path -LiteralPath $j) {
        Write-Output ("FOUND_JAVA: {0}" -f $j)
      }
    }

    Write-Output "INSTALL_DIR_ENTRIES:"
    Get-ChildItem -LiteralPath $installDir -Directory -ErrorAction SilentlyContinue |
      Select-Object -First 40 |
      ForEach-Object { Write-Output ("  DIR: {0}" -f $_.Name) }
  }
}

