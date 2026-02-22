# MCP Setup — Supabase

## Cursor

The project uses `.cursor/mcp.json`. Restart Cursor for the Supabase MCP server to load.

On first use, you’ll be prompted to sign in to your Supabase account in the browser to link the MCP client.

## Claude

Claude uses **token-based auth** for the Supabase MCP server. Config is in this repo at `.claude/mcp-config.json`.

### 1. Get credentials

- **SUPABASE_PROJECT_REF** — Your project ref (from the Supabase URL). For this project: `fgzlsotzejhfxwiotusg`.
- **SUPABASE_ACCESS_TOKEN** — Create a personal access token:
  1. Open [Supabase → Account → Access Tokens](https://supabase.com/dashboard/account/tokens).
  2. Click **Generate new token**, name it (e.g. “Claude MCP”), copy the token (it’s shown once).

### 2. Set environment variables

Claude must see these when it starts. Choose one:

**Option A — Project `.env` (if your Claude setup loads it)**  
In the project root `.env` (or `.env.local`), add:

```bash
SUPABASE_PROJECT_REF=fgzlsotzejhfxwiotusg
SUPABASE_ACCESS_TOKEN=your_token_here
```

**Option B — System / shell**  
Export in your shell profile (`~/.zshrc` / `~/.bashrc`) or before launching Claude:

```bash
export SUPABASE_PROJECT_REF=fgzlsotzejhfxwiotusg
export SUPABASE_ACCESS_TOKEN=your_token_here
```

### 3. Use the MCP config in Claude

- **Claude Desktop:** Copy the contents of `.claude/mcp-config.json` into your Claude MCP config (e.g. **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`), under `mcpServers`.
- **Claude Code / Cursor with Claude:** If it reads from the project, it may pick up `.claude/mcp-config.json` automatically; ensure the env vars above are set in the environment that runs Claude.

Config in `.claude/mcp-config.json`:

```json
{
  "mcpServers": {
    "supabase": {
      "type": "http",
      "url": "https://mcp.supabase.com/mcp?project_ref=${SUPABASE_PROJECT_REF}",
      "headers": {
        "Authorization": "Bearer ${SUPABASE_ACCESS_TOKEN}"
      }
    }
  }
}
```

Restart Claude after changing config or env vars.
