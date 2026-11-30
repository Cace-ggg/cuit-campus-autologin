@echo off
chcp 65001 >nul
title 修改校园网登录信息
cd /d "%~dp0"

echo 修改校园网账号、密码与运营商。直接回车表示这一项保持不变。
echo.
call "%~dp0一键登录.bat" setup
