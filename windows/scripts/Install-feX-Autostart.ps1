<#
.SYNOPSIS
  Registers the feX Windows agent to start at login.

.DESCRIPTION
  Two options are supported:
    - Run   : HKCU\...\Run entry (no admin, starts hidden with the user session)
    - Task  : Task Scheduler task with "at logon" trigger (more reliable, needs admin)

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\Install-feX-Autostart.ps1 -Mode Run

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\Install-feX-Autostart.ps1 -Mode Task -Remove
#>

[CmdletBinding()]
param(
  [ValidateSet('Run', 'Task')]
  [string]$Mode = 'Run',
  [string]$AgentPath = (Join-Path (Split-Path -Parent $PSScriptRoot) 'src\main\agent.js'),
  [string]$NodePath = 'node',
  [switch]$Remove
)

$ErrorActionPreference = 'Stop'
$taskName = 'feX Agent'
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'

if (-not (Test-Path $AgentPath)) {
  Write-Host "Agent entry not found: $AgentPath" -ForegroundColor Red
  Write-Host 'Pass -AgentPath with the full path to src/main/agent.js'
  exit 1
}

$nodeCommand = (Get-Command $NodePath -ErrorAction SilentlyContinue).Source
if (-not $nodeCommand) {
  Write-Host "Node.js not found: $NodePath" -ForegroundColor Red
  exit 1
}

$command = '"{0}" "{1}" --autostart' -f $nodeCommand, (Resolve-Path $AgentPath)

if ($Mode -eq 'Run') {
  if ($Remove) {
    Remove-ItemProperty -Path $runKey -Name 'feX Agent' -ErrorAction SilentlyContinue
    Write-Host 'Removed the login auto-start entry.' -ForegroundColor Green
    exit 0
  }
  Set-ItemProperty -Path $runKey -Name 'feX Agent' -Value $command
  Write-Host 'Added the login auto-start entry.' -ForegroundColor Green
  Write-Host "  $command"
  exit 0
}

if ($Remove) {
  $existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if ($existing) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Host 'Removed the scheduled task.' -ForegroundColor Green
  } else {
    Write-Host 'No scheduled task to remove.'
  }
  exit 0
}

$action = New-ScheduledTaskAction -Execute $nodeCommand -Argument ('"{0}" --autostart' -f (Resolve-Path $AgentPath))
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 0)
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Write-Host 'Registered the feX Agent scheduled task (runs at logon).' -ForegroundColor Green
Write-Host 'Windows may hide the window because the task starts with --autostart.'
