<#
.SYNOPSIS
  Configures this PC so the feX mobile app can wake it from a full shutdown.

.DESCRIPTION
  Runs a guided, mostly automatic Wake-on-LAN setup:
    1. Reports MAC address, local IP and the adapter in use.
    2. Enables "Wake on Magic Packet" and power management on the adapter.
    3. Disables Fast Startup, which stops WoL from a soft shutdown.
    4. Lists BIOS/UEFI steps that must be checked by hand.
    5. Optionally opens Windows Firewall for the feX agent and discovery ports.
    6. Prints a pairing summary for the mobile app.

  Run PowerShell as Administrator:
    powershell -ExecutionPolicy Bypass -File .\Setup-feX-WoL.ps1

.PARAMETER AgentPort
  TCP port of the feX Windows agent (default 47800).

.PARAMETER OpenFirewall
  Adds firewall rules for the agent and the UDP discovery port.

.PARAMETER FixAdapter
  Applies the adapter settings instead of only reporting them.
#>

[CmdletBinding()]
param(
  [int]$AgentPort = 47800,
  [int]$DiscoveryPort = 41234,
  [switch]$OpenFirewall,
  [switch]$FixAdapter
)

$ErrorActionPreference = 'Stop'

function Write-Section([string]$Text) {
  Write-Host ''
  Write-Host "== $Text" -ForegroundColor White
}

function Test-Admin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

Write-Host 'feX Wake-on-LAN setup' -ForegroundColor White
Write-Host 'This script prepares the PC so the phone can start it from power off.'

$isAdmin = Test-Admin
if (-not $isAdmin) {
  Write-Host 'Note: run as Administrator to apply adapter and firewall changes.' -ForegroundColor Yellow
}

Write-Section 'Network adapters'
$adapters = Get-NetAdapter -Physical -ErrorAction SilentlyContinue |
  Where-Object { $_.Status -eq 'Up' -and $_.InterfaceDescription -notmatch 'Virtual|VMware|Hyper-V' }

if (-not $adapters) {
  Write-Host 'No active physical adapter found. Connect to your LAN first.' -ForegroundColor Red
  exit 1
}

$summary = foreach ($adapter in $adapters) {
  $ip = Get-NetIPAddress -InterfaceIndex $adapter.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1
  [pscustomobject]@{
    Name = $adapter.Name
    Description = $adapter.InterfaceDescription
    Mac = ($adapter.MacAddress -replace '-', ':').ToUpper()
    Ip = if ($ip) { $ip.IPAddress } else { 'n/a' }
  }
}

$summary | Format-Table -AutoSize | Out-String | Write-Host

Write-Section 'Adapter settings'
foreach ($row in $summary) {
  $keywords = @(
    'WakeOnMagicPacket',
    'WakeOnPattern',
    'DeviceSleepOnDisconnect',
    'SelectiveSuspend',
    'EnablePME',
    'WakeOnLink'
  )
  foreach ($keyword in $keywords) {
    $property = Get-NetAdapterAdvancedProperty -Name $row.Name -RegistryKeyword $keyword -ErrorAction SilentlyContinue
    if (-not $property) { continue }
    $state = $property.RegistryValue -join ','
    if ($FixAdapter -and $isAdmin) {
      try {
        Set-NetAdapterAdvancedProperty -Name $row.Name -RegistryKeyword $keyword -RegistryValue 1 -NoRestart -ErrorAction Stop
        Write-Host ("  {0,-24} {1} -> enabled" -f $keyword, $state) -ForegroundColor Green
      } catch {
        Write-Host ("  {0,-24} could not change ({1})" -f $keyword, $_.Exception.Message) -ForegroundColor Yellow
      }
    } else {
      Write-Host ("  {0,-24} {1}" -f $keyword, $state)
    }
  }

  $power = Get-NetAdapterPowerManagement -Name $row.Name -ErrorAction SilentlyContinue
  if ($power) {
    Write-Host ("  WakeOnMagicPacket        {0}" -f $power.WakeOnMagicPacket)
    if ($FixAdapter -and $isAdmin) {
      try {
        $power.WakeOnMagicPacket = 'Enabled'
        $power | Set-NetAdapterPowerManagement -ErrorAction Stop
        Write-Host '  power management: wake on magic packet enabled' -ForegroundColor Green
      } catch {
        Write-Host ("  power management: {0}" -f $_.Exception.Message) -ForegroundColor Yellow
      }
    }
  }
}

Write-Section 'Fast Startup'
$fastStartup = (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Power' -Name HiberbootEnabled -ErrorAction SilentlyContinue).HiberbootEnabled
if ($fastStartup -eq 1) {
  Write-Host 'Fast Startup is ON. It blocks WoL after a normal shutdown.' -ForegroundColor Yellow
  if ($FixAdapter -and $isAdmin) {
    try {
      Set-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Power' -Name HiberbootEnabled -Value 0
      Write-Host 'Fast Startup disabled.' -ForegroundColor Green
    } catch {
      Write-Host ("Could not disable Fast Startup: {0}" -f $_.Exception.Message) -ForegroundColor Yellow
    }
  } else {
    Write-Host 'Run again with -FixAdapter to disable it.'
  }
} else {
  Write-Host 'Fast Startup is off. Good.' -ForegroundColor Green
}

Write-Section 'Firewall'
if ($OpenFirewall) {
  if (-not $isAdmin) {
    Write-Host 'Firewall rules need Administrator rights.' -ForegroundColor Yellow
  } else {
    foreach ($rule in @(
        @{ Name = 'feX agent (TCP)'; Protocol = 'TCP'; Port = $AgentPort },
        @{ Name = 'feX discovery (UDP)'; Protocol = 'UDP'; Port = $DiscoveryPort }
      )) {
      $existing = Get-NetFirewallRule -DisplayName $rule.Name -ErrorAction SilentlyContinue
      if (-not $existing) {
        New-NetFirewallRule -DisplayName $rule.Name -Direction Inbound -Action Allow `
          -Protocol $rule.Protocol -LocalPort $rule.Port -Profile Private | Out-Null
        Write-Host ("  added rule: {0} {1}/{2}" -f $rule.Name, $rule.Protocol, $rule.Port) -ForegroundColor Green
      } else {
        Write-Host ("  rule exists: {0}" -f $rule.Name)
      }
    }
  }
} else {
  Write-Host 'Skipped. Use -OpenFirewall to allow the agent through the firewall.'
}

Write-Section 'BIOS / UEFI checklist'
Write-Host '1. Enable "Wake on LAN" or "Power On by PCI-E" in the BIOS/UEFI power menu.'
Write-Host '2. Disable "ErP" / "Deep Sleep" if it cuts power to the network card.'
Write-Host '3. Keep the Ethernet cable plugged in. Wi-Fi wake usually fails.'
Write-Host '4. Use a static IP or a DHCP reservation so the phone always finds the PC.'

Write-Section 'Stationary test'
Write-Host 'Turn the PC off, then from the phone press "Wake PC" with this MAC and address:'
Write-Host ''
foreach ($row in $summary) {
  Write-Host ("  MAC: {0}   IP: {1}   Adapter: {2}" -f $row.Mac, $row.Ip, $row.Name) -ForegroundColor White
}
Write-Host ''
Write-Host 'If the PC stays off, check the BIOS steps above first.'

Write-Section 'Pairing summary'
Write-Host ("  Agent port      : {0} (TCP)" -f $AgentPort)
Write-Host ("  Discovery port  : {0} (UDP)" -f $DiscoveryPort)
Write-Host '  Pair code       : shown in the feX desktop dashboard'
Write-Host ''
Write-Host 'Setup finished.'
