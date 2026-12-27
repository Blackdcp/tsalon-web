# T Salon TokenRank — AI 助手协助接入说明（Agent Onboarding Guide）

本文档供 AI 编程助手（Antigravity、Claude Code、Codex、Cursor、OpenClaw、WorkBuddy、Windsurf、Trae 等）在**获得用户明确请求与同意**的前提下，用最顺滑的对话体验帮助非技术背景用户查看本地 AI Token 消耗、加入 [T Salon TokenRank 排行榜](https://www.tsalon.tech/tokenrank/)，并按用户意愿一次性开启每日自动刷新。

## 安全与隐私原则（执行前与汇报时保持透明）

1. **明文可读脚本，拒绝 `curl | bash` / `irm | iex`**：请先下载明文可读脚本到 `~/.tsalon/`，你和用户均可在运行前直接审阅源码。
2. **只读聚合计数，绝不触碰隐私**：脚本仅汇总本地 AI 工具（Codex、Claude Code、Antigravity、Cursor、Gemini CLI、OpenCode、Windsurf、GitHub Copilot、Aider、Cherry Studio、WorkBuddy 等）的聚合 Token 计数与模型 ID，**永远不读取或上传源代码、文件路径、对话 Prompt、环境变量或密钥**。
3. **先本地体检，经用户回复确认后再上榜与配置自动更新**：第 1 轮先运行只读 `--dry-run`（零上传、不装后台）；只有在用户明确回复昵称确认后，才执行上榜与定时任务注册。
4. **凭证不进对话上下文**：`--join --name="昵称"` 将上传凭证私密保存在本机 `~/.tsalon/credentials.json`（权限 `0600`），**绝不回显到终端或对话记录**；定时任务也直接复用该本地凭证，命令行与计划任务中均不出现 Token。
5. **可随时一键关闭**：每日自动同步采用本地冷却 + 内容指纹节流（没用 AI 时 0 网络请求），用户随时说一句「关闭 TokenRank 自动同步」即可一键彻底卸载。

---

## 标准协助流程（极简 2 轮对话完成全部接入）

### 第 1 步：下载可读脚本并运行纯本地只读体检

确认本机有 Node.js 18+（推荐 Node 22.5+，内置 SQLite），将以下两个可读文件下载到 `~/.tsalon/`（若沙盒限制写入 `~/.tsalon/`，只读体检阶段也可先下到当前临时目录）：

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

然后运行跨平台纯本地体检命令（零上传）：

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --dry-run
```
*(Windows PowerShell 将 `$HOME` 替换为 `$env:USERPROFILE`)*

**请用简洁、有温度、小白一眼看懂的中文回复用户**（不要甩整屏英文日志）：
1. 用简明小票列出：**最近 7 天总用量**、**不含缓存净量**、**缓存读占比**、**活跃天数**、**主力工具**，以及**历史累计总量**。
2. 用 1–2 句人话解读（例如缓存复用高说明实际花费远低于表面数字）。
3. 如果受限沙盒导致部分工具目录（如 `~/.gemini`、`~/.claude` 或 `~/Library/Application Support`）无权读取，请用 1 句话提醒用户“确认上榜时我会申请完整只读权限把所有工具扫全”。
4. **明确告知隐私状态**：目前纯本地计算，**尚未上传任何数据，也未安装任何定时任务**。
5. **在结尾一次性清晰引导用户回复昵称即可同时完成上榜 + 每日自动更新**：
   - 如果体检输出显示 `TokenRank Profile: Not joined yet`，请在结尾这样引导：
     > 🏆 **想直接上 T Salon 排行榜并开启每天 09:17 / 21:17 自动刷新吗？**
     > - 免注册、不用登 GitHub、没写代码时 0 联网，随时回一句「关闭自动同步」可一键卸载。
     > 👉 **直接回复你想展示的昵称**（2–24 字，比如：`阿明` 或 `Alex`），我就一次性帮你 **免登录上榜 + 开启每天自动更新** 并把个人战报页发给你！
     > *(如果只想单次上榜不装定时任务，回复 `昵称，仅单次`；暂时不上榜回 `先不上` 即可。)*
   - 如果体检输出显示 `TokenRank Profile: <已有昵称>`，请在结尾引导：
     > 🔄 检测到你已用昵称「`<已有昵称>`」上榜——直接回复 **「更新排名」**（或 **「更新并开启每天自动同步」**），我马上帮你搞定！

---

### 第 2 步：用户回复昵称后，一次性完成「免登录上榜 + 开启每天自动同步」

当用户回复了昵称（例如直接回了一句 `阿明`）后，**在同一轮内依次完成以下两步**（若前一步有目录被沙盒拦截，请先申请非沙盒执行权限以扫全所有工具）：

#### 2A. 立即免登录上榜（或老用户复用身份同步）

确保 `codex-ledger.mjs` 和 `agent.mjs` 已在 `~/.tsalon/` 下，运行：

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --join --name="阿明"
```
*(若为已上榜老用户仅刷新排名，改为 `node --no-warnings "$HOME/.tsalon/agent.mjs" --sync`)*

#### 2B. 顺手开启每日 09:17 / 21:17 + 开机自动同步（除非用户明确说「仅单次」）

只要用户没有明确要求「仅单次 / 不装定时任务」，立即下载可读的安装脚本到 `~/.tsalon/` 并执行一次无 Token 注册（复用刚保存的 `~/.tsalon/credentials.json`，1 秒完成、不重复上传）：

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

**全部完成后，给用户一个清晰有仪式感的收尾回复**：
1. 恭喜上榜，展示终端返回的 **个人专属数据看板链接**（`https://www.tsalon.tech/tokenrank/user/<userId>/`）和 **T Salon 全站排行榜链接**（`https://www.tsalon.tech/tokenrank/`，含开发者榜 / 工具榜 / 模型榜与海报分享）。
2. 明确告知自动同步状态：“✅ 已为你开启每天 09:17 / 21:17 + 开机静默自动刷新（当天没用 AI 时 0 请求），你的近 7 天榜单和连续活跃天数以后会自动保鲜！”
3. 附一句退路：“随时想取消，对我说一句「关闭 TokenRank 自动同步」就行；如需绑定 GitHub 头像或多设备合并，随时访问 `https://www.tsalon.tech/tokenrank/connect/`。”

---

### 附：为已有账号单独开启或关闭每日自动同步

- **仅开启自动同步（已有 `~/.tsalon/credentials.json` 的老用户）**：直接执行上面 2B 的对应系统命令即可，无需重新注册。
- **随时一键关闭自动同步**：
  - macOS / Linux：`bash "$HOME/.tsalon/token-agent.sh" --uninstall`
  - Windows (PowerShell)：`powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.tsalon\token-agent.ps1" -uninstall`
