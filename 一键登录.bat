@echo off
chcp 65001 >nul
title 校园网一键登录
cd /d "%~dp0"

if not exist "auto-login.js" goto no_js
where node >nul 2>nul
if errorlevel 1 goto no_node
if not exist "node_modules\puppeteer-core" goto install_deps
goto run

:install_deps
echo 首次运行,正在安装依赖。需要联网,大约 1 分钟,请稍候……
call npm install --no-fund --no-audit
if errorlevel 1 goto dep_fail
goto run

:run
if /i "%~1"=="setup" goto run_setup
echo.
echo 正在自动登录……登录成功会自动关闭浏览器,请稍候,大约 20 到 60 秒。
echo.
node auto-login.js
goto the_end

:run_setup
node auto-login.js --setup
goto the_end

:no_js
echo.
echo [错误] 没有找到 auto-login.js。
echo 请把压缩包完整解压后再运行,不要只把本文件复制到别处。
goto fail_end

:no_node
echo.
echo [错误] 未检测到 Node.js。
echo 请先安装 Node.js LTS 版: https://nodejs.org
echo 装好后重新双击本文件即可。
goto fail_end

:dep_fail
echo.
echo [错误] 依赖安装失败,请检查网络后重试,可以先连手机热点。
goto fail_end

:fail_end
echo.
pause
exit /b 1

:the_end
echo.
pause
exit /b 0

