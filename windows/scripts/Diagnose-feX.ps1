<#
.SYNOPSIS
  Prints a short diagnostic report for the feX Windows agent.

.DESCRIPTION
  Shows the agent port state, discovery port state, auto-start state, recent
  log lines and the data folder. Useful when the phone cannot connect.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\Diagnose-feX.ps1
#>

[CmdletBinding()]
param(
  [int]$AgentPort = 47800,
  [int]$DiscoveryPort = 41234
)

$ErrorActionPreference = 'Continue'
$dataDir = Join-Path $env:APPDATA 'feX'

Write-Host 'feX diagnostics' -ForegroundColor White

Write-Host ''
Write-Host '-- Ports'
foreach ($port in @(@{ Proto = 'TCP'; Port = $AgentPort }, @{ Proto = 'UDP'; Port = $DiscoveryPort })) {
  $listening = Get-NetTCPConnection -LocalPort $port.Port -State Listen -ErrorAction SilentlyContinue
  if ($port.Proto -eq 'TCP') {
    if ($listening) { Write-Host ("  TCP {0}: listening" -f $port.Port) -ForegroundColor Green }
    else { Write-Host ("  TCP {0}: not listening (agent not running?)" -f $port.Port) -ForegroundColor Yellow }
  } else {
    $udp = Get-NetUDPEndpoint -LocalPort $port.Port -ErrorAction SilentlyContinue
    if ($udp) { Write-Host ("  UDP {0}: bound" -f $port.Port) -ForegroundColor Green }
    else { Write-Host ("  UDP {0}: not bound" -f $port.Port) -ForegroundColor Yellow }
  }
}

Write-Host ''
Write-Host '-- Auto-start'
$runValue = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue).'feX Agent'
if ($runValue) { Write-Host "  Run key: $runValue" -ForegroundColor Green } else { Write-Host '  Run key: not set' -ForegroundColor Yellow }
$task = Get-ScheduledTask -TaskName 'feX Agent' -ErrorAction SilentlyContinue
if ($task) { Write-Host ("  Scheduled task: {0}" -f $task.State) -ForegroundColor Green } else { Write-Host '  Scheduled task: none' }

Write-Host ''
Write-Host '-- Data folder'
Write-Host "  $dataDir"
if (Test-Path $dataDir) {
  Get-ChildItem $dataDir | Select-Object Name, Length, LastWriteTime | Format-Table -AutoSize | Out-String | Write-Host
} else {
  Write-Host '  not created yet' -ForegroundColor Yellow
}

Write-Host ''
Write-Host '-- Recent log lines'
$logDir = Join-Path $dataDir 'logs'
if (Test-Path $logDir) {
  Get-ChildItem $logDir -Filter '*.log' | Sort-Object LastWriteTime -Descending | Select-Object -First 1 | ForEach-Object {
    Write-Host ("  file: {0}" -f $_.FullName)
    Get-Content $_.FullName -Tail 15 | Write-Host
  }
} else {
  Write-Host '  no logs yet' -ForegroundColor Yellow
}

Write-Host ''
Write-Host 'Diagnostics finished.'
