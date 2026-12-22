# T Salon TokenRank — AI 助手协助接入说明（Agent Onboarding Guide）

本文档供 AI 编程助手（Antigravity、Claude Code、Codex、Cursor、OpenClaw、WorkBuddy、Windsurf、Trae 等）在**获得用户明确请求与同意**的前提下，用最顺滑的对话体验帮助非技术背景用户查看本地 AI Token 消耗并加入 [T Salon TokenRank 排行榜](https://www.tsalon.tech/tokenrank/)。

## 安全与隐私原则（执行前与汇报时保持透明）

1. **明文可读脚本，拒绝 `curl | bash` / `irm | iex`**：请先下载两个明文 Node.js ESM 文件（`codex-ledger.mjs` 和 `agent.mjs`），你和用户均可在运行前直接审阅源码。
2. **只读聚合计数，绝不触碰隐私**：脚本仅汇总本地 AI 工具（Codex、Claude Code、Antigravity、Cursor、Cherry Studio、WorkBuddy 等）的聚合 Token 计数与模型 ID，**永远不读取或上传源代码、文件路径、对话 Prompt、环境变量或密钥**。
3. **先本地体检，再引导确认上榜**：第 1 轮先运行只读的 `--dry-run`（零联网上传）；**只有在用户明确回复确认/提供昵称后**，才执行同步上传。
4. **凭证不进对话上下文**：使用 `--join --name="昵称"` 时，上传凭证由脚本直接保存在本机 `~/.tsalon/credentials.json`（权限 `0600`），**不会打印到终端或进入对话记录**。
5. **不偷装后台任务**：默认均为单次运行、跑完即退出。除非用户主动要求每天自动同步，否则不要注册任何定时任务或开机启动项。

---

## 标准协助流程（共 3 步）

### 第 1 步：下载可读脚本到 `~/.tsalon/`（支持 macOS / Linux / Windows）

确认本机有 Node.js 18+（推荐 Node 22.5+，内置 SQLite），将以下两个可读文件下载到 `~/.tsalon/`（如果沙盒限制写入 `~/.tsalon/`，只读体检阶段也可先下到当前临时目录）：

- `https://www.tsalon.tech/scripts/codex-ledger.mjs` → `~/.tsalon/codex-ledger.mjs`
- `https://www.tsalon.tech/scripts/agent.mjs` → `~/.tsalon/agent.mjs`

**macOS / Linux：**
```bash
mkdir -p "$HOME/.tsalon" && \
curl -fsSL "https://www.tsalon.tech/scripts/codex-ledger.mjs" -o "$HOME/.tsalon/codex-ledger.mjs" && \
curl -fsSL "https://www.tsalon.tech/scripts/agent.mjs" -o "$HOME/.tsalon/agent.mjs"
```

**Windows (PowerShell)：**
```powershell
$d = Join-Path $env:USERPROFILE ".tsalon"; New-Item -ItemType Directory -Path $d -Force | Out-Null
Invoke-WebRequest -Uri "https://www.tsalon.tech/scripts/codex-ledger.mjs" -OutFile (Join-Path $d "codex-ledger.mjs") -UseBasicParsing
Invoke-WebRequest -Uri "https://www.tsalon.tech/scripts/agent.mjs" -OutFile (Join-Path $d "agent.mjs") -UseBasicParsing
```

*(如果 `node -v` 低于 `v22.5.0`，可顺手把同目录下的 `sql-wasm.cjs` 和 `sql-wasm.wasm` 也下到一起。)*

---

### 第 2 步：运行纯本地消费小票体检，并主动引导用户回复昵称

运行跨平台只读命令（macOS / Linux / Windows 通用）：

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --dry-run
```
*(Windows PowerShell 将 `$HOME` 替换为 `$env:USERPROFILE`)*

**请用简洁、有温度、小白一眼看懂的中文回复用户**（不要甩整屏英文日志）：
1. 用简明小票列出：**最近 7 天总用量**、**不含缓存净量**、**缓存读占比**、**活跃天数**、**主力工具**，以及**历史累计总量**。
2. 用 1–2 句人话解读（例如缓存复用高说明实际花费远低于表面数字）。
3. 如果当前处于受限沙盒环境导致部分工具目录（如 `~/.gemini`、`~/.claude` 或 `~/Library/Application Support`）无权读取，请用 1 句话如实提醒用户“有部分目录受沙盒限制未扫到，确认上榜时我会申请完整只读权限把所有工具扫全”。
4. **明确告知隐私状态**：目前纯本地计算，**尚未上传任何数据**。
5. **关键体验——在回复结尾主动、自然地引导下一步**（不要冷冰冰丢一句“自己决定”）：
   - 如果体检输出显示 `TokenRank Profile: Not joined yet`，请在结尾直接引导用户回复一个昵称即可上榜，例如：
     > 🏆 **想把这份战绩放上 T Salon 排行榜吗？**（免注册、不用登 GitHub、5 秒搞定、不装后台任务）
     > 👉 **直接回复你想在榜单展示的昵称**（2–24 个字，比如回：`阿明` 或 `Alex`），我就帮你一键上榜并生成你的专属个人战报页！
     > *(如果暂时不想上榜，回复「先不上」即可。)*
   - 如果体检输出显示 `TokenRank Profile: <已有昵称>`，请在结尾直接引导刷新：
     > 🔄 检测到你之前已经用昵称「`<已有昵称>`」上过榜——**直接回复「更新排名」**，我就帮你把最新 7 天数据同步刷新到排行榜！

---

### 第 3 步：用户回复昵称（或确认更新）后，一键免登录上榜并交付战报

只要用户在下一条消息里给出了昵称（例如只回了一句 `阿明` 或 `叫阿明，上榜吧`），立即执行单次同步（若前一步有目录被沙盒拦截，请先申请非沙盒执行权限以扫全所有工具）：

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --join --name="阿明"
```

- 首次运行会自动完成免登录注册并把上传凭证私密存到 `~/.tsalon/credentials.json`（不回显到终端）。
- 老用户回复“更新排名”时，直接执行复用命令：

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --sync
```

**同步成功后，请立刻给用户一个有仪式感的收尾回复，并顺手引导可选开启「每天自动更新」**：
1. 恭喜上榜，并把终端返回的 **个人专属数据看板链接**（`https://www.tsalon.tech/tokenrank/user/<userId>/`）和 **T Salon 全站排行榜链接**（`https://www.tsalon.tech/tokenrank/`，含开发者榜 / 工具榜 / 模型榜与海报分享）直接展示给用户。
2. 紧接着用 2 句话自然地询问是否要开启每日自动刷新：
   > ⏰ **要顺手开启「每天 09:17 自动帮你刷新排名」吗？**
   > 这样你的近 7 天战绩和连续活跃天数每天都会自动保鲜——**没写代码时不联网，随时回一句「关闭自动同步」就能一键关闭**。
   > 👉 **直接回复「开启自动同步」**我就帮你配好！（想以后手动更新回复「不用」就行，随时对我说「更新一下 TokenRank」即可。）

---

### 第 4 步：用户回复「开启自动同步」时，一键配置每日自动刷新（纯本地读取凭证，不暴露 Token）

**只有在用户明确回复同意开启自动同步后**，下载可读的定时任务安装脚本到 `~/.tsalon/` 并执行一次注册（不重复扫描，1 秒完成，自动复用 `~/.tsalon/credentials.json`，**无需在命令里传 Token**）：

**macOS / Linux：**
```bash
curl -fsSL "https://www.tsalon.tech/scripts/token-agent.sh?v=9" -o "$HOME/.tsalon/token-agent.sh" && \
bash "$HOME/.tsalon/token-agent.sh" --install --register-only
```

**Windows (PowerShell)：**
```powershell
$p = Join-Path $env:USERPROFILE ".tsalon\token-agent.ps1"
Invoke-WebRequest -Uri "https://www.tsalon.tech/scripts/token-agent.ps1?v=9" -OutFile $p -UseBasicParsing
powershell -NoProfile -ExecutionPolicy Bypass -File $p -install -registerOnly
```

配置完成后告知用户：“✅ 已开启每天 09:17 + 开机自动静默同步！以后随时想取消，对我说一句「关闭 TokenRank 自动同步」就行。”

**如果用户以后说「关闭 TokenRank 自动同步」**，立即运行对应卸载命令：
- macOS / Linux：`bash "$HOME/.tsalon/token-agent.sh" --uninstall`
- Windows (PowerShell)：`powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.tsalon\token-agent.ps1" -uninstall`

*(如需绑定 GitHub 头像或多台电脑合并统计，可随时引导用户访问 `https://www.tsalon.tech/tokenrank/connect/`。)*
