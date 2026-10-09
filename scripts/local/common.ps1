# Shared by scripts/local/ci.ps1 and scripts/local/deploy.ps1: running a step
# the way a CI job does (stop at the first failure, say how long it took),
# and building the Qirvox module for the Linux server from Windows.
#
# Windows PowerShell 5.1 compatible. Messages are ASCII on purpose: 5.1 reads
# a script without a byte order mark in the system code page.

$ErrorActionPreference = "Stop"
$script:Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$script:Results = New-Object System.Collections.Generic.List[object]

function Invoke-Step {
  param([string]$Name, [scriptblock]$Run)
  Write-Host ""
  Write-Host "==> $Name" -ForegroundColor Cyan
  $started = Get-Date
  $global:LASTEXITCODE = 0
  $failed = $false
  try {
    & $Run
    if ($LASTEXITCODE -ne 0) { $failed = $true }
  } catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    $failed = $true
  }
  $seconds = [math]::Round(((Get-Date) - $started).TotalSeconds, 1)
  $script:Results.Add([pscustomobject]@{
      Step = $Name
      Result = $(if ($failed) { "FAILED" } else { "ok" })
      Seconds = $seconds
    })
  if ($failed) {
    Write-Host "FAILED: $Name (${seconds}s)" -ForegroundColor Red
    Show-Summary
    exit 1
  }
  Write-Host "ok: $Name (${seconds}s)" -ForegroundColor Green
}

function Show-Summary {
  Write-Host ""
  $script:Results | Format-Table -AutoSize | Out-String | Write-Host
}

# Git for Windows' bash: the `bash` on PATH may be WSL's, which has no
# distribution installed here and is not what the scripts were written for.
function Get-GitBash {
  $gitCore = (& git --exec-path).Trim()
  $bash = Join-Path $gitCore "..\..\..\bin\bash.exe"
  if (-not (Test-Path $bash)) { throw "Git Bash not found (expected next to git: $bash)" }
  return (Resolve-Path $bash).Path
}

# The Node-API module for the Square Cloud server (Linux x64, glibc), cross
# compiled from Windows with zig (napi build --cross-compile, which runs
# cargo-zigbuild). zig and cargo-zigbuild live in a private virtualenv under
# .migration-artifacts (ignored by git), created on first use. This replaces
# the deploy workflow's native Linux build; what it cannot replace is loading
# the module on Linux, which deploy.ps1 checks on the first replica instead.
function Build-LinuxQirvox {
  $venv = Join-Path $script:Root ".migration-artifacts\tools\cross-venv"
  $scripts = Join-Path $venv "Scripts"
  if (-not (Test-Path (Join-Path $scripts "cargo-zigbuild.exe"))) {
    Write-Host "creating the cross-compilation toolchain (zig, cargo-zigbuild) in $venv"
    & py -m venv $venv
    if ($LASTEXITCODE -ne 0) { throw "could not create the virtualenv (is Python installed?)" }
    & (Join-Path $scripts "python.exe") -m pip install --quiet ziglang cargo-zigbuild
    if ($LASTEXITCODE -ne 0) { throw "could not install ziglang and cargo-zigbuild" }
  }
  $zig = Join-Path $scripts "zig.cmd"
  if (-not (Test-Path $zig)) {
    Set-Content -Path $zig -Encoding Ascii -Value '@"%~dp0python.exe" -m ziglang %*'
  }
  & rustup target add x86_64-unknown-linux-gnu | Out-Null
  $previous = $env:PATH
  $env:PATH = "$scripts;$env:PATH"
  Push-Location (Join-Path $script:Root "qirvox\node")
  try {
    & npx napi build --platform --release --target x86_64-unknown-linux-gnu --cross-compile --no-js
    if ($LASTEXITCODE -ne 0) { throw "napi cross build failed" }
  } finally {
    # Without the JS loader napi also rewrites index.d.ts, dropping the
    # loader's types; the checked-in files come from the normal build.
    & git checkout -q -- index.js index.d.ts
    Pop-Location
    $env:PATH = $previous
  }
  Test-LinuxQirvox
}

# What can be known about the Linux module without Linux: an x86-64 ELF
# shared object exporting the Node-API entry point, and the newest glibc it
# needs (the server must have at least that).
function Test-LinuxQirvox {
  $file = Join-Path $script:Root "qirvox\node\qirvox.linux-x64-gnu.node"
  if (-not (Test-Path $file)) { throw "qirvox.linux-x64-gnu.node was not produced" }
  $bytes = [System.IO.File]::ReadAllBytes($file)
  if (-not ($bytes[0] -eq 0x7f -and $bytes[1] -eq 0x45 -and $bytes[2] -eq 0x4c -and $bytes[3] -eq 0x46)) {
    throw "qirvox.linux-x64-gnu.node is not an ELF object"
  }
  if ($bytes[4] -ne 2 -or [BitConverter]::ToUInt16($bytes, 18) -ne 0x3e) {
    throw "qirvox.linux-x64-gnu.node is not x86-64"
  }
  $text = [System.Text.Encoding]::GetEncoding(28591).GetString($bytes)
  if (-not $text.Contains("napi_register_module_v1")) {
    throw "qirvox.linux-x64-gnu.node does not export napi_register_module_v1"
  }
  $glibc = [regex]::Matches($text, "GLIBC_([0-9]+(\.[0-9]+)+)") |
    ForEach-Object { [version]$_.Groups[1].Value } | Sort-Object -Unique
  $newest = ($glibc | Select-Object -Last 1)
  Write-Host "qirvox.linux-x64-gnu.node: ELF x86-64, Node-API entry present, needs glibc $newest"
}
