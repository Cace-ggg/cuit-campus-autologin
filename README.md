# 成都信息工程大学校园网自动登录

适用于成都信息工程大学校园网（锐捷 SAM + CAS-SSO），提供**浏览器油猴脚本**与 **Windows 后台全自动脚本**两套方案，按自己需求任选其一（也可同时使用）。

## 几种方案怎么选？

| 方案 | 适合人群 | 能做什么 | 前置条件 |
| --- | --- | --- | --- |
| **方案一：Windows 便携版（最推荐）** | Windows 小白，不想装 Node.js、不想折腾命令行 | 解压双击即用，支持手动一键登录、开机登录自动连网、合盖休眠/睡眠唤醒自动连网、插网线自动连网 | Windows 10/11 + Chrome 或 Edge（免装 Node.js、免联网装依赖） |
| **方案二：浏览器油猴脚本** | 想最轻量，或使用 macOS / Linux | 打开校园网登录页后点击“一键登录”，或开启“打开页面自动登录”，自动填表、勾协议、选运营商并确认 | 只需浏览器安装篡改猴扩展 |
| **方案三：Windows 源码版** | 已有 Node.js 环境或想自行修改源码 | 与便携版功能完全一致 | Windows 10/11 + Node.js + Chrome 或 Edge |

---

## 方案一：Windows 便携版（小白首选，解压即用）

便携包已内置官方数字签名版 Node.js（`runtime\node.exe`）及打包好的单文件 `auto-login.js`，**无需安装 Node.js，也无需连手机热点跑 `npm install`**。

### 第 1 步：下载并解压便携包

1. 打开本仓库的 [Releases 发布页](https://github.com/Cace-ggg/cuit-campus-autologin/releases/latest)；
2. 下载 `cuit-campus-autologin-portable-win-x64-*.zip`；
3. 将压缩包**完整解压**到一个长期存放、不会随便移动或删除的文件夹（例如 `D:\cuit-campus-autologin`）。

> 请保持文件夹完整，**不要**只把单个 `.bat` 复制到桌面运行，也不要在安装计划任务后移动文件夹。

### 第 2 步：首次保存账号密码并测试登录

1. 双击文件夹里的 **`一键登录.bat`**；
2. 首次运行时按黑框提示输入你的 **学工号（账号）** 和 **密码**，回车后会自动保存到同目录的 `config.json` 并立即执行一次登录；
3. **如果你的运营商不是默认“电信”**：右键用记事本打开同目录自动生成的 `config.json`，把 `"provider": "电信"` 改成你的实际运营商（`"联通"`、`"移动"` 或 `"校园网"`）并保存。

> 以后想改账号或密码，直接双击 **`修改账号密码.bat`**（某一项直接回车表示保持原值不变）。

### 第 3 步：开启“开机 & 休眠/睡眠唤醒自动登录”

1. 双击 **`一键安装自动任务(管理员).bat`**，弹出系统管理员权限窗口时点 **是**；
2. 安装完成后会提示是否立刻测试，输入 `Y` 回车即可测试；
3. 注册任务 `Campus-AutoLogin-Resume`，以后电脑每次登录 Windows 15 秒后、或从休眠/睡眠唤醒时会自动后台静默连网。

### 第 4 步：开启“插入网线自动登录”（可选）

1. 先插好校园网有线网线，确认 Windows 已识别到有线网络 `Cuit_WiFi`；
2. 双击 **`一键安装插网线自动任务(管理员).bat`**，弹出权限窗口点 **是**；
3. 注册任务 `Campus-AutoLogin-Ethernet`，以后插上校园网网线约 3 秒后自动触发登录。

### 卸载全部自动登录任务

双击 **`卸载自动任务(管理员).bat`**，点 **是** 即可同时移除唤醒任务和插网线任务（不会删除程序文件，想恢复时再重新双击安装即可）。

---

## 方案二：浏览器油猴脚本（跨平台 / 最轻量）

### 第 1 步：安装浏览器脚本管理器

在 Chrome 或 Edge 扩展商店搜索并安装 **Tampermonkey（篡改猴）**（也兼容 ScriptCat 脚本猫、Violentmonkey 暴力猴）。

> Chrome 用户安装扩展后，建议在 `chrome://extensions/` → Tampermonkey → **详情** 中确认已启用 **允许运行用户脚本**（或开启浏览器开发者模式）。

### 第 2 步：安装本脚本（二选一）

- **方式 A（推荐，直接安装）**：点击打开 [cuit-campus-login.user.js](https://raw.githubusercontent.com/Cace-ggg/cuit-campus-autologin/main/cuit-campus-login.user.js)，篡改猴会自动弹出安装页面，点 **安装** 即可。
- **方式 B（手动粘贴）**：
  1. 在本仓库打开 `cuit-campus-login.user.js`，复制全部代码；
  2. 点击浏览器右上角篡改猴图标 → **添加新脚本**；
  3. 删除编辑器里原有的模板代码，粘贴刚复制的代码，按 `Ctrl + S` 保存。

### 第 3 步：首次配置与使用

1. 连接校园网并打开校园网登录页，页面右下角会出现 **一键登录** 和 `⚙` 两个按钮。
2. 点击 `⚙`（或点浏览器右上角篡改猴图标 → **设置账号密码与运营商**）：
   - 填写你的**账号**（学工号）与**密码**；
   - 在**运营商**下拉框中选择 `电信`、`联通`、`移动` 或 `校园网`；
   - 如希望以后打开登录页直接自动登录，打开 **打开页面自动登录** 开关；
   - 点击 **保存**。
3. 首次配置完成后：
   - 以后点右下角 **一键登录** 即可自动完成填表、勾选协议、登录并选择运营商；
   - 若开启了 **打开页面自动登录**，打开页面后脚本会自动等待输入框可输入、登录键可点击，随后全自动完成登录；
   - 所有配置仅保存在你本机浏览器的篡改猴本地存储中，不上传任何服务器。在公用电脑使用后，可在篡改猴菜单点 **清除已保存账号** 删除。

---

## 方案三：Windows 源码版（需要自行安装 Node.js）

适合已安装 Node.js 或想修改源码的用户；如果只想直接用，优先选择上面的**方案一：Windows 便携版**。

### 第 1 步：安装 Node.js

1. 打开 [Node.js 官网](https://nodejs.org/)，下载 **LTS（长期支持版）** 安装包（Windows 64-bit `.msi`）。
2. 双击安装包，全部保持默认选项，一路点击 **Next** 直到安装完成。
3. 验证是否安装成功：按 `Win + R`，输入 `cmd` 回车，运行下面两条指令，都能看到版本号（如 `v22.x.x`）即可：

```cmd
node -v
npm -v
```

> 浏览器要求：电脑有 Chrome 或 Windows 自带的 Edge 即可，脚本会自动查找。

### 第 2 步：下载本项目到本地固定目录

- **方式 A（小白推荐，无需安装 Git）**：
  1. 在本 GitHub 页面右上角点击绿色 **Code** 按钮 → **Download ZIP**；
  2. 把压缩包**完整解压**到一个长期存放、不会随便移动或删除的文件夹（例如 `D:\cuit-campus-autologin`）；
  3. **不要**把单独某个 `.bat` 复制到桌面运行，也不要在安装计划任务后移动这个文件夹。
- **方式 B（使用 Git 克隆）**：

```powershell
git clone https://github.com/Cace-ggg/cuit-campus-autologin.git
cd cuit-campus-autologin
```

### 第 3 步：首次安装依赖并保存账号密码

> 首次运行需要联网下载运行依赖 `puppeteer-core`（约 1 分钟）。如果此时校园网还没联网，**先连一下手机热点**完成这一步，装好依赖后以后不再需要外网。

1. 双击文件夹里的 **`一键登录.bat`**；
2. 首次运行时会自动执行 `npm install --no-fund --no-audit` 安装依赖；
3. 依赖装完后按黑框提示输入你的 **学工号（账号）** 和 **密码**，回车即可自动保存到同目录的 `config.json` 并尝试登录一次。
4. **如果你的运营商不是默认“电信”**：右键用记事本打开同目录新生成的 `config.json`，把 `"provider": "电信"` 改成你的实际运营商（如 `"联通"`、`"移动"`、`"校园网"`）并保存。

> 以后想改账号或密码，直接双击 **`修改账号密码.bat`**（某一项直接回车表示保持原值不变）。

### 第 4 步：安装“开机 & 休眠/睡眠唤醒自动登录”

1. 双击 **`一键安装自动任务(管理员).bat`**，弹出系统管理员权限窗口时点 **是**；
2. 安装成功后会询问是否立刻测试，输入 `Y` 回车即可马上测试一次；
3. 注册的 Windows 计划任务名为 `Campus-AutoLogin-Resume`，会在以下时机后台静默连网：
   - 每次登录 Windows 15 秒后；
   - 电脑合盖睡眠或休眠后重新唤醒时（监听系统日志 `Kernel-Power` 事件 107）。

### 第 5 步：安装“插入网线自动登录”（可选）

1. 先把校园网网线插到电脑上，确认 Windows 已识别到有线网络 `Cuit_WiFi`；
2. 双击 **`一键安装插网线自动任务(管理员).bat`**，弹出管理员权限窗口时点 **是**；
3. 脚本会自动绑定当前连接 `Cuit_WiFi` 的物理有线网卡，注册任务 `Campus-AutoLogin-Ethernet`，以后插上网线约 3 秒后自动触发登录。

### 卸载全部自动登录任务

双击 **`卸载自动任务(管理员).bat`**，点 **是** 即可同时移除唤醒任务（`Campus-AutoLogin-Resume`）与插网线任务（`Campus-AutoLogin-Ethernet`）。卸载只删除计划任务，不会删除脚本文件，想恢复时再重新双击安装即可。

---

## 常用命令行指令速查

如果不习惯双击 `.bat`，或需要排查问题、查看计划任务状态，可以在项目文件夹空白处右键 **在终端中打开**（或按住 `Shift` + 右键打开 PowerShell），执行以下指令：

### 依赖与登录指令

```powershell
# 手动安装运行依赖（puppeteer-core）
npm install --no-fund --no-audit

# 执行一次自动登录（等效于双击 一键登录.bat）
node auto-login.js
# 或
npm start

# 只修改账号和密码，不执行登录（等效于双击 修改账号密码.bat）
node auto-login.js --setup

# 调试模式：打开登录页后打印页面文本、表单输入框和按钮信息，并保存截图 login-screenshot.png
node auto-login.js --inspect
# 或
npm run inspect

# 临时指定其他门户地址执行登录
node auto-login.js --url=http://10.254.241.66/portal/entry/pc/authenticate
```

### 计划任务管理指令（需以管理员身份打开 PowerShell）

```powershell
# 安装开机 / 休眠唤醒自动登录任务
powershell -ExecutionPolicy Bypass -File ".\安装自动登录任务.ps1" -Action install

# 安装插入网线自动登录任务（需先插好校园网网线）
powershell -ExecutionPolicy Bypass -File ".\安装自动登录任务.ps1" -Action ethernet

# 查看当前已安装任务的状态、上次运行时间和结果代码
powershell -ExecutionPolicy Bypass -File ".\安装自动登录任务.ps1" -Action status

# 立即手动触发一次休眠唤醒任务测试
schtasks /Run /TN "Campus-AutoLogin-Resume"

# 卸载所有校园网自动登录计划任务
powershell -ExecutionPolicy Bypass -File ".\安装自动登录任务.ps1" -Action uninstall

# 仅打印计划任务 XML 定义（排查用）
powershell -ExecutionPolicy Bypass -File ".\安装自动登录任务.ps1" -Action xml
```

### 便携版构建与自动发版（维护者用）

```powershell
# 本地手动构建便携 ZIP 到 dist\ 目录
powershell -ExecutionPolicy Bypass -File ".\scripts\build-portable.ps1" -Version "v1.0.0"

# 推送版本标签触发 GitHub Actions 自动构建并发布 Release
git tag v1.0.1
git push origin v1.0.1
```

---

## `config.json` 配置项说明

首次运行后同目录会自动生成 `config.json`（参考 `config.example.json`），可用记事本修改：

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `username` | `""` | 校园网账号（学工号） |
| `password` | `""` | 校园网密码（仅保存在本机 `config.json`，请妥善保管） |
| `provider` | `"电信"` | 上网运营商，可改为 `"联通"`、`"移动"`、`"校园网"` |
| `portalUrl` | `http://10.254.241.66/...` | 校园网默认门户入口，一般无需修改 |
| `headless` | `true` | 是否后台无界面运行；改为 `false` 可弹出浏览器窗口观察自动登录全过程 |
| `timeoutMs` | `150000` | 单次登录最大等待时长（毫秒，默认 150 秒） |

> 也支持通过环境变量临时覆盖配置：`CAMPUS_USER`（账号）、`CAMPUS_PASS`（密码）、`CHROME_PATH`（当 Chrome/Edge 安装在非默认位置时，指定浏览器 `.exe` 完整路径）。

---

## 目录文件说明

| 文件名 | 用途 |
| --- | --- |
| `cuit-campus-login.user.js` | 浏览器油猴脚本版（Tampermonkey / ScriptCat 等） |
| `auto-login.js` | Windows 后台自动登录核心脚本 |
| `一键登录.bat` | 首次装依赖、录入账号密码及手动执行一次登录 |
| `修改账号密码.bat` | 单独修改 `config.json` 里的账号或密码 |
| `一键安装自动任务(管理员).bat` | 安装开机登录 + 休眠/睡眠唤醒自动登录计划任务 |
| `一键安装插网线自动任务(管理员).bat` | 绑定物理有线网卡，安装插入网线自动登录计划任务 |
| `卸载自动任务(管理员).bat` | 一键卸载全部自动登录计划任务 |
| `安装自动登录任务.ps1` | 计划任务安装、状态查看与卸载核心 PowerShell 脚本 |
| `config.example.json` | 配置文件结构示例（实际运行会生成本地 `config.json`） |
| `package.json` | Node.js 项目与依赖清单 |

---

## 常见问题排查

1. **双击 `.bat` 提示“未检测到 Node.js”**
   先去 [nodejs.org](https://nodejs.org/) 安装 LTS 版本；如果刚装完仍提示找不到，关闭所有黑框重新打开或重启电脑一次即可。
2. **首次安装依赖失败**
   校园网未登录前无法访问 npm 仓库，请先连接手机热点双击一次 `一键登录.bat`（或在终端执行 `npm install`），装完 `node_modules` 后即可切回校园网。
3. **安装插网线任务时报错“请接入要绑定的校园网网线……”**
   执行 `一键安装插网线自动任务(管理员).bat` 前，必须先插好校园网网线，并确认 Windows 右下角已识别出有线网络名称为 `Cuit_WiFi`（且不要同时插多张同名有线网卡）。
4. **移动了项目文件夹后自动登录失效**
   Windows 计划任务绑定了安装时的绝对路径；移动文件夹后重新双击一次安装 `.bat` 覆盖注册即可。
5. **后台登录失败怎么看原因？**
   - 先查看同目录自动生成的 `login-log.txt`（失败时还会保存 `login-screenshot.png` 和 `login-page.html`）；
   - 若想肉眼看整个过程（或页面弹出了验证码），把 `config.json` 里的 `"headless": true` 改成 `"headless": false`，保存后再双击 `一键登录.bat` 观察浏览器操作。
