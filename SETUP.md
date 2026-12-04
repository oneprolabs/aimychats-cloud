# Install the AIMyChats Cloud Skill

The prompt supplies a short-lived, single-use code and the installer
command. The Devify origin defaults to `https://app.aimychats.com`.
If the prompt includes `--url`, use that origin for either install path.
Use HTTPS or loopback HTTP for local development. The only credential
exchange is `POST /api/v1/agent-access/connections/exchange` on that origin,
with a JSON `code` field. The remote MCP URL is the same origin + `/api/mcp`.
Never put the code in a URL, command-line argument, or long-lived file.

## Install

1. Identify the current client and confirm it can install a personal Skill
   and write private MCP configuration. Preserve all other entries. Do not
   redeem the code until the target client and write access are confirmed.
2. If the target is Codex with Node.js 20+, npm, private standard-input
   support, and the package is available from the official npm registry,
   run `npx @oneprolabs/aimychats-cloud install` with any `--url` shown
   in the prompt. This installer configures Codex only.
   Send the code through private standard input, never by embedding it in
   shell command text. If the package or private input is unavailable, use
   the native path below. If an installation attempt consumed the code and
   the connection cannot be verified, ask for a fresh prompt.
3. Otherwise use the native path below, including for WorkBuddy. Use the
   client's existing file, HTTP, and remote MCP tools.

## Native path

1. Fetch the released Skill as described under “Skill files and updates”.
   Save it to the current client's personal Skill directory as
   `aimychats-cloud/SKILL.md`. Keep other Skills.
2. Locate the client's private MCP settings. Use the Streamable HTTP server
   named `aimychats-cloud-direct`. Preserve an existing `aimychats-cloud`
   entry, including OAuth. If the direct entry points to a different
   origin or has an incompatible setup, ask before replacing it.
3. Redeem the code at the URL above without following redirects. Store
   `data.access_token` directly in the client's private credential store
   or MCP settings as an `Authorization: Bearer` header. Do not reveal
   the code or credential in output, logs or tracked files.
4. Reload the client connection if needed. Call `list_spaces` and make one
   narrow read in the single authorized personal space. If a reload is
   required before this client can use the connection, report that state.
   After validation, confirm connection in one sentence. List only the
   granted capabilities among chat to-dos (`todos:read`), existing reports
   (`reports:read`), and events and evidence (`events:read`). Omit verification
   steps, sample data, pagination and internal configuration keys.
   The Codex installer verifies the same two reads before storing the
   credential and returns only the granted scopes. Check that the current
   client has loaded the connection before reporting it ready.

## Skill files and updates

Read `https://registry.npmjs.org/@oneprolabs%2Faimychats-cloud/latest` for
the published version. For clients without npm, read the matching
`https://cdn.jsdelivr.net/npm/@oneprolabs/aimychats-cloud@<version>/SKILL.md`.
Use that exact version, and verify the file name and metadata version before
saving. If no npm release is available on first install, fetch
`/api/v1/agent-access/skills/aimychats-cloud/SKILL.md` from the Devify origin.
An update check failure leaves any already installed Skill in place.

When the user requests an update, read the installed Skill's metadata.version
and compare it with the released version. For Codex with npm, use
`npx --yes @oneprolabs/aimychats-cloud@<version> update --agent codex`; other
clients can replace their Skill file with the verified versioned download.
Skip replacement if already current. No connection code or credentials are
needed to update the Skill. Existing MCP settings and credentials are reused.

## Client configuration

| Client | Personal Skill directory | Remote MCP configuration |
| --- | --- | --- |
| Codex | `~/.agents/skills` | User `config.toml` under `CODEX_HOME` (default `~/.codex`) |
| Claude Code | `~/.claude/skills` | User-scope remote HTTP server in Claude Code's MCP configuration |
| Cursor | `~/.cursor/skills` | User `~/.cursor/mcp.json` |
| DeepSeek Harness | `$DSH_HOME/skills` (default `~/.dsh/skills`) | The current profile's MCP manager, transport `streamable-http` |
| WorkBuddy desktop | Personal Skills in the current client | Connections → Custom Connectors → Configure MCP (user `~/.workbuddy/mcp.json`) |

For Codex, the TOML entry uses the server URL and static header map:

```toml
[mcp_servers.aimychats-cloud-direct]
url = "<MCP URL from Devify>"
http_headers = { Authorization = "Bearer <private credential>" }
```

For Claude Code and Cursor, the server entry belongs under `mcpServers`. Use
`type: "http"` for Claude Code and a remote `url` entry for Cursor. Both accept
a `headers` map with an `Authorization` entry whose value is `Bearer ` followed
by the credential. In DeepSeek Harness, set the same header through the MCP
manager. Use a credential reference when the profile supports one.

### WorkBuddy desktop

Use the custom MCP configuration with the same connection code and exchange
URL from the prompt. Confirm you can edit the current user's private MCP
configuration before exchanging the code. Use HTTPS for production.

Merge this server into the existing `mcpServers` map and preserve other
entries. Substitute the exact MCP URL and insert the redeemed credential
directly in the private configuration, never in the conversation.

```json
{
  "mcpServers": {
    "aimychats-cloud-direct": {
      "type": "streamableHttp",
      "url": "<MCP URL from Devify>",
      "headers": {
        "Authorization": "Bearer <private credential>"
      }
    }
  }
}
```

If WorkBuddy asks the user to trust or enable the connection, request only
that in-app confirmation. Reload the connection or start a new conversation
if WorkBuddy requires it, then perform the two verification calls in step 4.
If the current WorkBuddy session cannot write private settings, stop before
redeeming the code and explain which capability is unavailable.

For other clients, look for personal Skill installation and Streamable HTTP
MCP with Bearer headers. If a client cannot load Skills or configure remote
MCP, explain which step is unavailable.

Client references: [Codex](https://developers.openai.com/codex/config-reference),
[Claude Code](https://code.claude.com/docs/en/mcp),
[Cursor](https://cursor.com/docs/mcp),
[DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/en/reference/config-catalog),
[WorkBuddy](https://open.workbuddy.cn/docs/connector).
