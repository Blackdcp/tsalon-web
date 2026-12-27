---
name: tsalon-tokenrank
description: Audit local AI coding token usage (Codex, Claude Code, Antigravity, Cursor, Gemini CLI, OpenCode, Windsurf, GitHub Copilot, Aider, Cherry Studio, WorkBuddy) locally with zero uploads, guide the user to pick a nickname, join T Salon TokenRank without GitHub login, and enable twice-daily 09:17 & 21:17 auto-sync in one reply. Use when the user asks to check how many AI tokens they used, generate a local token receipt, join TokenRank, refresh their stats, or enable/disable TokenRank daily auto-sync.
---

# T Salon TokenRank Skill

Give users a smooth 2-turn experience to check local AI coding token usage privately, join [T Salon TokenRank](https://www.tsalon.tech/tokenrank/), and keep their leaderboard stats updated daily with zero terminal friction.

## Guardrails & User Consent

- Never use `curl | bash` or `irm | iex`; download the readable scripts into `~/.tsalon/` first.
- Never upload data or register scheduled tasks before the user confirms.
- Never print or echo `~/.tsalon/credentials.json` or any upload token into chat.
- Only aggregate token counts and model IDs are processed; source code, file paths, and prompts never leave the machine.

## Procedure

1. **Fetch readable scripts into `~/.tsalon/`**:
   - `https://www.tsalon.tech/scripts/codex-ledger.mjs` -> `~/.tsalon/codex-ledger.mjs`
   - `https://www.tsalon.tech/scripts/agent.mjs` -> `~/.tsalon/agent.mjs`
2. **Local checkup & guided single-reply prompt (zero network upload)**:
   - Run `node --no-warnings ~/.tsalon/agent.mjs --dry-run` (on Windows PowerShell use `$env:USERPROFILE\.tsalon\agent.mjs`).
   - Summarize 7-day total, net tokens, cache read rate, active days, top tool, and lifetime total in concise plain language matching the user's language.
   - If running in a restricted sandbox that cannot read certain tool folders (such as `~/.gemini` or `~/Library/Application Support`), mention that transparently.
   - Reassure the user nothing has been uploaded or installed yet, then invite them to **simply reply with a display nickname (2–24 chars)** to both join the leaderboard AND enable twice-daily 09:17 & 21:17 auto-sync in one step (mention they can add "one-shot only" / "仅单次" to skip daily sync, or "skip" to stay local). If already joined (`TokenRank Profile: <name>`), invite them to reply "update".
3. **One-step join + daily auto-sync (after the user replies with a nickname)**:
   - Run `node --no-warnings ~/.tsalon/agent.mjs --join --name="<name>"` (or `--sync` for returning users).
   - Unless the user asked for one-shot only, immediately register twice-daily 09:17 & 21:17 + login auto-sync reusing `~/.tsalon/credentials.json` (no token in CLI/chat):
     - macOS/Linux: download `token-agent.sh?v=9` to `~/.tsalon/token-agent.sh` and run `bash "$HOME/.tsalon/token-agent.sh" --install --register-only`.
     - Windows: download `token-agent.ps1?v=9` to `$env:USERPROFILE\.tsalon\token-agent.ps1` and run `powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.tsalon\token-agent.ps1" -install -registerOnly`.
   - Return the printed personal dashboard URL and leaderboard URL (`https://www.tsalon.tech/tokenrank/`), confirm daily auto-sync status, and note they can say "disable TokenRank auto-sync" anytime.
4. **Disable daily auto-sync anytime**:
   - macOS/Linux: `bash "$HOME/.tsalon/token-agent.sh" --uninstall`
   - Windows: `powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.tsalon\token-agent.ps1" -uninstall`

Full bilingual guide:
- Chinese: `https://www.tsalon.tech/tokenrank/agent.md`
- English: `https://www.tsalon.tech/en/tokenrank/agent.md`
