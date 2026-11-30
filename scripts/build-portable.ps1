param(
  [string]$Version = 'dev',
  [string]$NodeExe = '',
  [string]$OutDir = ''
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
if (-not $OutDir) { $OutDir = Join-Path $RepoRoot 'dist' }

if (-not $NodeExe) {
  $cmd = Get-Command node.exe -ErrorAction Stop
  $NodeExe = $cmd.Source
}
if (-not (Test-Path -LiteralPath $NodeExe)) {
  throw "找不到 node.exe: $NodeExe"
}

$arch = (& $NodeExe -p "process.arch").Trim()
$nodeVer = (& $NodeExe -v).Trim()
if ($arch -ne 'x64') {
  throw "当前 node.exe 架构为 $arch，便携包需要 win-x64 的 node.exe。"
}

Write-Host "== 开始构建 Windows 便携版 ($Version, Node $nodeVer $arch) =="

$PackageName = if ($Version -and $Version -ne 'dev') {
  "cuit-campus-autologin-portable-win-x64-$Version"
} else {
  'cuit-campus-autologin-portable-win-x64'
}

$StageRoot = Join-Path $OutDir 'portable-stage'
$StageDir  = Join-Path $StageRoot $PackageName
$RuntimeDir = Join-Path $StageDir 'runtime'
$ZipPath   = Join-Path $OutDir "$PackageName.zip"

if (Test-Path -LiteralPath $StageRoot) { Remove-Item -LiteralPath $StageRoot -Recurse -Force }
if (Test-Path -LiteralPath $ZipPath)   { Remove-Item -LiteralPath $ZipPath -Force }
New-Item -ItemType Directory -Force -Path $RuntimeDir | Out-Null

# 1. 确保源码依赖已就绪，再用 esbuild 把 auto-login.js + puppeteer-core 打成单文件
if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot 'node_modules\puppeteer-core'))) {
  Write-Host '正在安装项目依赖以便打包……'
  Push-Location -LiteralPath $RepoRoot
  try {
    & npm ci --no-fund --no-audit
    if ($LASTEXITCODE -ne 0) { & npm install --no-fund --no-audit }
    if ($LASTEXITCODE -ne 0) { throw 'npm 安装依赖失败。' }
  } finally {
    Pop-Location
  }
}

$BundledJs = Join-Path $StageDir 'auto-login.js'
Write-Host '正在用 esbuild 打包单文件 auto-login.js ……'
Push-Location -LiteralPath $RepoRoot
try {
  & npx --yes esbuild@0.25.0 'auto-login.js' --bundle --platform=node --target=node22 --minify --outfile="$BundledJs"
  if ($LASTEXITCODE -ne 0) { throw 'esbuild 打包失败。' }
} finally {
  Pop-Location
}

# 2. 复制官方 node.exe 到 runtime\
Copy-Item -LiteralPath $NodeExe -Destination (Join-Path $RuntimeDir 'node.exe') -Force
& (Join-Path $RuntimeDir 'node.exe') --check $BundledJs
if ($LASTEXITCODE -ne 0) { throw '打包后的 auto-login.js 语法校验失败。' }

# 3. 生成便携版 一键登录.bat（UTF-8 无 BOM + CRLF，直接调用 runtime\node.exe）
$PortableBatLines = @(
  '@echo off'
  'chcp 65001 >nul'
  'title 校园网一键登录(便携版)'
  'cd /d "%~dp0"'
  ''
  'set "NODE_EXE=%~dp0runtime\node.exe"'
  'if not exist "auto-login.js" goto no_files'
  'if not exist "%NODE_EXE%" goto no_files'
  ''
  'if /i "%~1"=="setup" goto run_setup'
  'echo.'
  'echo 正在自动登录……登录成功会自动关闭浏览器,请稍候,大约 20 到 60 秒。'
  'echo.'
  '"%NODE_EXE%" "%~dp0auto-login.js"'
  'goto the_end'
  ''
  ':run_setup'
  '"%NODE_EXE%" "%~dp0auto-login.js" --setup'
  'goto the_end'
  ''
  ':no_files'
  'echo.'
  'echo [错误] 缺少 auto-login.js 或 runtime\node.exe。'
  'echo 请将便携压缩包完整解压后再运行,不要只复制单个文件到桌面。'
  'echo.'
  'pause'
  'exit /b 1'
  ''
  ':the_end'
  'echo.'
  'pause'
  'exit /b 0'
  ''
)
$Utf8NoBom = [System.Text.UTF8Encoding]::new($false)
$Utf8Bom   = [System.Text.UTF8Encoding]::new($true)
[System.IO.File]::WriteAllText((Join-Path $StageDir '一键登录.bat'), ($PortableBatLines -join "`r`n"), $Utf8NoBom)

# 4. 从源码版生成便携版 安装自动登录任务.ps1（UTF-8 带 BOM，兼容 Windows PowerShell 5.1）
$SrcPs1 = [System.IO.File]::ReadAllText((Join-Path $RepoRoot '安装自动登录任务.ps1'), [System.Text.Encoding]::UTF8)

$PortableFindNode = @'
function Find-NodeExe {
  $portableNode = Join-Path $Root 'runtime\node.exe'
  if (Test-Path -LiteralPath $portableNode) { return $portableNode }
  return $null
}
'@

$UpdatedPs1 = [regex]::Replace($SrcPs1, 'function Find-NodeExe \{[\s\S]*?\r?\n  return \$null\r?\n\}', $PortableFindNode, 1)
if ($UpdatedPs1 -eq $SrcPs1) { throw '替换 Find-NodeExe 失败，请检查 安装自动登录任务.ps1 结构。' }

$BeforeDep = $UpdatedPs1
$UpdatedPs1 = [regex]::Replace(
  $UpdatedPs1,
  'if \(-not \(Test-Path -LiteralPath \$DepDir\)\) \{[\s\S]*?Write-Good ''运行依赖完整。''',
  "Write-Good '内置运行环境与依赖完整。'",
  1
)
if ($UpdatedPs1 -eq $BeforeDep) { throw '移除便携版 npm 依赖安装段落失败，请检查 安装自动登录任务.ps1 结构。' }

$UpdatedPs1 = $UpdatedPs1.Replace(
  '没有找到 Node.js,无法安装。',
  '没有找到内置运行环境 runtime\node.exe,无法安装。'
).Replace(
  '请先安装 Node.js LTS 版: https://nodejs.org  装完再次双击本安装程序即可。',
  '请将便携压缩包完整解压后再运行,不要只复制单个文件到别处。'
)

$PortablePs1Path = Join-Path $StageDir '安装自动登录任务.ps1'
[System.IO.File]::WriteAllText($PortablePs1Path, $UpdatedPs1, $Utf8Bom)

# 5. 复制其余批处理与配套文件
$CopyFiles = @(
  '修改账号密码.bat',
  '一键安装自动任务(管理员).bat',
  '一键安装插网线自动任务(管理员).bat',
  '卸载自动任务(管理员).bat',
  'cuit-campus-login.user.js',
  'config.example.json',
  'LICENSE',
  'README.md'
)
foreach ($f in $CopyFiles) {
  Copy-Item -LiteralPath (Join-Path $RepoRoot $f) -Destination (Join-Path $StageDir $f) -Force
}

# 6. 校验便携版计划任务脚本在 Windows PowerShell 5.1 下可正常解析并指向 runtime\node.exe
$xmlOut = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $PortablePs1Path -Action xml) -join "`n"
if ($LASTEXITCODE -ne 0) { throw '便携版 安装自动登录任务.ps1 校验失败。' }
if ($xmlOut -notmatch [regex]::Escape((Join-Path $StageDir 'runtime\node.exe'))) {
  throw '便携版计划任务 XML 未指向内置 runtime\node.exe。'
}

# 7. 打包为 ZIP（Optimal 压缩）
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($StageRoot, $ZipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)

$zipSizeMb = [math]::Round((Get-Item -LiteralPath $ZipPath).Length / 1MB, 2)
$jsSizeMb  = [math]::Round((Get-Item -LiteralPath $BundledJs).Length / 1MB, 2)
Write-Host "== 便携版构建完成 =="
Write-Host "ZIP 路径 : $ZipPath ($zipSizeMb MB)"
Write-Host "单文件 JS: $jsSizeMb MB (已内置 puppeteer-core)"
Write-Host "内置 Node: $nodeVer ($arch)"
