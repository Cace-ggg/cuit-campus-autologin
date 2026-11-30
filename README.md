# 成都信息工程大学校园网自动登录

适用于成都信息工程大学校园网（锐捷 SAM + CAS-SSO），包含两套方案：

- **Windows 后台全自动版**：基于 Node.js + `puppeteer-core` 调用本机 Chrome/Edge，支持手动一键登录、开机登录自动连网、休眠/睡眠唤醒自动连网、插入校园网网线自动连网。
- **浏览器油猴脚本版**（`cuit-campus-login.user.js`）：适用于 Tampermonkey / Violentmonkey / ScriptCat，支持登录页一键登录及可选“打开页面自动登录”。

## 环境要求（Windows 后台版）

- Windows 10 / 11
- 已安装 Chrome 或 Edge 浏览器
- 已安装 [Node.js LTS](https://nodejs.org/)

## 快速使用（Windows 后台版）

### 1. 首次配置与一键登录

1. 克隆或下载本项目到本地固定目录（安装计划任务后请勿移动该目录）。
2. 双击运行 `一键登录.bat`。首次运行会自动安装 `puppeteer-core` 依赖，并提示输入学工号和密码，保存在本机同目录的 `config.json` 中。
3. 后续修改账号或密码可双击 `修改账号密码.bat`；切换运营商出口（默认 `电信`）可直接编辑 `config.json` 中的 `provider` 字段。

### 2. 安装休眠/睡眠唤醒与开机自动登录

双击运行 `一键安装自动任务(管理员).bat`，按提示授予管理员权限即可注册计划任务 `Campus-AutoLogin-Resume`：

- 电脑从休眠/睡眠唤醒时触发（系统日志 `Kernel-Power` 事件 107）
- 登录 Windows 15 秒后触发

### 3. 安装插入网线自动登录

先插上校园网有线网线，双击运行 `一键安装插网线自动任务(管理员).bat` 按提示授予管理员权限即可（也可以管理员身份运行 PowerShell 执行 `powershell -ExecutionPolicy Bypass -File ".\安装自动登录任务.ps1" -Action ethernet`）。

该操作会绑定当前连接 `Cuit_WiFi` 的物理有线网卡，注册计划任务 `Campus-AutoLogin-Ethernet`，后续插上网线自动完成登录。

### 4. 查看状态与卸载

- **查看计划任务状态**：
  ```powershell
  powershell -ExecutionPolicy Bypass -File ".\安装自动登录任务.ps1" -Action status
  ```
- **卸载全部自动登录任务**：双击 `卸载自动任务(管理员).bat`（会同时移除唤醒任务和有线网络任务）。

## 浏览器油猴脚本版

将 `cuit-campus-login.user.js` 导入 Tampermonkey / Violentmonkey / ScriptCat 后，打开校园网登录页右下角会出现 **一键登录** 与 `⚙` 设置按钮：

- 首次点击 `⚙` 或 **一键登录** 配置学工号、密码和运营商（`电信` / `联通` / `移动` / `校园网`），数据仅存于浏览器本地油猴存储。
- 可在设置面板中按需开启 **打开页面自动登录**，脚本会等待输入框可输入且登录键可点击后自动完成登录与运营商选择。

## 排查日志

Windows 后台版每次运行都会在同目录写入 `login-log.txt`；若登录失败还会生成 `login-screenshot.png` 与 `login-page.html` 便于定位页面变化。
