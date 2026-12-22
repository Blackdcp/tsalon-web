---
name: tsalon-tokenrank
description: Audit local AI coding token usage (Codex, Claude Code, Antigravity, Cursor, Cherry Studio, WorkBuddy) locally with zero uploads, guide the user to pick a nickname, and optionally sync aggregate usage to the T Salon TokenRank leaderboard without GitHub login. Use when the user asks to check how many AI tokens they used, generate a local token receipt, join TokenRank, or refresh their TokenRank stats.
---

# T Salon TokenRank Skill

Give users a smooth, conversational way to check their local AI coding token usage privately and join [T Salon TokenRank](https://www.tsalon.tech/tokenrank/) with zero terminal friction.

## Guardrails & User Consent

- Never use `curl | bash` or `irm | iex`; download the readable ESM files (`codex-ledger.mjs`, `agent.mjs`) to `~/.tsalon/` first.
- Never upload data without explicit user consent and a chosen display nickname (2–24 characters).
- Never print or echo `~/.tsalon/credentials.json` or any upload token into chat.
- Never install background daemons/scheduled tasks unless the user explicitly asks for automatic daily sync.
- Only aggregate token counts and model IDs are processed; source code, file paths, and prompts never leave the machine.

## Procedure

1. **Fetch readable scripts into `~/.tsalon/`** (refresh if missing or older than 24h):
   - `https://www.tsalon.tech/scripts/codex-ledger.mjs` -> `~/.tsalon/codex-ledger.mjs`
   - `https://www.tsalon.tech/scripts/agent.mjs` -> `~/.tsalon/agent.mjs`
2. **Local checkup & guided next step (zero network upload)**:
   - Run `node --no-warnings ~/.tsalon/agent.mjs --dry-run` (on Windows PowerShell use `$env:USERPROFILE\.tsalon\agent.mjs`).
   - Summarize 7-day total, net tokens, cache read rate, active days, top tool, and lifetime total in concise plain language matching the user's language.
   - If running in a restricted sandbox that cannot read certain tool folders (such as `~/.gemini` or `~/Library/Application Support`), mention that transparently.
   - Reassure the user nothing has been uploaded yet, then **proactively prompt the user** at the end of your reply:
     - If `TokenRank Profile: Not joined yet`: invite them to simply reply with a display nickname (2–24 chars) to join the leaderboard in 5 seconds (no GitHub login, no background daemon), or say "skip".
     - If already joined (`TokenRank Profile: <name>`): invite them to reply "update" to refresh their rank.
3. **Join or re-sync (when the user replies with a nickname or asks to update)**:
   - First-time join with nickname `<name>`: run `node --no-warnings ~/.tsalon/agent.mjs --join --name="<name>"`.
   - Returning user update: run `node --no-warnings ~/.tsalon/agent.mjs --sync`.
   - Return the printed personal dashboard URL and leaderboard URL (`https://www.tsalon.tech/tokenrank/`), then **proactively offer optional daily 09:17 auto-sync** (mention zero requests when idle and one-sentence uninstall anytime).
4. **Optional daily auto-sync & uninstall (only after explicit user confirmation)**:
   - Enable (macOS/Linux): download `token-agent.sh?v=9` to `~/.tsalon/token-agent.sh` and run `bash "$HOME/.tsalon/token-agent.sh" --install --register-only`.
   - Enable (Windows): download `token-agent.ps1?v=9` to `$env:USERPROFILE\.tsalon\token-agent.ps1` and run `powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.tsalon\token-agent.ps1" -install -registerOnly`.
   - Disable anytime: run the same script with `--uninstall` (macOS/Linux) or `-uninstall` (Windows).

Full bilingual guide:
- Chinese: `https://www.tsalon.tech/tokenrank/agent.md`
- English: `https://www.tsalon.tech/en/tokenrank/agent.md`
