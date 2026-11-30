@echo off
chcp 65001 >nul
title 修改校园网账号密码
cd /d "%~dp0"

echo 修改账号 / 密码。直接回车表示这一项不修改,保持原来的值。
echo.
call "%~dp0一键登录.bat" setup
