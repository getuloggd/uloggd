<#
.SYNOPSIS
  Deploys uloggd to Square Cloud from this machine, the way
  .github/workflows/deploy.yml does, with a confirmation before anything is
  uploaded.

.DESCRIPTION
  1. Loads the deploy configuration from .env.deploy.local (ignored by git)
     and checks it as the workflow's first step does.
  2. Refuses a working tree with uncommitted changes: the build reports
     HEAD's commit, so it must be exactly HEAD. Then the migration lock
     (replicas.mjs migrations): a commit whose db/migrations has a version
     the production ledger lacks stops here, before the build.
  3. npm run check:production-env.
  4. The CI checks (scripts/local/ci.ps1, without the app build, which the
     packager does) and the Linux Qirvox module, cross compiled.
  5. scripts/deploy/package-square.sh, then scripts/deploy/verify-deploy-tree.sh.
  6. One zip archive, the same file for every replica.
  7. Read-only: the replicas (plan) and their environments (env-check), and
     the Square Cloud platform status (official CLI, if installed).
  8. Asks for the commit to be typed back. Nothing is uploaded before that.
  9. The rolling deploy of scripts/deploy/replicas.mjs, the workflow's own,
     in two calls: the first replica alone, then, once its search answers
     through Qirvox and its clips are ready (both Linux modules loaded, the
     uloggd-media one having decoded its self test), the others. The modules
     are cross compiled here and cannot be loaded on Windows; this is where
     they are first loaded, on one replica, before the rest are touched.

  -DryRun stops after step 7: everything is built and checked, nothing is
  uploaded and nothing is asked.

.EXAMPLE
  npm run deploy:local -- -DryRun
  npm run deploy:local
  npm run deploy:local -- -ConfirmCommit 1a2b3c4d

.PARAMETER ConfirmCommit
  The confirmation given up front, for a run without a terminal: the
  first eight characters of the commit being deployed. Anything else stops
  the deploy before it uploads, as a wrong answer to the prompt does.
#>
param(
  [switch]$DryRun,
  [switch]$SkipSearchCheck,
  [string]$ConfirmCommit = ""
)

. (Join-Path $PSScriptRoot "common.ps1")
Set-Location $script:Root
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# 1. Configuration ---------------------------------------------------------
$configFile = Join-Path $script:Root ".env.deploy.local"
if (Test-Path $configFile) {
  foreach ($line in Get-Content -Path $configFile -Encoding UTF8) {
    $match = [regex]::Match($line, '^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$')
    if (-not $match.Success) { continue }
    $value = $match.Groups[2].Value
    # As dotenv (and replicas.mjs) read it: inside double quotes \n is a line
    # break, so SQUARE_APPLICATION_IDS="id1\nid2" is two ids; single quotes
    # keep the text as written.
    if ($value -match '^"(.*)"$') {
      $value = $Matches[1].Replace('\n', "`n").Replace('\"', '"')
    } elseif ($value -match "^'(.*)'$") {
      $value = $Matches[1]
    }
    # The shell's own environment wins, as it would over a secret.
    if (-not [Environment]::GetEnvironmentVariable($match.Groups[1].Value)) {
      [Environment]::SetEnvironmentVariable($match.Groups[1].Value, $value)
    }
  }
  Write-Host "configuration read from .env.deploy.local (values not printed)"
}
if ($env:ULOGGD_RUNTIME_ENV_FILE) {
  if (-not (Test-Path $env:ULOGGD_RUNTIME_ENV_FILE)) { throw "ULOGGD_RUNTIME_ENV_FILE does not exist" }
  $env:ULOGGD_RUNTIME_ENV = Get-Content -Raw -Path $env:ULOGGD_RUNTIME_ENV_FILE -Encoding UTF8
}
if (-not $env:NEXT_PUBLIC_MEDIA_BASE_URL) { $env:NEXT_PUBLIC_MEDIA_BASE_URL = "https://media.uloggd.com" }

Invoke-Step "deploy configuration" {
  $missing = @("NEXT_PUBLIC_SITE_URL", "NEXT_PUBLIC_TURNSTILE_SITE_KEY", "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
    "TWITCH_CLIENT_ID", "TWITCH_CLIENT_SECRET", "SQUARE_TOKEN") |
    Where-Object { -not [Environment]::GetEnvironmentVariable($_) }
  if (-not ($env:SQUARE_APPLICATION_IDS + $env:SQUARE_APPLICATION_ID)) { $missing += "SQUARE_APPLICATION_IDS" }
  if ($missing) { throw "missing or empty: $($missing -join ', ') (see docs/operations/local-ci-and-deploy.md)" }
  if (-not $env:NEXT_PUBLIC_SITE_URL.StartsWith("https://")) { throw "NEXT_PUBLIC_SITE_URL is not an https origin" }
  if ($env:NEXT_PUBLIC_SITE_URL -match 'localhost|127\.0\.0\.1|\.vercel\.app') { throw "NEXT_PUBLIC_SITE_URL points at a development origin" }
  if ($env:ULOGGD_E2E) { throw "ULOGGD_E2E is set; the harness routes and catalogue fixtures must never ship" }
  Write-Host "build environment complete"
}

# 2. The commit -------------------------------------------------------------
$commit = (& git rev-parse HEAD).Trim()
$short = $commit.Substring(0, 8)
Invoke-Step "clean working tree at $short" {
  $dirty = & git status --porcelain
  if ($dirty) { throw "uncommitted changes; commit or stash them first:`n$($dirty -join "`n")" }
  $branch = (& git rev-parse --abbrev-ref HEAD).Trim()
  if ($branch -ne "main") { Write-Host "note: on branch $branch, not main" -ForegroundColor Yellow }
}
Invoke-Step "migrations applied in production (read-only)" { node scripts/deploy/replicas.mjs migrations }

# 3-4. Checks -----------------------------------------------------------------
Invoke-Step "check:production-env" { npm run check:production-env }
Invoke-Step "CI checks and the Linux Qirvox module (ci.ps1 -Skip build -Linux)" {
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "ci.ps1") -Skip build -Linux
}

# 5. Package and verify --------------------------------------------------------
$bash = Get-GitBash
Invoke-Step "package-square.sh" { & $bash scripts/deploy/package-square.sh }
Invoke-Step "verify-deploy-tree.sh" { & $bash scripts/deploy/verify-deploy-tree.sh }

# 6. The archive ----------------------------------------------------------------
$archive = Join-Path $env:TEMP "uloggd-standalone-$short.zip"
Invoke-Step "archive" {
  if (Test-Path $archive) { Remove-Item -Force $archive }
  $entries = Get-ChildItem -Force -Name (Join-Path $script:Root "square-deploy")
  # Windows' own tar (bsdtar) writes zip entries with forward slashes, which
  # is what the Linux side unpacks; Compress-Archive in 5.1 does not.
  & "$env:SystemRoot\System32\tar.exe" -a -c -f $archive -C (Join-Path $script:Root "square-deploy") @entries
  if ($LASTEXITCODE -ne 0) { throw "tar could not write the archive" }
  $listing = & "$env:SystemRoot\System32\tar.exe" -t -f $archive
  foreach ($needed in ".next/standalone/node_modules/@aws-sdk/client-s3/dist-cjs/index.js",
    ".next/standalone/build-info.json", ".next/standalone/qirvox/node/qirvox.linux-x64-gnu.node",
    ".next/standalone/media-native/node/notices/libvpx-LICENSE",
    ".next/standalone/media-native/node/notices/libvpx-PATENTS",
    ".next/standalone/media-native/node/notices/openh264-LICENSE",
    ".next/standalone/media-native/node/uloggd-media.linux-x64-gnu.node") {
    if ($listing -notcontains $needed) { throw "the archive lacks $needed" }
  }
  $size = (Get-Item $archive).Length
  if ($size -ge 100MB) { throw "the archive exceeds the 100 MiB API limit" }
  $hash = (Get-FileHash -Algorithm SHA256 $archive).Hash.ToLower()
  Write-Host ("{0} ({1:N1} MiB) sha256 {2}" -f $archive, ($size / 1MB), $hash)
}

# 7. Read-only look at production ---------------------------------------------
$plan = $null
Invoke-Step "replicas (read-only)" {
  $script:plan = & node scripts/deploy/replicas.mjs plan
  $script:plan | ForEach-Object { Write-Host $_ }
  if ($LASTEXITCODE -ne 0) { return }
  # Across every replica, here: the deploy below runs in two groups (the
  # first replica, then the rest), and each call compares only its own. With
  # a canonical environment the deploy writes it to all of them instead.
  if (-not $env:ULOGGD_RUNTIME_ENV) {
    & node scripts/deploy/replicas.mjs env-check
    if ($LASTEXITCODE -ne 0) {
      throw "env-check failed: the replicas' environments differ, or the token lacks the envs:read scope. Fix it, or give the canonical environment (ULOGGD_RUNTIME_ENV_FILE)."
    }
  }
}
if (Get-Command squarecloud -ErrorAction SilentlyContinue) {
  Write-Host ""
  Write-Host "Square Cloud platform status (CLI):"
  & squarecloud status 2>$null | Select-Object -First 12 | ForEach-Object { Write-Host "  $_" }
}

if ($DryRun) {
  Show-Summary
  Write-Host "dry run: $short built, verified and archived; nothing was uploaded." -ForegroundColor Green
  exit 0
}

# 8. Confirmation ------------------------------------------------------------------
Write-Host ""
Write-Host "About to deploy $short to every replica above, the first one alone." -ForegroundColor Yellow
if ($ConfirmCommit) {
  $typed = $ConfirmCommit
  Write-Host "confirmation given with -ConfirmCommit"
} else {
  $typed = Read-Host "Type $short to deploy, anything else to stop"
}
if ($typed.Trim() -ne $short) {
  Write-Host "stopped: nothing was uploaded."
  exit 1
}

# 9. Canary, then the rest --------------------------------------------------------
$ids = @((($env:SQUARE_APPLICATION_IDS, $env:SQUARE_APPLICATION_ID | Where-Object { $_ } | Select-Object -First 1) -split '[\s,]+') |
  Where-Object { $_ } | Select-Object -Unique)
$first = $ids[0]
$rest = @($ids | Select-Object -Skip 1)
$allIds = $ids -join "`n"
$env:ULOGGD_EXPECTED_COMMIT = $commit
Remove-Item Env:SQUARE_APPLICATION_ID -ErrorAction SilentlyContinue

$env:SQUARE_APPLICATION_IDS = $first
Invoke-Step "deploy the first replica" { node scripts/deploy/replicas.mjs deploy $archive }

if (-not $SkipSearchCheck) {
  Invoke-Step "search on the first replica answers through Qirvox, and its clips are ready" {
    $address = ($script:plan | Where-Object { $_ -match '^\s+1\.' } | Select-Object -First 1) -replace '^.*address=', ''
    if (-not $address -or $address -eq "none") { throw "no address for the first replica in the plan" }
    $deadline = (Get-Date).AddMinutes(10)
    $last = ""
    while ($true) {
      $checks = $null
      try { $checks = (Invoke-RestMethod -TimeoutSec 15 -Uri "https://$address/api/health/replica").checks } catch {}
      $search = if ($checks) { $checks.search } else { $null }
      $state = if ($search) { "$($search.engine)/$($search.index), clips $($checks.clips)" } else { "no answer" }
      if ($state -ne $last) { Write-Host "search: $state" }
      $last = $state
      if ($checks -and $checks.clips -eq $false) {
        throw "the uloggd-media module did not load or decode on the first replica (clip uploads are refused there). The other replicas were not touched."
      }
      if ($search -and $search.engine -eq "qirvox" -and $search.index -eq "ready" -and $checks.clips -eq $true) { break }
      if ($search -and $search.index -eq "failed") {
        throw "Qirvox failed to load on the first replica (search falls back to PostgreSQL there). The other replicas were not touched."
      }
      if ((Get-Date) -gt $deadline) { throw "search did not become qirvox/ready with clips ready within 10 minutes ($state). The other replicas were not touched." }
      Start-Sleep -Seconds 10
    }
  }
}

if ($rest.Count) {
  $env:SQUARE_APPLICATION_IDS = $rest -join "`n"
  Invoke-Step "deploy the other replicas" { node scripts/deploy/replicas.mjs deploy $archive }
}

$env:SQUARE_APPLICATION_IDS = $allIds
Invoke-Step "every replica on $short" { node scripts/deploy/replicas.mjs status }
Show-Summary
Write-Host "deployed $short" -ForegroundColor Green
