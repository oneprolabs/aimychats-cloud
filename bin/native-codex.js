import { execFileSync, spawnSync } from 'node:child_process'
import { delimiter, isAbsolute, join } from 'node:path'
import { verifyCodexTools } from './codex-mcp-status.js'
import { codexOAuthClientId, configureCodexOAuth } from './codex-oauth-config.js'

const names = ['aimychats-cloud', 'aimychats-cloud-direct']
const nativeAuth = new Set(['oauth', 'o_auth'])

function invoke(args, { interactive = false, cwd, env }) {
  try {
    if (interactive) {
      const result = spawnSync('codex', args, {
        cwd, env, stdio: ['inherit', 2, 2], timeout: 360_000, windowsHide: true
      })
      if (result.status !== 0) throw new Error()
      return
    }
    return JSON.parse(execFileSync('codex', args, {
      cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 20_000, windowsHide: true
    }))
  } catch (error) {
    if (error.code === 'ENOENT') throw error
    throw new Error('Codex could not configure the AIMyChats connection.')
  }
}

export function codexClient(home, run = invoke, verifyNative = verifyCodexTools) {
  // Ignore PATH entries that depend on the current directory.
  const env = { ...process.env }
  env.PATH = (env.PATH ?? '').split(delimiter).filter(isAbsolute).join(delimiter)
  const options = { cwd: home, env }
  let servers
  try {
    servers = run(['mcp', 'list', '--json'], options)
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
  if (!Array.isArray(servers))
    throw new Error('The installed Codex CLI did not return an MCP server list.')
  return {
    skillDir: join(home, '.agents', 'skills'),
    async connect(url, verify) {
      const matching = servers.filter(server =>
        names.includes(server.name) &&
        server.transport?.type === 'streamable_http' &&
        server.transport.url === url
      )
      const valid = matching.find(server => server.enabled && nativeAuth.has(server.auth_status))
      if (valid) {
        const scopes = await verifyNative(valid.name, options)
        return { authorization: 'native-oauth', scopes }
      }

      for (const server of matching.filter(server => server.enabled)) {
        const transport = server.transport
        const header = Object.entries(transport.http_headers ?? {}).find(
          ([key]) => key.toLowerCase() === 'authorization'
        )?.[1]
        const token = /^Bearer ([A-Za-z0-9._~-]+)$/i.exec(header ?? '')?.[1]
          ?? (transport.bearer_token_env_var
            ? env[transport.bearer_token_env_var]
            : undefined)
        if (token) {
          const scopes = await verify(url, token)
          return { authorization: 'existing', scopes }
        }
      }

      const existing = matching.find(server =>
        server.name === names[0] && server.enabled &&
        server.auth_status === 'not_logged_in'
      )
      if (existing) {
        const config = join(env.CODEX_HOME || join(home, '.codex'), 'config.toml')
        await configureCodexOAuth(config, url)
        run(['mcp', 'login', existing.name], { ...options, interactive: true })
      } else {
        if (servers.some(server => server.name === names[0]) || matching.length)
          throw new Error('AIMyChats is already configured in Codex. Reconnect or choose another client configuration.')
        run(['mcp', 'add', names[0], '--url', url, '--oauth-client-id', codexOAuthClientId], {
          ...options, interactive: true
        })
      }
      const configured = run(['mcp', 'list', '--json'], options)
      const installed = configured.find(server =>
        server.name === names[0] && server.enabled && server.transport?.url === url
      )
      if (!installed || !nativeAuth.has(installed.auth_status))
        throw new Error('Codex still needs AIMyChats authorization. Run install again to reconnect.')
      const scopes = await verifyNative(installed.name, options)
      return { authorization: 'native-oauth', scopes }
    }
  }
}
