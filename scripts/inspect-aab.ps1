param(
  [Parameter(Mandatory=$true)][string]$Path
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.IO.Compression.FileSystem

if (-not (Test-Path -LiteralPath $Path)) {
  Write-Output "MISSING"
  exit 1
}

$zip = [System.IO.Compression.ZipFile]::OpenRead($Path)
try {
  $meta = $zip.Entries | Where-Object { $_.FullName -like 'META-INF/*' } | Select-Object -ExpandProperty FullName
  if (-not $meta -or $meta.Count -eq 0) {
    Write-Output "NO_META_INF"
    exit 2
  }
  Write-Output "META_INF_ENTRIES:"
  $meta | Sort-Object | ForEach-Object { Write-Output ("  " + $_) }
} finally {
  $zip.Dispose()
}

