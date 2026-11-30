@echo off
chcp 65001 >nul
title 一键安装:校园网插网线自动登录

net session >nul 2>&1
if %errorlevel% neq 0 (
  echo.
  echo 安装计划任务需要管理员权限,正在弹出授权窗口……
  echo 请在弹窗里点“是”。
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0安装自动登录任务.ps1" -Action ethernet
if errorlevel 1 goto :fail

echo.
echo 安装完成,以后插上校园网网线将自动登录。
pause
exit /b 0

:fail
echo.
echo [失败] 安装未完成,请确认已插好校园网网线并先完成一次依赖安装后重试。
pause
exit /b 1
