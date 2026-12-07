import { isDeepStrictEqual } from 'node:util'
import { parse } from 'smol-toml'
import { atomicWrite, prepareFile } from './private-files.js'

export const codexOAuthClientId = 'devify-codex'

export async function configureCodexOAuth(path, url) {
  const original = await prepareFile(path)
  const config = parse(original ?? '')
  const entry = config.mcp_servers?.['aimychats-cloud']
  if (entry?.url !== url)
    throw new Error('Check the configured AIMyChats server URL before signing in.')

  if (entry.oauth?.client_id === codexOAuthClientId) return
  if (entry.oauth !== undefined || entry.oauth_client_secret !== undefined ||
      (entry.oauth_client_id !== undefined && entry.oauth_client_id !== codexOAuthClientId))
    throw new Error('The existing AIMyChats OAuth client is configured manually.')

  const section = /^\[mcp_servers\.(?:aimychats-cloud|"aimychats-cloud"|'aimychats-cloud')\][ \t]*(?:#.*)?\r?$/m
  const newline = original.includes('\r\n') ? '\r\n' : '\n'
  const legacyLine = entry.oauth_client_id === codexOAuthClientId
    ? /^oauth_client_id = "devify-codex"\r?\n/m
    : null
  const text = legacyLine ? original.replace(legacyLine, '') : original
  const updated = text.replace(section, header =>
    header.replace(/\r$/, '') + newline + 'oauth.client_id = "' + codexOAuthClientId + '"' +
      (header.endsWith('\r') ? '\r' : '')
  )
  delete entry.oauth_client_id
  entry.oauth = { __proto__: null, client_id: codexOAuthClientId }
  if (!isDeepStrictEqual(parse(updated), config))
    throw new Error('Set the registered OAuth client ID in the AIMyChats MCP entry before signing in.')

  await atomicWrite(path, updated, original)
}
