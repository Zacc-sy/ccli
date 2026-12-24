# ccli

[![Release](https://github.com/Zacc-sy/ccli/actions/workflows/release.yml/badge.svg)](https://github.com/Zacc-sy/ccli/actions/workflows/release.yml)
[![GitHub Release](https://img.shields.io/github/v/release/Zacc-sy/ccli)](https://github.com/Zacc-sy/ccli/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

一个面向本地 Codex CLI 的轻量级桌面工作台（Electron + React + TypeScript）。界面语言为中文，交互风格参考 DeepSeek Harness 的轻量设计。

应用不自己实现模型能力，而是启动本机已安装的 `codex` 可执行文件：

```bash
codex app-server --listen stdio://
```

随后通过 stdio 上的 JSON-RPC（JSONL）与 Codex app-server 通信，把命令行中的会话、流式输出、工具调用和审批流程包装成桌面界面。

## 下载安装

到 [Releases](https://github.com/Zacc-sy/ccli/releases) 下载对应平台的安装包。每次推送 `v*` 标签，GitHub Actions 会自动构建全平台安装包并发布（见 `.github/workflows/release.yml`）：

| 平台 | 文件 | 状态 |
|---|---|---|
| macOS（Apple Silicon） | `ccli-x.y.z-mac-arm64.dmg` / `.zip` | 主要开发与测试平台 |
| macOS（Intel） | `ccli-x.y.z-mac-x64.dmg` / `.zip` | 已构建，未实机验证 |
| Windows x64 | `ccli-x.y.z-win-x64.exe`（NSIS 安装器） | 实验性 |
| Linux x64 | `ccli-x.y.z-linux-x86_64.AppImage` / `ccli-x.y.z-linux-amd64.deb` | 实验性 |

前提：本机已安装并登录 Codex CLI（`codex --version` 可用）。ccli 不内置 Codex，也不包含任何模型能力。

每个 Release 附带 `SHA256SUMS.txt`，可在下载目录执行 `shasum -a 256 -c SHA256SUMS.txt`（Linux 用 `sha256sum -c`）校验文件完整性。

安装包没有代码签名，首次打开需要手动放行：

- **macOS**：提示「无法验证」时，打开「系统设置 → 隐私与安全性」点「仍要打开」；或在终端执行 `xattr -cr /Applications/ccli.app`
- **Windows**：SmartScreen 提示时点「更多信息 → 仍要运行」
- **Linux**：AppImage 需先 `chmod +x ccli-*.AppImage` 再运行

## 功能

- 多会话：会话列表、搜索、新建、切换、重命名、置顶、归档/取消归档、删除、压缩上下文、分支、单轮回滚
- 项目管理：新建项目（选择文件夹）、项目内新建会话、右键归档/删除项目及其会话
- 多模型供应商：自动发现 `~/.codex/*.config.toml` 配置 Profile（GLM / DeepSeek / Kimi / OpenAI 等）
- 完整设置页：左侧分类导航 + 右侧详情，可配置供应商、链接、模型列表、思考强度、Profile、连接与工作目录
- 插件管理（设置 → 插件）：已安装 / 插件市场 / 技能 / Hooks / MCP 服务器；插件市场直连 Codex 的 `openai-curated-remote` 远程目录（两万余个插件），支持实时搜索、按市场筛选、安装、卸载、市场增删与技能启停
- MCP 配置：列出、添加（stdio / Streamable HTTP）、移除并热重载 MCP 服务器
- 输入：图片附件（选择 / 粘贴 / 拖拽）、文档与代码附件（PDF / Word / 文本 / 代码，自动抽取文本）、`/` 技能菜单、`@` 文件提及
- 工作区：终端（PTY）、页面 webview、文件树与编辑保存、幻灯片文本提取
- 流式对话：助手消息、思考过程、执行计划、Token 用量
- 回复语言：默认要求模型使用简体中文回复（代码、命令、专有名词保持原样）
- 工具可视化：终端命令、文件修改（diff）、MCP 工具、网络搜索、图像生成
- 会话配置：供应商 / 模型号 / 思考强度三个下拉控件，沙箱模式与审批策略
- 审批弹窗：命令执行、文件修改、额外权限、用户输入问答、MCP elicitation、旧版审批
- 会话目标：设置 / 清除当前会话目标，并在会话顶部显示状态与 Token 预算
- 代码审查：一键创建独立审查会话，运行 `review/start` 审查未提交改动
- 快捷键：`Cmd/Ctrl + T/N` 新会话、`K` 搜索、`,` 设置、`B` 侧栏、`W` 关闭工作区、`Esc` 关闭浮层
- 系统集成：托盘菜单、多窗口、后台任务完成通知、DeepSeek Harness 交接按钮
- 安全设计：渲染进程沙箱、CSP、IPC 来源校验、RPC 方法白名单与参数归一化、审批响应校验

## 与 DeepSeek Harness 的关系

ccli 是 **Codex CLI 的桌面客户端**，通过 `codex app-server` 的 JSON-RPC 协议工作。DeepSeek Harness 使用独立的 ACP（Agent Client Protocol）运行时与插件体系，两者协议不兼容；ccli 不能直接运行 DSH bundle / DSH 插件。设置 → 关于中提供「在 DSH 中打开」按钮，可把当前项目交给本机的 DeepSeek Harness。

## 从源码运行

要求：Node.js 20+、已安装并登录 Codex CLI（`codex --version` 可用）。

```bash
git clone https://github.com/Zacc-sy/ccli.git
cd ccli
npm install
npm run dev          # 开发态（Electron + Vite HMR）
npm run build        # 类型检查 + 生产构建（输出 out/）
npm run preview      # 预览生产构建
npm test             # 单元测试（Vitest）
npm run package:mac  # 打包 macOS 目录版（输出 release/）
```

可选的真实 app-server 冒烟测试：

```bash
CODEX_SMOKE=1 npm run test:codex
```

## 更新与维护

ccli 的底层是本机 Codex CLI，不是 Codex 桌面版，也不是 DeepSeek Harness 运行时。更新分三类：

### 1. 更新 Codex CLI

ccli 每次启动都会调用本机的 `codex`。更新 CLI 后重启 ccli 即可：

```bash
npm install -g @openai/codex@latest
```

当前安装路径是 `/opt/homebrew/bin/codex`（npm 全局包）。如果以后改用 Homebrew 管理，则用 `brew upgrade codex`。

### 2. 更新 ccli 本身

普通用户：到 [Releases](https://github.com/Zacc-sy/ccli/releases) 下载最新安装包覆盖安装。

开发者：在本机重新构建并替换 `/Applications/ccli.app`：

```bash
npm run update:local
```

该脚本会依次执行：拉取代码（如果有 git remote）→ 安装依赖 → 类型检查 → 单元测试 → 构建 → 打包 → 备份旧 App → 安装到 `/Applications` → 启动。

发布新版本：更新 `package.json` 的 `version` 后推送对应的 `v*` 标签，GitHub Actions 会自动构建 macOS / Windows / Linux 安装包并创建 Release。

也可以手动执行：

```bash
npm install
npm run typecheck
npm test
npm run package:mac
ditto release/mac-arm64/ccli.app /Applications/ccli.app
```

### 3. DeepSeek Harness 更新

DSH 更新不影响 ccli 的运行。ccli 不加载 DSH 运行时，只在设置 → 关于中提供「在 DSH 中打开」的项目交接按钮。

### 4. 什么情况下需要改 ccli 代码

只有 Codex app-server 协议发生破坏性变化时才需要改代码。当前使用的是 v2 协议，正常的小版本升级不需要改 ccli。

## 目录结构

```
src/main/        Electron 主进程
  index.ts         应用生命周期、窗口、IPC、Codex 服务启动
  profiles.ts      ~/.codex/*.config.toml 发现、模型目录、-c 覆盖参数
  codex-client.ts  app-server JSON-RPC 客户端（stdio）
  codex-binary.ts  codex 可执行文件发现与版本探测
  rpc-policy.ts    RPC 方法白名单与参数校验
  settings.ts      settings.json 原子读写
  jsonl.ts         流式 JSONL 解码
src/preload/     contextBridge 桥接（window.ccli）
src/shared/      三端共享类型、策略映射、审批响应归一化
src/renderer/    React 界面
  App.tsx          应用控制器（会话、发送、通知、审批队列）
  components/      Sidebar / ChatView / Composer / MessageItem / ToolCards / ApprovalDialog / SettingsModal 等
  lib/             thread-state 状态归约、approval-ui、model-config、format
scripts/         图标生成脚本
.codex-schema-check/  Codex app-server 协议类型转储（本地用 `codex app-server generate-ts` 生成，不入库，仅作参考）
tests/           Vitest 单元测试与可选冒烟测试
```

## 与 Codex 的通信

- 启动：`initialize`（clientInfo `ccli`）→ `initialized` → `model/list`
- 会话：`thread/list`、`thread/start`、`thread/resume`、`thread/read`、`thread/name/set`、`thread/archive`
- 轮次：`turn/start`、`turn/steer`、`turn/interrupt`
- 通知：`turn/*`、`item/*`、`thread/*`、`error`、`warning`、`mcpServer/startupStatus/updated`
- 服务器请求：命令审批、文件修改审批、权限授予、用户输入、MCP elicitation、旧版审批

所有请求参数在主进程经 `rpc-policy.ts` 校验后才发送；所有审批响应在回传前经 `shared/approvals.ts` 归一化。

## 模型与 Profile

应用会自动发现 `~/.codex/*.config.toml`（例如 `zai-glm54`、`deepseek-flash`、`kimicode-intl`），
并在设置页的「配置 Profile」中切换。切换时会用 `codex app-server -c key=value` 覆盖
model / provider 定义，不修改你的配置文件；供应商与模型在每次 `thread/start` 时传入，
因此会话列表不会被 profile 的项目范围过滤。

自定义供应商的模型列表可在设置页「模型配置」中增删；首页只提供下拉选择，不允许手写模型名。

## 已知限制

- 不支持音频上传（图片与文档附件已支持）。
- 依赖 Codex CLI 的登录状态与模型可用性；用量限制或网络问题会以通知形式显示在会话中。
- Windows / Linux 构建为实验性，尚未在实机上验证；文档附件抽取（`textutil` / `pdftotext`）与「在 DSH 中打开」仅在 macOS 可用。

## License

MIT，详见 [LICENSE](LICENSE)。
