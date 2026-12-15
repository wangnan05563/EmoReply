<#
.SYNOPSIS
    Generate a unique patch number (yyyyMMdd-NNN) and write it into package.json version.

.DESCRIPTION
    Runs BEFORE packing/build so every build gets a unique patch version:
      - date part  : 8 digits, yyyyMMdd (no separators)
      - sequence   : starts at 1 within one day, increments per run, resets to 1
                     when the day changes (persisted in .build/patch-seq.json)
      - uniqueness : a cross-process lock (.build/patch-seq.lock) makes the whole
                     read-write atomic; a missing/corrupt state file falls back to
                     the sequence already written in package.json (T04726)
      - version    : written back as "yyyyMMdd-NNN" (for example 20260927-001)

    T01335: also bumps the Android versionCode in app/build.gradle.kts.
    UpdateManager compares the manifest versionName against the GitHub release
    tag, and the platform needs a strictly increasing longVersionCode for an
    in-place upgrade, so a hardcoded versionCode=1 makes the update check never
    fire (and install-over fails). Android versionCode must be an Int32, so it is
    derived as (days since 2020-01-01) * 100 + seq -- small, strictly
    increasing, and safe for a single Int (246301 on 2026-09-29).
    If the file already holds a HIGHER versionCode, that value is kept and
    incremented by 1 instead (never let it go backwards).

    T08755: also writes the same version value into the Android versionName,
    so the in-app "About" card and the update check both see yyyyMMdd-NNN
    instead of a frozen "0.1.0-poc".

    The write keeps the rest of package.json untouched (only the "version"
    field value is replaced), then reads the file back and verifies.

    NOTE: kept ASCII-only on purpose. Windows PowerShell 5.1 parses a .ps1
    without a UTF-8 BOM using the system ANSI codepage, so Chinese comments
    or output would break into garbage tokens on this machine.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File Gen-PatchVersion.ps1
    powershell -NoProfile -ExecutionPolicy Bypass -File Gen-PatchVersion.ps1 -Today 20260928
#>
param(
    [string]$Root = "",
    [string]$PackagePath = "",
    [string]$SeqFile = "",
    [string]$Today = "",
    [switch]$Semver,
    [string]$SemverBase = "",
    # T01335: Android build.gradle.kts to bump versionCode in (empty = default path,
    # pass -NoAndroid to skip the Android step entirely).
    [string]$GradlePath = "",
    [switch]$NoAndroid
)

$ErrorActionPreference = "Stop"

# --- resolve paths (script normally lives in <root>\scripts) ---
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if ([string]::IsNullOrWhiteSpace($Root)) { $Root = Split-Path -Parent $scriptDir }
if ([string]::IsNullOrWhiteSpace($PackagePath)) {
    $PackagePath = Join-Path (Join-Path $Root "desktop-app") "package.json"
}
if ([string]::IsNullOrWhiteSpace($SeqFile)) {
    $SeqFile = Join-Path (Join-Path $Root ".build") "patch-seq.json"
}
if ([string]::IsNullOrWhiteSpace($Today)) {
    $Today = (Get-Date).ToString("yyyyMMdd")
}
if ([string]::IsNullOrWhiteSpace($GradlePath)) {
    $GradlePath = Join-Path (Join-Path (Join-Path $Root "android-app") "app") "build.gradle.kts"
}

if (-not (Test-Path $PackagePath)) {
    Write-Host "[PatchVersion][ERROR] package.json not found: $PackagePath"
    exit 1
}

# --- cross-process lock (T04726): seq read -> version write -> seq write must be atomic.
# Without it, builds started at the same time all read the same sequence and emit
# the same patch number. FileShare.None is released by the OS when this one-shot
# process exits (including on `exit`), so no explicit Dispose is needed.
$lockPath = Join-Path (Split-Path -Parent $SeqFile) "patch-seq.lock"
$lockDir = Split-Path -Parent $lockPath
if (-not (Test-Path $lockDir)) { New-Item -ItemType Directory -Path $lockDir | Out-Null }
$patchLock = $null
for ($attempt = 0; $attempt -lt 300; $attempt++) {
    try {
        $patchLock = [System.IO.File]::Open($lockPath, [System.IO.FileMode]::OpenOrCreate,
            [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
        break
    } catch [System.IO.IOException] {
        Start-Sleep -Milliseconds 100
    }
}
if (-not $patchLock) {
    Write-Host "[PatchVersion][ERROR] another build holds the patch lock: $lockPath"
    exit 1
}

# --- sequence: same day -> +1 ; new day -> reset to 1 ---
$seq = 1
$seqNeedsFallback = -not (Test-Path $SeqFile)
if (-not $seqNeedsFallback) {
    try {
        $state = Get-Content -Raw -Encoding UTF8 $SeqFile | ConvertFrom-Json
        if ($state.date -eq $Today) {
            $prev = [int]$state.seq
            if ($prev -gt 0) { $seq = $prev + 1 }
        }
    } catch {
        Write-Host "[PatchVersion][WARN] seq file unreadable: $SeqFile"
        $seq = 1
        $seqNeedsFallback = $true
    }
}
# A missing or corrupt state file must NOT reuse a number already used today:
# recover the last sequence from the version currently in package.json.
# The optional prefix also covers the -Semver form "0.1.0-yyyyMMdd-NNN".
if ($seqNeedsFallback) {
    try {
        $rawPkg = [System.IO.File]::ReadAllText($PackagePath)
        $vm = [regex]::Match($rawPkg, '"version"\s*:\s*"(?:[\d.]+-)?(\d{8})-(\d{3})"')
        if ($vm.Success -and $vm.Groups[1].Value -eq $Today) {
            $seq = [int]$vm.Groups[2].Value + 1
            Write-Host "[PatchVersion][WARN] seq state recovered from package.json: $seq"
        }
    } catch { }
}

$patch = "{0}-{1}" -f $Today, ("{0:D3}" -f $seq)

# --- write version back, keeping the file layout intact ---
# Keep whatever encoding the file already uses: a UTF-8 BOM must survive the
# rewrite, otherwise the first key turns into \ufeff and JSON parsing breaks.
$bytes = [System.IO.File]::ReadAllBytes($PackagePath)
$hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
if ($hasBom) {
    $enc = New-Object System.Text.UTF8Encoding($true)
} else {
    $enc = New-Object System.Text.UTF8Encoding($false)
}
$text = [System.IO.File]::ReadAllText($PackagePath, $enc)
$pattern = '"version"\s*:\s*"[^"]*"'
$match = [regex]::Match($text, $pattern)
if (-not $match.Success) {
    Write-Host "[PatchVersion][ERROR] no version field in $PackagePath"
    exit 1
}

# Default output is the strict "yyyyMMdd-NNN" form required by the task.
# NOTE: that form is NOT valid semver, so npm / electron-builder would reject it.
# Pass -Semver to emit "<base>-yyyyMMdd-NNN" (a valid semver prerelease) instead.
$versionValue = $patch
if ($Semver) {
    $base = $SemverBase
    if ([string]::IsNullOrWhiteSpace($base)) {
        $baseMatch = [regex]::Match($match.Value, '(\d+)\.(\d+)\.(\d+)')
        if ($baseMatch.Success) { $base = $baseMatch.Value } else { $base = "0.1.0" }
    }
    $versionValue = "$base-$patch"
}

$newText = $text.Remove($match.Index, $match.Length).Insert(
    $match.Index, '"version": "' + $versionValue + '"')
[System.IO.File]::WriteAllText($PackagePath, $newText, $enc)

# --- verify by parsing the JSON back ---
$verify = Get-Content -Raw -Encoding UTF8 $PackagePath | ConvertFrom-Json
if ($verify.version -ne $versionValue) {
    Write-Host "[PatchVersion][ERROR] verify failed: got $($verify.version), expect $versionValue"
    exit 1
}

# --- persist sequence only after the write succeeded ---
$seqDir = Split-Path -Parent $SeqFile
if (-not (Test-Path $seqDir)) { New-Item -ItemType Directory -Path $seqDir | Out-Null }
$stateJson = '{"date":"' + $Today + '","seq":' + $seq + '}'
[System.IO.File]::WriteAllText($SeqFile, $stateJson, $enc)

Write-Host "[PatchVersion] $patch -> $PackagePath"
Write-Host "[PatchVersion] verify OK: version = $($verify.version)"

# --- T01335: bump Android versionCode (must be a monotonic Int32) ---
# UpdateManager fires only when manifest versionCode > installed longVersionCode,
# so a hardcoded 1 silently disables every update prompt.
if (-not $NoAndroid) {
    if (-not (Test-Path $GradlePath)) {
        Write-Host "[PatchVersion][WARN] gradle file not found, skip versionCode bump: $GradlePath"
    } else {
        $ktsBytes = [System.IO.File]::ReadAllBytes($GradlePath)
        $ktsBom = ($ktsBytes.Length -ge 3 -and $ktsBytes[0] -eq 0xEF -and $ktsBytes[1] -eq 0xBB -and $ktsBytes[2] -eq 0xBF)
        if ($ktsBom) { $ktsEnc = New-Object System.Text.UTF8Encoding($true) }
        else { $ktsEnc = New-Object System.Text.UTF8Encoding($false) }
        $ktsText = [System.IO.File]::ReadAllText($GradlePath, $ktsEnc)
        $vcMatch = [regex]::Match($ktsText, 'versionCode\s*=\s*(\d+)')
        if (-not $vcMatch.Success) {
            Write-Host "[PatchVersion][ERROR] no versionCode field in $GradlePath"
            exit 1
        }
        $curVc = [long]$vcMatch.Groups[1].Value
        $epoch = [datetime]"2020-01-01"
        $dayPart = [datetime]::ParseExact($Today, "yyyyMMdd", $null)
        $candidate = ([long]($dayPart - $epoch).Days * 100) + $seq
        $newVc = $candidate
        if ($newVc -le $curVc) { $newVc = $curVc + 1 }  # never go backwards
        if ($newVc -gt 2147483647) {
            Write-Host "[PatchVersion][ERROR] versionCode overflows Int32: $newVc"
            exit 1
        }
        $ktsNew = $ktsText.Remove($vcMatch.Index, $vcMatch.Length).Insert(
            $vcMatch.Index, "versionCode = $newVc")
        [System.IO.File]::WriteAllText($GradlePath, $ktsNew, $ktsEnc)
        $vcVerify = [regex]::Match([System.IO.File]::ReadAllText($GradlePath, $ktsEnc), 'versionCode\s*=\s*(\d+)')
        if (-not $vcVerify.Success -or [long]$vcVerify.Groups[1].Value -ne $newVc) {
            Write-Host "[PatchVersion][ERROR] versionCode verify failed, expect $newVc"
            exit 1
        }
        Write-Host "[PatchVersion] Android versionCode $curVc -> $newVc -> $GradlePath"

        # --- T08755: keep versionName in lockstep with the release tag ---
        # The in-app "About" card reads versionName and UpdateManager compares it
        # against the GitHub tag; a hardcoded "0.1.0-poc" froze both, so every
        # check reported "already up to date". Write the same YYYYMMDD-NNN value.
        $ktsCur = [System.IO.File]::ReadAllText($GradlePath, $ktsEnc)
        $vnMatch = [regex]::Match($ktsCur, 'versionName\s*=\s*"[^"]*"')
        if (-not $vnMatch.Success) {
            Write-Host "[PatchVersion][ERROR] no versionName field in $GradlePath"
            exit 1
        }
        $oldVn = $vnMatch.Value
        $ktsVn = $ktsCur.Remove($vnMatch.Index, $vnMatch.Length).Insert(
            $vnMatch.Index, 'versionName = "' + $versionValue + '"')
        [System.IO.File]::WriteAllText($GradlePath, $ktsVn, $ktsEnc)
        $vnVerify = [regex]::Match([System.IO.File]::ReadAllText($GradlePath, $ktsEnc), 'versionName\s*=\s*"([^"]*)"')
        if (-not $vnVerify.Success -or $vnVerify.Groups[1].Value -ne $versionValue) {
            Write-Host "[PatchVersion][ERROR] versionName verify failed, expect $versionValue"
            exit 1
        }
        Write-Host "[PatchVersion] Android $oldVn -> versionName = `"$versionValue`" -> $GradlePath"
    }
}
exit 0
