# T Salon TokenRank — AI Assistant Onboarding Guide

This guide helps AI coding assistants (Antigravity, Claude Code, Codex, Cursor, OpenClaw, WorkBuddy, Windsurf, Trae, etc.) assist users in auditing their local AI coding token usage or joining the [T Salon TokenRank Leaderboard](https://www.tsalon.tech/en/tokenrank/) **with explicit user consent**.

## Safety & Transparency Commitments

1. **Inspectable files — no blind pipe-to-shell**: This guide avoids `curl | bash` and `irm | iex`. Download the two plain, readable Node.js ESM scripts into `~/.tsalon/` first so you or the user can inspect them before execution.
2. **Aggregate counts only — zero source/prompt leakage**: The script reads only aggregate token counts and model IDs from local AI tools (Codex, Claude Code, Antigravity, Cursor, Cherry Studio, WorkBuddy, etc.). **Source code, file paths, conversation prompts, environment variables, and secrets never leave the device.**
3. **Read-only local checkup first**: Always start with `--dry-run` (zero network upload). Only upload after the user explicitly confirms they want to appear on the leaderboard and provides a display nickname.
4. **Credentials stay out of chat**: `--join --name="<nickname>"` saves the upload token privately to `~/.tsalon/credentials.json` (`0600`) and **never prints the token to stdout or chat logs**.
5. **No silent background daemons**: Default commands are strictly one-shot and exit immediately. Do not install any scheduled tasks unless the user explicitly asks for automatic daily sync.

---

## Standard 3-Step Workflow

### Step 1: Download the readable scripts into `~/.tsalon/`

Ensure Node.js 18+ is available (Node 22.5+ includes built-in `node:sqlite`). Download these two readable files into `~/.tsalon/`:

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

*(Optional: on Node versions older than `v22.5.0`, also download `sql-wasm.cjs` and `sql-wasm.wasm` from `https://www.tsalon.tech/scripts/` into `~/.tsalon/`.)*

---

### Step 2: Run a Read-Only Local Checkup (`--dry-run`)

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --dry-run
```
*(In Windows PowerShell, replace `$HOME` with `$env:USERPROFILE`.)*

Summarize the output in friendly, plain language for the user (avoid dumping raw logs):
- Last 7 days total tokens, net tokens (excluding cache), cache read share, active days, and top tool;
- Lifetime scanned total and detected tools;
- Reassure the user that everything ran locally and nothing has been uploaded.
- If you are running inside a restricted OS sandbox (where folders like `~/.gemini`, `~/.claude`, or `~/Library/Application Support` may be inaccessible), let the user know which tool directories could not be read under the sandbox so they can optionally re-run outside the sandbox for full coverage.

---

### Step 3: Zero-Login Join or Re-Sync (Only After User Consent)

If the user has not yet confirmed joining or chosen a nickname, ask:
> "Would you like to publish these aggregate numbers to the T Salon TokenRank leaderboard? What display nickname (2–24 characters) would you like to use?"

Once confirmed, run:

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --join --name="Alex"
```

- First run creates a zero-login profile and saves credentials privately in `~/.tsalon/credentials.json` without printing any token.
- Subsequent runs automatically reuse the saved profile (no duplicate accounts), or you can run:

```bash
node --no-warnings "$HOME/.tsalon/agent.mjs" --sync
```

Share the printed **personal dashboard URL** (`https://www.tsalon.tech/en/tokenrank/user/<userId>/`) and **leaderboard URL** (`https://www.tsalon.tech/en/tokenrank/`) with the user.

- Connect page & optional GitHub linking: `https://www.tsalon.tech/en/tokenrank/connect/`
- Methodology & definitions: `https://www.tsalon.tech/en/tokenrank/methodology/`
- Open JSON dataset (CC BY 4.0): `https://www.tsalon.tech/tokenrank/stats.json`
