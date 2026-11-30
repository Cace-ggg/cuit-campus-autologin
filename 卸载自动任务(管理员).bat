@echo off
chcp 65001 >nul
title 卸载:校园网唤醒自动登录

net session >nul 2>&1
if %errorlevel% neq 0 (
  echo.
  echo 卸载计划任务需要管理员权限,正在弹出授权窗口……
  echo 请在弹窗里点“是”。
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0安装自动登录任务.ps1" -Action uninstall
echo.
pause
exit /b 0

