param(
  [Parameter(Mandatory=$true)][string]$JavaHome,
  [Parameter(Mandatory=$true)][string]$KeystorePath,
  [Parameter(Mandatory=$true)][string]$Alias,
  [Parameter(Mandatory=$true)][string]$Password
)

$ErrorActionPreference = "Stop"

$keytool = Join-Path $JavaHome "bin\keytool.exe"
if (-not (Test-Path -LiteralPath $keytool)) {
  throw "keytool.exe not found at: $keytool"
}

$keystoreDir = Split-Path -Parent $KeystorePath
if ($keystoreDir -and -not (Test-Path -LiteralPath $keystoreDir)) {
  New-Item -ItemType Directory -Path $keystoreDir | Out-Null
}

$args = @(
  "-genkeypair",
  "-v",
  "-keystore", $KeystorePath,
  "-storetype", "JKS",
  "-alias", $Alias,
  "-keyalg", "RSA",
  "-keysize", "2048",
  "-validity", "10000",
  "-storepass", $Password,
  "-keypass", $Password,
  # Note: keytool's -dname parsing is sensitive; avoid spaces after commas.
  "-dname", "CN=Mascot,OU=Dev,O=Hassy,L=Tokyo,S=Tokyo,C=JP"
)

Write-Output ("RUN: {0} {1}" -f $keytool, ($args -join " "))

$p = Start-Process -FilePath $keytool -ArgumentList $args -NoNewWindow -Wait -PassThru
if ($p.ExitCode -ne 0) {
  throw "keytool failed with exit code $($p.ExitCode)"
}

Write-Output "OK"

