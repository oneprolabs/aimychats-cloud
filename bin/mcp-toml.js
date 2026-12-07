import { isDeepStrictEqual } from 'node:util'
import { parse, stringify } from 'smol-toml'

const key = 'aimychats-cloud-direct'
const start = '# BEGIN AIMyChats Cloud installer'
const end = '# END AIMyChats Cloud installer'

export function configureToml(text, url, token) {
  const original = text ?? ''
  let config
  try {
    config = parse(original)
  } catch {
    throw new Error(
      'TOML MCP configuration could not be parsed. Correct it before installing.'
    )
  }

  const current = config.mcp_servers?.[key]
  const begin = original.indexOf(start)
  const finish = original.indexOf(end)
  if (current && (current.url !== url || begin < 0 || finish < begin)) {
    throw new Error(
      'An existing connection requires the native setup instructions.'
    )
  }
  if (!current && (begin !== -1 || finish !== -1)) {
    throw new Error('The managed connection block could not be read.')
  }
  const entry = {
    __proto__: null,
    ...current,
    url,
    http_headers: {
      __proto__: null,
      ...current?.http_headers,
      Authorization: 'Bearer ' + token
    }
  }
  const block =
    start +
    '\n' +
    stringify({ mcp_servers: { [key]: entry } }).trimEnd() +
    '\n' +
    end
  const updated = current
    ? original.slice(0, begin) + block + original.slice(finish + end.length)
    : original + (original ? '\n\n' : '') + block + '\n'

  const expected = {
    // Match the null-prototype tables returned by the TOML parser.
    __proto__: null,
    ...config,
    mcp_servers: { __proto__: null, ...config.mcp_servers, [key]: entry }
  }
  try {
    if (isDeepStrictEqual(parse(updated), expected)) return updated
  } catch {
    // A valid edit must preserve the rest of the parsed configuration.
  }
  throw new Error(
    'Use the native setup instructions to preserve existing TOML settings.'
  )
}
