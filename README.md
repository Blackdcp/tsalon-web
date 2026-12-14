# T Salon (`tsalon.tech`) & WhenReset Remote MCP

Official website and developer tools repository for **T Salon** — an independent developer community since 2016 ([https://www.tsalon.tech/](https://www.tsalon.tech/)).

## WhenReset Remote MCP Server

[![WhenReset (T Salon) MCP connector](https://glama.ai/mcp/connectors/tech.tsalon/when-reset-t-salon/badges/score.svg)](https://glama.ai/mcp/connectors/tech.tsalon/when-reset-t-salon)

A free, zero-auth hosted **Streamable HTTP MCP server** providing real-time AI coding quota reset radar, bonus reset cards, and 5-hour rolling window calculations for OpenAI Codex, Anthropic Claude, xAI Grok, and Google Gemini.

- **Remote Endpoint (Streamable HTTP)**: `https://www.tsalon.tech/api/reset/mcp/`
- **Authentication**: None (public, no API key required)
- **Docs & Setup Guide**: [https://www.tsalon.tech/en/mcp/](https://www.tsalon.tech/en/mcp/) · [中文文档](https://www.tsalon.tech/mcp/)
- **Live Quota Radar**: [https://www.tsalon.tech/whenreset/](https://www.tsalon.tech/whenreset/)
- **Glama Connector**: [https://glama.ai/mcp/connectors/tech.tsalon/when-reset-t-salon](https://glama.ai/mcp/connectors/tech.tsalon/when-reset-t-salon)

### Available Tools

- `get_reset_forecast` — Fetch verified quota reset events, bonus reset cards, historical cadence reference points, and 30-day stats for Codex, Claude, Grok, and Google.
- `calculate_5h_window` — Calculate the 5-hour rolling quota window recovery timestamp in UTC+8 / ISO-8601.

### Quick Connect

**Cursor / VS Code / MCP JSON**

```json
{
  "mcpServers": {
    "tsalon-whenreset": {
      "url": "https://www.tsalon.tech/api/reset/mcp/"
    }
  }
}
```

**Claude Code**

```bash
claude mcp add --transport http tsalon-whenreset https://www.tsalon.tech/api/reset/mcp/
```

**Codex CLI (`~/.codex/config.toml`)**

```toml
[mcp_servers.tsalon-whenreset]
url = "https://www.tsalon.tech/api/reset/mcp/"
```

## Website Development

The Astro site lives under `design-systems/01-protocol/prototype`:

```bash
cd design-systems/01-protocol/prototype
npm install
npm run dev
npm run build
```
