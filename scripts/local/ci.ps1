<#
.SYNOPSIS
  The CI checks, run locally on Windows: what .github/workflows/checks.yml,
  .github/workflows/qirvox.yml and .github/workflows/media-native.yml run,
  stopping at the first failure.

.DESCRIPTION
  checks.yml (Ubuntu, Node 22):
    npm ci, next typegen, tsc --noEmit, lint, check:architecture,
    check:independence, format:check, test:unit, arcade-sdk:examples
    (Python only), build
  qirvox.yml (Linux x64 and Windows x64):
    cargo fmt --check, clippy -D warnings, cargo test,
    the Node-API module built (napi), loaded from Node, and npm test
  media-native.yml (Linux x64 and Windows x64):
    cargo fmt --check, clippy -D warnings, cargo test, the uloggd-media
    module built, its self-test, and its node test. Run first here, so the
    unit suite runs against this commit's module, as deploy.yml does.

  Here the Qirvox and uloggd-media jobs run as their Windows x64 legs. Their
  Linux legs are cross compiled with -Linux (zig): built and inspected, but
  not loaded, since that needs Linux. See
  docs/operations/local-ci-and-deploy.md for what differs from GitHub
  Actions.

.PARAMETER Install
  Run `npm ci` first (and in qirvox/node), as CI does on a clean checkout.
  Off by default: it reinstalls node_modules.

.PARAMETER Skip
  Steps to leave out: app, build, qirvox, media, examples. deploy.ps1 uses this to
  run the checks its own workflow runs and build once, in the packager.
  examples is the Arcade verifier examples' conformance run, Python only as
  in CI: required when ARCADE_EXAMPLES_PYTHON names an interpreter, else
  skipped by itself when no Python here has cryptography.

.PARAMETER Linux
  Also cross compile the Linux Qirvox and uloggd-media modules and inspect
  them.

.EXAMPLE
  npm run ci:local
  powershell -File scripts/local/ci.ps1 -Install -Linux
#>
param(
  [switch]$Install,
  [ValidateSet("app", "build", "qirvox", "media", "examples")][string[]]$Skip = @(),
  [switch]$Linux
)

. (Join-Path $PSScriptRoot "common.ps1")
Set-Location $script:Root

$major = [int]((& node --version).TrimStart("v").Split(".")[0])
if ($major -ne 22) {
  Write-Host "note: Node $major here; the workflows use Node 22" -ForegroundColor Yellow
}

if ($Skip -notcontains "media") {
  Push-Location (Join-Path $script:Root "media-native")
  try {
    Invoke-Step "media-native: cargo fmt --check" { cargo fmt --all --check }
    Invoke-Step "media-native: cargo clippy -D warnings" { cargo clippy --release --workspace --all-targets -- -D warnings }
    Invoke-Step "media-native: cargo test" { cargo test --release --workspace }
  } finally { Pop-Location }
  Invoke-Step "media-native: module build (win32-x64)" { npm run media:native:build }
  Push-Location (Join-Path $script:Root "media-native\node")
  try {
    Invoke-Step "media-native: module loads and decodes" {
      # Single quotes inside: Windows PowerShell 5.1 strips double quotes
      # from arguments passed to native programs.
      node -e "console.log('self test', require('./index.js').selfTest())"
    }
    Invoke-Step "media-native/node npm test" { npm test }
  } finally { Pop-Location }
  if ($Linux) { Invoke-Step "media-native: cross build (linux-x64-gnu)" { Build-LinuxMediaNative } }
}

if ($Skip -notcontains "app") {
  # checks.yml sets only this for its build; a local .env.local is still read
  # by Next, which CI does not have (docs/operations/local-ci-and-deploy.md).
  if (-not $env:NEXT_PUBLIC_SITE_URL) { $env:NEXT_PUBLIC_SITE_URL = "https://uloggd.example" }

  if ($Install) { Invoke-Step "npm ci" { npm ci } }
  Invoke-Step "next typegen" { npx next typegen }
  Invoke-Step "tsc --noEmit" { npx tsc --noEmit }
  Invoke-Step "lint" { npm run lint }
  Invoke-Step "check:architecture" { npm run check:architecture }
  Invoke-Step "check:independence" { npm run check:independence }
  # format:check is `prettier --check .`. With core.autocrlf, git checks files
  # out here with CRLF while .prettierrc asks for LF, so every such file would
  # fail on line endings alone; the repository holds LF (git normalises it),
  # which is what CI checks. Formatting is checked the same; line endings not.
  Invoke-Step "format:check (line endings as checked out)" { npx prettier --check . --end-of-line auto }
  Invoke-Step "test:unit" { npm run test:unit }
  if ($Skip -notcontains "examples") {
    # The Python example against the Node verifier's scenarios, as
    # checks.yml runs it; Go and C# stay out until they are proven here.
    # With ARCADE_EXAMPLES_PYTHON naming an interpreter that has
    # cryptography (the owner's venv), Python is required, as in CI; without
    # it a Python lacking cryptography is skipped and named. An example that
    # does not build, or answers differently, fails the step either way.
    if ($env:ARCADE_EXAMPLES_PYTHON) {
      Invoke-Step "arcade verifier examples (Python, required)" { npm run arcade-sdk:examples -- --only=python --require=python }
    } else {
      Invoke-Step "arcade verifier examples (Python if it can run)" { npm run arcade-sdk:examples -- --only=python }
    }
  }
  if ($Skip -notcontains "build") { Invoke-Step "build" { npm run build } }
  if ($Skip -notcontains "build") { Invoke-Step "editor first load (no route loads the editors)" { node scripts/maintenance/check-editor-first-load.mjs } }
}

if ($Skip -notcontains "qirvox") {
  Push-Location (Join-Path $script:Root "qirvox")
  try {
    Invoke-Step "cargo fmt --check" { cargo fmt --all --check }
    Invoke-Step "cargo clippy -D warnings" { cargo clippy --release --workspace --all-targets -- -D warnings }
    Invoke-Step "cargo test" { cargo test --release --workspace }
  } finally { Pop-Location }

  Push-Location (Join-Path $script:Root "qirvox\node")
  try {
    if ($Install) { Invoke-Step "qirvox/node npm ci" { npm ci } }
    # napi rewrites index.js with this machine's line endings; the content is
    # the same, so the checked-in file is put back afterwards.
    Invoke-Step "napi build (win32-x64)" { npm run build }
    & git checkout -q -- index.js
    Invoke-Step "module loads from Node" {
      if (-not (Test-Path "qirvox.win32-x64-msvc.node")) { throw "qirvox.win32-x64-msvc.node missing" }
      # Single quotes inside: Windows PowerShell 5.1 strips double quotes
      # from arguments passed to native programs.
      node -e "const q = require('./index.js'); console.log('loaded', Object.keys(q).join(', '))"
    }
    Invoke-Step "qirvox/node npm test" { npm test }
  } finally { Pop-Location }

  if ($Linux) { Invoke-Step "napi cross build (linux-x64-gnu)" { Build-LinuxQirvox } }
}

Show-Summary
Write-Host "local CI passed" -ForegroundColor Green
