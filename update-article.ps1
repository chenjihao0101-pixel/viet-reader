<#
Update one article: check content, rebuild data, regenerate its audio,
rebuild the synced article MP3/timeline, then verify.

Usage:
  powershell -ExecutionPolicy Bypass -File .\update-article.ps1 a2-dalat-day
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$ArticleId
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$python = Get-Command python -ErrorAction SilentlyContinue
if (-not $python) {
  $py = Get-Command py -ErrorAction SilentlyContinue
  if ($py) { $python = $py }
}
if (-not $python) {
  Write-Host "Python not found. Install Python 3.10+ and tick 'Add python.exe to PATH':"
  Write-Host "  https://www.python.org/downloads/"
  exit 1
}

Write-Host "== 1/4 check content =="
& $python.Source "tools\check_content.py"
if ($LASTEXITCODE -ne 0) {
  Write-Host "Content check failed. Add missing words to content/lexicon.json, then retry."
  exit 1
}

Write-Host "== 2/4 build data/content.js =="
& $python.Source "tools\build_data.py"
if ($LASTEXITCODE -ne 0) { exit 1 }

Write-Host "== 3/4 regenerate audio for $ArticleId =="
& $python.Source "tools\generate_audio.py" --article $ArticleId --concurrency 2
if ($LASTEXITCODE -ne 0) {
  Write-Host "Audio generation had failures. Try:"
  Write-Host "  python tools\repair_audio.py --concurrency 2"
  exit 1
}

Write-Host "== 4/4 verify =="
& $python.Source "tools\verify_audio.py"
if ($LASTEXITCODE -ne 0) { exit 1 }

Write-Host ""
Write-Host "Done. Refresh the browser / reopen the installed app."
Write-Host "If a phone still shows old content, bump VERSION in sw.js and redeploy."
