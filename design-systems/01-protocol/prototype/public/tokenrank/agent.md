# T Salon TokenRank — AI 助手协助接入说明（Agent Onboarding Guide）

本文档供 AI 编程助手（Antigravity、Claude Code、Codex、Cursor、OpenClaw、WorkBuddy、Windsurf、Trae 等）在**获得用户明确请求与同意**的前提下，帮助非技术背景用户查看本地 AI Token 消耗或加入 [T Salon TokenRank 排行榜](https://www.tsalon.tech/tokenrank/)。

## 安全与隐私原则（执行前请向用户透明说明）

1. **开源可审计，拒绝黑盒管道执行**：本指南不要求使用 `curl | bash` 或 `irm | iex`。请先将两个明文可读的 Node.js ESM 脚本下载到 `~/.tsalon/`，你和用户均可在运行前直接审阅源码。
2. **只读聚合计数，绝不触碰隐私**：脚本仅汇总本地 AI 工具（Codex、Claude Code、Antigravity、Cursor、Cherry Studio、WorkBuddy 等）的聚合 Token 计数与模型 ID，**永远不读取或上传源代码、文件路径、对话 Prompt、环境变量或密钥**。
3. **先本地体检，经确认再上榜**：默认先运行只读的 `--dry-run`（零联网上传）；**只有在用户明确同意上榜并提供展示昵称后**，才执行同步上传。
4. **凭证不进对话上下文**：使用 `--join --name="昵称"` 时，上传凭证由脚本直接保存在本机 `~/.tsalon/credentials.json`（权限 `0600`），**不会打印到终端或进入对话记录**。
5. **不偷装后台任务**：默认均为单次运行、跑完即退出。除非用户主动要求每天自动同步，否则不要注册任何定时任务或开机启动项。

---

## 标准协助流程（共 3 步）

### 第 1 步：下载可读脚本到 `~/.tsalon/`（支持 macOS / Linux / Windows）

确认本机已安装 Node.js 18+（推荐 Node 22.5+，内置 SQLite 无需额外依赖），然后将以下两个文件下载到用户主目录下的 `.tsalon` 文件夹：

- `https://www.tsalon.tech/scripts/codex-ledger.mjs` → `~/.tsalon/codex-ledger.mjs`
- `https://www.tsalon.tech/scripts/agent.mjs` → `~/.tsalon/agent.mjs`

**macOS / Linux 示例：**
```bash
mkdir -p "$HOME/.tsalon" && \
curl -fsSL "https://www.tsalon.tech/scripts/codex-ledger.mjs" -o "$HOME/.tsalon/codex-ledger.mjs" && \
curl -fsSL "https://www.tsalon.tech/scripts/agent.mjs" -o "$HOME/.tsalon/agent.mjs"
```

**Windows (PowerShell) 示例：**
```powershell
$d = Join-Path $env:USERPROFILE ".tsalon"; New-Item -ItemType Directory -Path $d -Force | Out-Null
Invoke-WebRequest -Uri "https://www.tsalon.tech/scripts/codex-ledger.mjs" -OutFile (Join-Path $d "codex-ledger.mjs") -UseBasicParsing
Invoke-WebRequest -Uri "https://www.tsalon.tech/scripts/agent.mjs" -OutFile (Join-Path $d "agent.mjs") -UseBasicParsing
```

*(可选：如果 `node -v` 低于 `v22.5.0`，可顺手把 `sql-wasm.cjs` 和 `sql-wasm.wasm` 也下载到同一目录，用于读取 Cursor / Antigravity 的 SQLite 文件。)*

---

### 第 2 步：运行纯本地消费小票体检（零上传）

运行以下跨平台命令（macOS / Linux / Windows 通用）：

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --dry-run
```
*(Windows PowerShell 下将 `$HOME` 替换为 `$env:USERPROFILE`)*

**请用通俗易懂的中文向用户汇报体检结果**（不要直接把整屏终端日志甩给小白用户），包含：
- 最近 7 天总 Token 消耗、不含缓存净量、缓存命中率、活跃天数和主力工具；
- 历史累计扫描总量与已识别的工具列表；
- 明确告知：“以上全部在本机完成，目前还没有上传任何数据。”
- 如果你当前运行在受限沙盒环境（例如无法读取 `~/.gemini`、`~/.claude` 或 `~/Library/Application Support` 等目录），请顺手提醒用户哪些工具目录受沙盒权限限制可能未被扫到，用户可允许在非沙盒下运行该只读命令获取全工具完整统计。

---

### 第 3 步：征得用户确认后，免登录上榜或更新排名

如果用户此前尚未明确授权上榜，请友好询问：
> 「要不要把这次的聚合用量同步到 T Salon 排行榜？想在榜单上显示什么昵称（2–24 字）？」

当用户明确同意并提供昵称（例如 `阿明`）后，执行单次同步命令：

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --join --name="阿明"
```

- 首次运行会自动创建免登录访客档案，并把上传凭证私密保存到 `~/.tsalon/credentials.json`（不回显到终端）。
- 以后用户再说“帮我更新一下 TokenRank”时，直接运行以下命令复用原身份（不会重复建号）：

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --sync
```

同步完成后，请把终端返回的 **个人数据看板链接**（`https://www.tsalon.tech/tokenrank/user/<userId>/`）和 **排行榜链接**（`https://www.tsalon.tech/tokenrank/`）发给用户，并提醒：
- 如以后想在多台电脑合并数据或绑定 GitHub 头像，可随时访问 `https://www.tsalon.tech/tokenrank/connect/`。
- 查看公开统计口径：`https://www.tsalon.tech/tokenrank/methodology/`。
- 查看聚合开放数据接口：`https://www.tsalon.tech/tokenrank/stats.json`。
