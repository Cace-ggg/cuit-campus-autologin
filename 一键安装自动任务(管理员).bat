@echo off
chcp 65001 >nul
title 一键安装:校园网唤醒自动登录

net session >nul 2>&1
if %errorlevel% neq 0 (
  echo.
  echo 安装计划任务需要管理员权限,正在弹出授权窗口……
  echo 请在弹窗里点“是”。
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0安装自动登录任务.ps1" -Action install
if errorlevel 1 goto :fail

echo.
set /p TESTNOW=要不要现在立刻测试一次? 输入 Y 回车测试,直接回车跳过: 
if /i "%TESTNOW%"=="Y" (
  echo.
  echo 正在触发任务……
  schtasks /Run /TN "Campus-AutoLogin-Resume"
  echo 已触发。大约 1 分钟后,可打开同目录的 login-log.txt 查看结果。
)

echo.
echo 安装完成,可以关闭本窗口了。
pause
exit /b 0

:fail
echo.
echo [失败] 安装没有成功,请把上面的报错信息截图发给分享给你的人。
pause
exit /b 1

