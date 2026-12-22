---
name: tsalon-tokenrank
description: Audit local AI coding token usage (Codex, Claude Code, Antigravity, Cursor, Cherry Studio, WorkBuddy) locally with zero uploads, or optionally sync aggregate usage to the T Salon TokenRank leaderboard without GitHub login. Use when the user asks to check how many AI tokens they used, generate a local token receipt, join TokenRank, or refresh their TokenRank stats.
---

# T Salon TokenRank Skill

Help users check their local AI coding token consumption privately or sync aggregate metrics to [T Salon TokenRank](https://www.tsalon.tech/tokenrank/) with zero terminal friction.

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
2. **Local checkup (default first step, zero network upload)**:
   - Run `node --no-warnings ~/.tsalon/agent.mjs --dry-run` (on Windows PowerShell use `$env:USERPROFILE\.tsalon\agent.mjs`).
   - Summarize 7-day total, net tokens, cache read rate, active days, top tool, and lifetime total in concise plain language matching the user's language.
   - If running in a restricted sandbox that cannot read certain tool folders (such as `~/.gemini` or `~/Library/Application Support`), mention that transparently so the user knows why a tool might be omitted.
3. **Join or re-sync (only when the user asks to publish/update on TokenRank)**:
   - If the user already has `~/.tsalon/credentials.json` and asks to update, run `node --no-warnings ~/.tsalon/agent.mjs --sync`.
   - For first-time join with user-chosen nickname `<name>`, run `node --no-warnings ~/.tsalon/agent.mjs --join --name="<name>"`.
   - Return the printed personal dashboard URL and leaderboard URL (`https://www.tsalon.tech/tokenrank/`).

Full bilingual guide:
- Chinese: `https://www.tsalon.tech/tokenrank/agent.md`
- English: `https://www.tsalon.tech/en/tokenrank/agent.md`
