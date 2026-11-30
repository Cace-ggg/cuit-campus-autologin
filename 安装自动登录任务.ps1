<#
  校园网唤醒自动登录 —— 计划任务安装 / 卸载程序

  一般不需要直接运行本文件,双击下面两个 bat 即可:
    一键安装自动任务(管理员).bat    安装
    卸载自动任务(管理员).bat        卸载

  想手动执行(需要管理员权限):
    powershell -ExecutionPolicy Bypass -File ".\安装自动登录任务.ps1"                  # 安装
    powershell -ExecutionPolicy Bypass -File ".\安装自动登录任务.ps1" -Action status    # 查看状态
    powershell -ExecutionPolicy Bypass -File ".\安装自动登录任务.ps1" -Action uninstall # 卸载
    powershell -ExecutionPolicy Bypass -File ".\安装自动登录任务.ps1" -Action xml       # 只打印任务定义(排查用)
#>

param(
  [ValidateSet('install', 'uninstall', 'status', 'xml', 'ethernet')]
  [string]$Action = 'install'
)

$ErrorActionPreference = 'Stop'

$TaskName    = 'Campus-AutoLogin-Resume'
$EthernetTaskName = 'Campus-AutoLogin-Ethernet'
$TaskDesc    = '校园网(成都信息工程大学):电脑从休眠/睡眠唤醒、或登录 Windows 后自动登录'
$Root        = Split-Path -Parent $MyInvocation.MyCommand.Path
$LoginScript = Join-Path $Root 'auto-login.js'
$ConfigFile  = Join-Path $Root 'config.json'
$DepDir      = Join-Path $Root 'node_modules\puppeteer-core'
$script:ExitCode = 0

function Write-Step { param([string]$m) Write-Host ''; Write-Host "== $m ==" }
function Write-Good { param([string]$m) Write-Host $m -ForegroundColor Green }
function Write-Note { param([string]$m) Write-Host $m -ForegroundColor Yellow }
function Write-Bad  { param([string]$m) Write-Host $m -ForegroundColor Red }

function Find-NodeExe {
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source)) { return $cmd.Source }

  $cands = New-Object System.Collections.Generic.List[string]
  $pf    = [Environment]::GetEnvironmentVariable('ProgramFiles')
  $pf86  = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
  $local = [Environment]::GetEnvironmentVariable('LOCALAPPDATA')
  $appd  = [Environment]::GetEnvironmentVariable('APPDATA')
  if ($pf)    { $cands.Add((Join-Path $pf 'nodejs\node.exe')) }
  if ($pf86)  { $cands.Add((Join-Path $pf86 'nodejs\node.exe')) }
  if ($local) { $cands.Add((Join-Path $local 'Programs\nodejs\node.exe')) }
  if ($appd)  { $cands.Add((Join-Path $appd 'nvm\node.exe')) }
  $cands.Add('D:\Nodejs\node.exe')
  $cands.Add('C:\nodejs\node.exe')
  foreach ($c in $cands) {
    if (Test-Path -LiteralPath $c) { return $c }
  }

  if ($appd) {
    $nvmDir = Join-Path $appd 'nvm'
    if (Test-Path -LiteralPath $nvmDir) {
      $hit = Get-ChildItem -LiteralPath $nvmDir -Filter 'node.exe' -Recurse -Depth 2 -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($hit) { return $hit.FullName }
    }
  }
  return $null
}

function ConvertTo-XmlText {
  param([string]$s)
  if ([string]::IsNullOrEmpty($s)) { return '' }
  return $s.Replace('&', '&amp;').Replace('<', '&lt;').Replace('>', '&gt;').Replace('"', '&quot;')
}

function New-TaskXml {
  param(
    [string]$NodeExe,
    [string]$ScriptPath,
    [string]$WorkingDir,
    [string]$Description
  )

  # 从“休眠/睡眠”唤醒:系统日志 Kernel-Power 事件 107
  $subscription = '<QueryList><Query Id="0" Path="System"><Select Path="System">*[System[Provider[@Name=''Microsoft-Windows-Kernel-Power''] and (EventID=107)]]</Select></Query></QueryList>'

  $escSub  = ConvertTo-XmlText $subscription
  $escNode = ConvertTo-XmlText $NodeExe
  $escArg  = ConvertTo-XmlText ('"' + $ScriptPath + '"')
  $escWdir = ConvertTo-XmlText $WorkingDir
  $escDesc = ConvertTo-XmlText $Description

  $xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Author>校园网自动登录</Author>
    <Description>$escDesc</Description>
    <URI>\$TaskName</URI>
  </RegistrationInfo>
  <Triggers>
    <EventTrigger>
      <Enabled>true</Enabled>
      <Subscription>$escSub</Subscription>
    </EventTrigger>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <Delay>PT15S</Delay>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>true</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT6M</ExecutionTimeLimit>
    <Priority>7</Priority>
    <RestartOnFailure>
      <Interval>PT1M</Interval>
      <Count>3</Count>
    </RestartOnFailure>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>$escNode</Command>
      <Arguments>$escArg</Arguments>
      <WorkingDirectory>$escWdir</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"@
  return $xml
}

function Show-Status {
  $t = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if (-not $t) {
    Write-Note "计划任务 $TaskName 尚未安装。"
    return $false
  }
  Write-Host "任务名 : $($t.TaskName)"
  Write-Host "状态   : $($t.State)"
  $info = Get-ScheduledTaskInfo -TaskName $TaskName -ErrorAction SilentlyContinue
  if ($info) {
    Write-Host "上次运行: $($info.LastRunTime)   结果代码: $($info.LastTaskResult)"
  }
  Write-Host '触发时机:'
  $ethernetTask = Get-ScheduledTask -TaskName $EthernetTaskName -TaskPath '\' -ErrorAction SilentlyContinue
  if ($ethernetTask) {
    Write-Host "  - 接入绑定的校园网以太网，任务状态 $($ethernetTask.State)"
  }
  foreach ($tr in $t.Triggers) {
    $cls = $tr.CimClass.CimClassName
    if ($cls -eq 'MSFT_TaskEventTrigger') {
      Write-Host '  - 电脑从休眠/睡眠唤醒时(系统日志 Kernel-Power 事件 107)'
    } elseif ($cls -eq 'MSFT_TaskLogonTrigger') {
      Write-Host '  - 每次登录 Windows 时(登录后 15 秒)'
    } else {
      Write-Host "  - $cls"
    }
  }
  Write-Host '执行内容:'
  foreach ($a in $t.Actions) {
    Write-Host "  - $($a.Execute)"
    Write-Host "    参数: $($a.Arguments)"
  }
  return $true
}

function Install-EthernetTask {
  $wired = @(Get-NetAdapter -Physical | Where-Object { $_.MediaType -eq '802.3' -and $_.Status -eq 'Up' })
  $campus = @(Get-NetConnectionProfile | Where-Object {
    $_.InterfaceIndex -in $wired.ifIndex -and $_.Name -match '^Cuit_WiFi(?: \d+)?$'
  })
  if ($campus.Count -ne 1) {
    throw '请接入要绑定的校园网网线，确保只有一张连接到 Cuit_WiFi 的有线网卡。'
  }

  $profile = $campus[0]
  $adapterId = ($wired | Where-Object ifIndex -eq $profile.InterfaceIndex).InterfaceGuid
  $channel = 'Microsoft-Windows-NetworkProfile/Operational'
  $findProfile = "*[System[EventID=10000] and EventData[Data[@Name='Name']='$($profile.Name)']]"
  $event = Get-WinEvent -LogName $channel -FilterXPath $findProfile -MaxEvents 1 -ErrorAction SilentlyContinue
  if (-not $event) { throw 'Windows 尚未记录这条有线网络的连接事件。' }
  $networkEvent = [xml]$event.ToXml()
  $profileId = ($networkEvent.Event.EventData.Data | Where-Object Name -eq 'Guid').InnerText
  $networkGuid = [guid]::Empty
  if (-not [guid]::TryParse($profileId, [ref]$networkGuid) -or $networkGuid -eq [guid]::Empty) {
    throw 'Windows 的网络事件缺少有效的配置文件标识。'
  }

  $node = Find-NodeExe
  if (-not $node -or -not (Test-Path -LiteralPath $LoginScript)) {
    throw '找不到 Node.js 或 auto-login.js。'
  }

  $matchConnect = "*[System[Provider[@Name='Microsoft-Windows-NetworkProfile'] and EventID=10000] and EventData[Data[@Name='Guid']='$profileId']]"
  $subscription = ConvertTo-XmlText ('<QueryList><Query Id="0" Path="{0}"><Select Path="{0}">{1}</Select></Query></QueryList>' -f $channel, $matchConnect)
  $guard = ('$adapter = Get-NetAdapter -Physical | Where-Object {{ [guid]$_.InterfaceGuid -eq [guid]''{0}'' -and $_.Status -eq ''Up'' }}; ' +
    'if ($adapter -and (Get-NetConnectionProfile -InterfaceIndex $adapter.InterfaceIndex -ErrorAction SilentlyContinue).Name -eq ''{1}'') {{ & ''{2}'' ''{3}''; exit $LASTEXITCODE }}') -f $adapterId, $profile.Name, $node.Replace("'", "''"), $LoginScript.Replace("'", "''")
  $arguments = ConvertTo-XmlText ('-NoProfile -NonInteractive -WindowStyle Hidden -Command "' + $guard + '"')
  $powershell = ConvertTo-XmlText (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe')
  $workingDir = ConvertTo-XmlText $Root
  $description = ConvertTo-XmlText "接入 $($profile.Name) 有线网络时自动登录校园网"
  $userSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value

  $xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>$description</Description>
    <URI>\$EthernetTaskName</URI>
  </RegistrationInfo>
  <Triggers>
    <EventTrigger>
      <Enabled>true</Enabled>
      <Subscription>$subscription</Subscription>
      <Delay>PT3S</Delay>
    </EventTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>$userSid</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT6M</ExecutionTimeLimit>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>$powershell</Command>
      <Arguments>$arguments</Arguments>
      <WorkingDirectory>$workingDir</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"@
  Register-ScheduledTask -TaskName $EthernetTaskName -TaskPath '\' -Xml $xml -Force | Out-Null
  Write-Good "接入 $($profile.InterfaceAlias) 上的 $($profile.Name) 时会自动登录。"
}

function Install-Task {
  Write-Step '安装:校园网唤醒自动登录'

  if (-not (Test-Path -LiteralPath $LoginScript)) {
    Write-Bad "找不到 auto-login.js(应该在:$LoginScript)"
    Write-Bad '请把压缩包完整解压后再运行,不要只复制本文件到别处。'
    $script:ExitCode = 1
    return
  }

  $node = Find-NodeExe
  if (-not $node) {
    Write-Bad '没有找到 Node.js,无法安装。'
    Write-Host '请先安装 Node.js LTS 版: https://nodejs.org  装完再次双击本安装程序即可。'
    $script:ExitCode = 1
    return
  }
  Write-Good "已找到 Node.js: $node"

  if (-not (Test-Path -LiteralPath $DepDir)) {
    Write-Note '缺少运行依赖(puppeteer-core),正在联网安装,大约 1 分钟……'
    $npm = Join-Path (Split-Path -Parent $node) 'npm.cmd'
    if (-not (Test-Path -LiteralPath $npm)) { $npm = 'npm.cmd' }
    Push-Location -LiteralPath $Root
    try {
      & $npm install --no-fund --no-audit | Out-Host
    } catch {
      Write-Bad "依赖安装出错:$($_.Exception.Message)"
    } finally {
      Pop-Location
    }
    if (-not (Test-Path -LiteralPath $DepDir)) {
      Write-Bad '依赖仍然缺失,安装中止。请检查网络后重试(或用手机热点完成一次安装)。'
      $script:ExitCode = 1
      return
    }
  }
  Write-Good '运行依赖完整。'

  if (-not (Test-Path -LiteralPath $ConfigFile)) {
    Write-Note '提醒:还没有保存账号密码。请先双击“一键登录.bat”填写一次,否则唤醒后无法自动登录。'
  }

  $xml = New-TaskXml -NodeExe $node -ScriptPath $LoginScript -WorkingDir $Root -Description $TaskDesc
  try {
    Register-ScheduledTask -TaskName $TaskName -Xml $xml -Force -ErrorAction Stop | Out-Null
  } catch {
    Write-Bad "注册计划任务失败:$($_.Exception.Message)"
    Write-Bad '如果提示“拒绝访问”,请务必以管理员身份运行“一键安装自动任务(管理员).bat”。'
    $script:ExitCode = 1
    return
  }

  Write-Good '安装成功!'
  Write-Host ''
  Show-Status | Out-Null
  Write-Host ''
  Write-Host '以后:电脑每次从休眠/睡眠唤醒、以及每次登录 Windows,都会自动登录校园网。'
  Write-Host '运行记录:同目录的 login-log.txt(失败时还会生成 login-screenshot.png、login-page.html)。'
  $script:ExitCode = 0
}

function Uninstall-Task {
  Write-Step '卸载:校园网唤醒自动登录'
  $tasks = @(Get-ScheduledTask -TaskName $EthernetTaskName,$TaskName -TaskPath '\' -ErrorAction SilentlyContinue)
  if (-not $tasks.Count) {
    Write-Note '没有找到校园网自动登录任务。'
    $script:ExitCode = 0
    return
  }
  try {
    foreach ($task in $tasks) {
      Unregister-ScheduledTask -InputObject $task -Confirm:$false -ErrorAction Stop
    }
  } catch {
    Write-Bad "卸载失败:$($_.Exception.Message)"
    Write-Bad '请确认是以管理员身份运行。'
    $script:ExitCode = 1
    return
  }
  Write-Good '已卸载校园网自动登录任务。'
  Write-Host '程序文件都还在,想恢复时再运行一次安装程序即可。'
  $script:ExitCode = 0
}

switch ($Action) {
  'install'   { Install-Task }
  'ethernet'  { Install-EthernetTask }
  'uninstall' { Uninstall-Task }
  'status'    { Show-Status | Out-Null; $script:ExitCode = 0 }
  'xml' {
    $node = Find-NodeExe
    if (-not $node) { $node = 'C:\Program Files\nodejs\node.exe' }
    New-TaskXml -NodeExe $node -ScriptPath $LoginScript -WorkingDir $Root -Description $TaskDesc
    $script:ExitCode = 0
  }
}

exit $script:ExitCode
