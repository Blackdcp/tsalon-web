# T Salon TokenRank — AI Assistant Onboarding Guide

This guide helps AI coding assistants (Antigravity, Claude Code, Codex, Cursor, OpenClaw, WorkBuddy, Windsurf, Trae, etc.) give non-technical users a frictionless 2-turn experience to audit local AI token usage, join the [T Salon TokenRank Leaderboard](https://www.tsalon.tech/en/tokenrank/), and enable daily auto-sync **with explicit user consent**.

## Safety & Transparency Commitments

1. **Readable scripts — no `curl | bash` or `irm | iex`**: Download plain Node.js ESM and installer scripts into `~/.tsalon/` first so you and the user can inspect them freely.
2. **Aggregate counts only — zero source/prompt leakage**: Only aggregate token counts and model IDs from local AI tools (Codex, Claude Code, Antigravity, Cursor, Gemini CLI, OpenCode, Windsurf, GitHub Copilot, Aider, Cherry Studio, WorkBuddy, etc.) are read. **Source code, file paths, prompts, env vars, and secrets never leave the device.**
3. **Read-only local checkup first, consent-gated join + auto-sync second**: Always run read-only `--dry-run` first (zero upload, no background task). Only upload and register daily auto-sync after the user replies with a display nickname confirming they want to proceed.
4. **Credentials stay out of chat and CLI args**: `--join --name="<nickname>"` saves the upload token privately to `~/.tsalon/credentials.json` (`0600`) and **never prints it to stdout or chat**. The daily scheduler reuses that local credential file without embedding any token in commands.
5. **One-message uninstall anytime**: Daily sync uses local cooldown + content-fingerprint throttling (zero requests on idle days) and can be removed anytime with `--uninstall` / `-uninstall`.

---

## Standard 2-Turn Workflow

### Step 1: Download Readable Scripts & Run Read-Only Checkup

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

Run the read-only local checkup (zero network upload):

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --dry-run
```
*(In Windows PowerShell, replace `$HOME` with `$env:USERPROFILE`.)*

Reply with a friendly, concise summary in plain English:
1. Show a clean receipt: **Last 7 days total**, **Net tokens (no cache)**, **Cache read share**, **Active days**, **Top tool**, and **All-time scanned total**.
2. Add 1–2 sentences of plain-language context.
3. If a restricted OS sandbox blocked certain folders (e.g. `~/.gemini`, `~/.claude`, `~/Library/Application Support`), note it briefly.
4. Reassure the user that **nothing has been uploaded and no background task has been installed yet**.
5. **Close with a single-reply prompt covering BOTH joining and daily auto-sync**:
   - If `TokenRank Profile: Not joined yet`:
     > 🏆 **Ready to join T Salon TokenRank with twice-daily 09:17 & 21:17 auto-updates?**
     > - No signup, no GitHub required, zero requests on idle days, removable anytime with one message.
     > 👉 **Just reply with your display nickname** (2–24 chars, e.g. `Alex`) and I'll publish your stats + enable daily auto-sync and send your dashboard link!
     > *(Prefer one-shot only without daily sync? Reply `Alex, one-shot only` — or reply `skip` to stay local.)*
   - If `TokenRank Profile: <name>`:
     > 🔄 You're already on the board as **<name>** — reply **"update"** (or **"update + enable daily auto-sync"**) to refresh!

---

### Step 2: On User's Nickname Reply, Publish & Enable Daily Auto-Sync Together

Once the user replies with a nickname (e.g. `Alex`), run both steps in one turn:

#### 2A. Publish to Leaderboard (zero-login)

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --join --name="Alex"
```
*(Or `--sync` for returning users.)*

#### 2B. Register Twice-Daily 09:17 & 21:17 + Login Auto-Sync (unless the user asked for one-shot only)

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

Congratulate the user and share:
1. Their clickable **personal dashboard URL** (`https://www.tsalon.tech/en/tokenrank/user/<userId>/`) and **leaderboard URL** (`https://www.tsalon.tech/en/tokenrank/`).
2. Confirmation that twice-daily 09:17 & 21:17 + login auto-sync is active (zero requests on idle days) and can be disabled anytime by saying *"disable TokenRank auto-sync"*.
3. Optional GitHub linking note (`https://www.tsalon.tech/en/tokenrank/connect/`) for avatar sync & multi-machine merging.

---

### Standalone Enable / Disable Daily Auto-Sync

- **Enable for an existing profile**: Run Step 2B directly (reuses `~/.tsalon/credentials.json`).
- **Disable anytime**:
  - macOS / Linux: `bash "$HOME/.tsalon/token-agent.sh" --uninstall`
  - Windows (PowerShell): `powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.tsalon\token-agent.ps1" -uninstall`
