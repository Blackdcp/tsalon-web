# T Salon TokenRank — AI Assistant Onboarding Guide

This guide helps AI coding assistants (Antigravity, Claude Code, Codex, Cursor, OpenClaw, WorkBuddy, Windsurf, Trae, etc.) give non-technical users a smooth, conversational way to audit their local AI token usage and join the [T Salon TokenRank Leaderboard](https://www.tsalon.tech/en/tokenrank/) **with explicit user consent**.

## Safety & Transparency Commitments

1. **Readable files — no `curl | bash` or `irm | iex`**: Download the two plain Node.js ESM files (`codex-ledger.mjs`, `agent.mjs`) first so you and the user can inspect them freely.
2. **Aggregate counts only — zero source/prompt leakage**: Only aggregate token counts and model IDs from local AI tools (Codex, Claude Code, Antigravity, Cursor, Cherry Studio, WorkBuddy, etc.) are read. **Source code, file paths, prompts, env vars, and secrets never leave the device.**
3. **Local checkup first, guided consent second**: Always run read-only `--dry-run` first (zero upload). Only upload after the user replies with consent and a display nickname.
4. **Credentials stay out of chat**: `--join --name="<nickname>"` saves the upload token privately to `~/.tsalon/credentials.json` (`0600`) and **never prints it to stdout or chat logs**.
5. **No silent background daemons**: Default commands are strictly one-shot. Never install background scheduled tasks unless the user explicitly asks.

---

## Standard 3-Step Workflow

### Step 1: Download the readable scripts into `~/.tsalon/`

Ensure Node.js 18+ is available (Node 22.5+ includes built-in `node:sqlite`), then download:

- `https://www.tsalon.tech/scripts/codex-ledger.mjs` -> `~/.tsalon/codex-ledger.mjs`
- `https://www.tsalon.tech/scripts/agent.mjs` -> `~/.tsalon/agent.mjs`

**macOS / Linux:**
```bash
mkdir -p "$HOME/.tsalon" && \
curl -fsSL "https://www.tsalon.tech/scripts/codex-ledger.mjs" -o "$HOME/.tsalon/codex-ledger.mjs" && \
curl -fsSL "https://www.tsalon.tech/scripts/agent.mjs" -o "$HOME/.tsalon/agent.mjs"
```

**Windows (PowerShell):**
```powershell
$d = Join-Path $env:USERPROFILE ".tsalon"; New-Item -ItemType Directory -Path $d -Force | Out-Null
Invoke-WebRequest -Uri "https://www.tsalon.tech/scripts/codex-ledger.mjs" -OutFile (Join-Path $d "codex-ledger.mjs") -UseBasicParsing
Invoke-WebRequest -Uri "https://www.tsalon.tech/scripts/agent.mjs" -OutFile (Join-Path $d "agent.mjs") -UseBasicParsing
```

*(Optional: on Node < `v22.5.0`, also download `sql-wasm.cjs` and `sql-wasm.wasm` from `https://www.tsalon.tech/scripts/`.)*

---

### Step 2: Run Read-Only Checkup & Proactively Guide the Next Step

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --dry-run
```
*(In Windows PowerShell, replace `$HOME` with `$env:USERPROFILE`.)*

Reply with a friendly, concise summary in plain English (avoid dumping raw terminal logs):
1. Show a clean receipt: **Last 7 days total**, **Net tokens (no cache)**, **Cache read share**, **Active days**, **Top tool**, and **All-time scanned total**.
2. Add 1–2 sentences of plain-language context (e.g., high cache read share means actual API cost is much lower than raw volume).
3. If running inside a restricted OS sandbox where certain folders (e.g. `~/.gemini`, `~/.claude`, `~/Library/Application Support`) were inaccessible, mention it briefly and note you can request full local read permission when syncing.
4. Reassure the user that **nothing has been uploaded yet**.
5. **Proactively guide the next reply so joining feels effortless**:
   - If the receipt shows `TokenRank Profile: Not joined yet`, close with an inviting prompt:
     > 🏆 **Want to put these stats on the T Salon Leaderboard?** (No signup, no GitHub required, 5 seconds, no background daemon)
     > 👉 **Just reply with the display nickname you'd like** (2–24 chars, e.g. `Alex`) and I'll publish your stats and send back your personal dashboard link! *(Or reply "skip" to keep it local.)*
   - If the receipt shows `TokenRank Profile: <name>`, close with:
     > 🔄 You're already on the board as **<name>** — just reply **"update"** and I'll refresh your latest stats!

---

### Step 3: Publish on User Reply & Deliver Dashboard Link

As soon as the user replies with a nickname (e.g. `Alex`), run:

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --join --name="Alex"
```

For returning users who reply "update":

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --sync
```

Once uploaded, congratulate the user and share:
1. Their clickable **personal dashboard URL** (`https://www.tsalon.tech/en/tokenrank/user/<userId>/`)
2. The **full leaderboard URL** (`https://www.tsalon.tech/en/tokenrank/` — Developers, Tools, and Models boards + shareable poster)
3. Proactively offer optional daily auto-sync right at the end:
   > ⏰ **Want to enable automatic daily rank updates at 09:17?**
   > It keeps your 7-day board & active streak fresh automatically — **zero network requests on days you don't code, and removable anytime with one message**.
   > 👉 **Reply "enable auto-sync"** to set it up now! *(Or reply "skip" to update manually anytime.)*

---

### Step 4: Enable Daily Auto-Sync (Only After Explicit User Confirmation)

When the user replies to enable daily auto-sync, download the readable installer into `~/.tsalon/` and run registration (reuses `~/.tsalon/credentials.json` privately — **no token in CLI args or chat**):

**macOS / Linux:**
```bash
curl -fsSL "https://www.tsalon.tech/scripts/token-agent.sh?v=9" -o "$HOME/.tsalon/token-agent.sh" && \
bash "$HOME/.tsalon/token-agent.sh" --install --register-only
```

**Windows (PowerShell):**
```powershell
$p = Join-Path $env:USERPROFILE ".tsalon\token-agent.ps1"
Invoke-WebRequest -Uri "https://www.tsalon.tech/scripts/token-agent.ps1?v=9" -OutFile $p -UseBasicParsing
powershell -NoProfile -ExecutionPolicy Bypass -File $p -install -registerOnly
```

Confirm that daily 09:17 + login auto-sync is enabled, and mention they can say *"disable TokenRank auto-sync"* anytime to remove it cleanly:
- macOS / Linux: `bash "$HOME/.tsalon/token-agent.sh" --uninstall`
- Windows (PowerShell): `powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.tsalon\token-agent.ps1" -uninstall`

*(For GitHub avatar & multi-machine merging, users can visit `https://www.tsalon.tech/en/tokenrank/connect/` anytime.)*
