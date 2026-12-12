<#
.SYNOPSIS
  Sets up the local voice-cloning engine for the feX Windows agent.

.DESCRIPTION
  Installs Coqui XTTS v2 in its own Python environment, then starts the local
  voice server that the agent calls on http://127.0.0.1:8020.

  The engine speaks in your reference voice, which must be a clean WAV file of
  10-30 seconds of speech. Put it at assets\voices\custom_voice.wav.

.PARAMETER VoiceFile
  Path to your reference sample. Default: assets\voices\custom_voice.wav

.PARAMETER Start
  Start the server after setup.

.PARAMETER Test
  Render one test sentence and save it next to the log file.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\Install-feX-Voice.ps1 -Start
#>

[CmdletBinding()]
param(
  [string]$VoiceFile,
  [string]$Python = "py",
  [int]$Port = 8020,
  [switch]$Start,
  [switch]$Test
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$envDir = Join-Path $env:LOCALAPPDATA 'feX\voice-env'
$serverScript = Join-Path $PSScriptRoot 'voice_server.py'
if (-not $VoiceFile) { $VoiceFile = Join-Path $repoRoot 'assets\voices\custom_voice.wav' }

Write-Host 'feX voice setup' -ForegroundColor White

Write-Host ''
Write-Host '-- Python'
$pythonPath = $null
try {
  $pythonPath = & $Python -3.11 -c "import sys; print(sys.executable)" 2>$null
} catch { $pythonPath = $null }
if (-not $pythonPath) {
  try { $pythonPath = (Get-Command python -ErrorAction Stop).Source } catch { $pythonPath = $null }
}
if (-not $pythonPath) {
  Write-Host 'Python 3.10 or 3.11 was not found.' -ForegroundColor Red
  Write-Host 'Install it from https://www.python.org/downloads/ and run this script again.'
  exit 1
}
Write-Host "  using $pythonPath"

Write-Host ''
Write-Host '-- Reference voice'
if (Test-Path $VoiceFile) {
  $file = Get-Item $VoiceFile
  $seconds = 0
  if ($file.Length -gt 44) {
    # 16-bit mono 24 kHz is the usual shape; report an estimate only.
    $seconds = [math]::Round(($file.Length - 44) / 48000, 1)
  }
  Write-Host ("  {0} ({1} KB, about {2}s)" -f $file.FullName, [math]::Round($file.Length / 1KB), $seconds)
} else {
  Write-Host '  missing' -ForegroundColor Yellow
  Write-Host '  Put a 10-30 second clean WAV file of one speaker at:'
  Write-Host "    $VoiceFile"
  Write-Host '  Then set the reference sample in the feX dashboard and press Save voice.'
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $VoiceFile) | Out-Null
}

Write-Host ''
Write-Host '-- Environment'
if (-not (Test-Path $envDir)) {
  Write-Host '  creating a private Python environment (this takes a few minutes)'
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $envDir) | Out-Null
  & $pythonPath -m venv $envDir
} else {
  Write-Host "  reusing $envDir"
}
$venvPython = Join-Path $envDir 'Scripts\python.exe'

Write-Host ''
Write-Host '-- Packages'
& $venvPython -m pip install --upgrade pip --quiet
& $venvPython -m pip install --quiet "coqui-tts" fastapi uvicorn
if ($LASTEXITCODE -ne 0) {
  Write-Host '  package install failed. Check your internet connection and Python version.' -ForegroundColor Red
  exit 1
}
Write-Host '  coqui-tts, fastapi and uvicorn are installed'

Write-Host ''
Write-Host '-- Next steps'
Write-Host "  1. Start the server:"
Write-Host "       `"$venvPython`" `"$serverScript`" --voice `"$VoiceFile`" --port $Port"
Write-Host '  2. In the feX dashboard open Settings -> Voice, choose Coqui XTTS v2,'
Write-Host '     keep http://127.0.0.1:8020 and press Save voice, then Speak test.'
Write-Host ''
Write-Host '  The first server start downloads the XTTS v2 model (about 2 GB).'
Write-Host '  A GPU helps, but the CPU works on a modern machine.'

if ($Start) {
  Write-Host ''
  Write-Host '-- Starting the voice server in a new window'
  Start-Process -FilePath $venvPython -ArgumentList @($serverScript, '--voice', $VoiceFile, '--port', "$Port")
  Start-Sleep -Seconds 3
}

if ($Test) {
  Write-Host ''
  Write-Host '-- Test render'
  $body = @{ text = 'feX is ready. This is my cloned voice.'; language = 'en' } | ConvertTo-Json
  try {
    $response = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/tts_to_audio/" -Method POST -Body $body -ContentType 'application/json' -TimeoutSec 240
    $outFile = Join-Path $env:TEMP 'fex-voice-test.wav'
    [IO.File]::WriteAllBytes($outFile, $response.Content)
    Write-Host "  wrote $outFile"
    Start-Process $outFile
  } catch {
    Write-Host ("  the server did not answer: {0}" -f $_.Exception.Message) -ForegroundColor Yellow
    Write-Host '  Start it first, then run this script with -Test again.'
  }
}

Write-Host ''
Write-Host 'Voice setup finished.'
