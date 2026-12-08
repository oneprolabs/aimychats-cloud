const queryTools = {
  'todos:read': 'list_todos',
  'reports:read': 'list_reports',
  'events:read': 'list_events'
}

export function devifyOrigin(value) {
  const url = new URL(value)
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('Use a Devify HTTPS origin or a loopback HTTP origin.')
  }
  return url.origin
}

async function post(url, body, headers = {}) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(10000)
  })
  if (!response.ok) {
    if (response.status === 400 && url.endsWith('/connections/exchange')) {
      throw new Error(
        'The connection code is invalid or expired. Copy a new prompt in Devify.'
      )
    }
    if (response.status === 401 && url.endsWith('/api/mcp')) {
      const error = await response.json().catch(() => null)
      if (error?.reason === 'credential_expired') {
        throw new Error(
          'AIMyChats Cloud authorization has expired. Reauthorize in Devify under Devices & settings → Agent integrations.'
        )
      }
    }
    throw new Error('Devify could not verify the connection.')
  }
  return response
}

export async function exchange(origin, code) {
  const response = await post(
    origin + '/api/v1/agent-access/connections/exchange',
    { code }
  )
  const token = (await response.json()).data?.access_token
  if (typeof token !== 'string' || !/^[A-Za-z0-9._~-]+$/.test(token)) {
    throw new Error('Devify did not return a usable credential.')
  }
  return token
}

export async function verify(url, token) {
  let id = 0
  const headers = {
    Accept: 'application/json, text/event-stream',
    Authorization: 'Bearer ' + token
  }
  async function rpc(method, params, notification = false) {
    const body = { jsonrpc: '2.0', method, params }
    if (!notification) body.id = ++id
    const response = await post(url, body, headers)
    if (notification) return
    const result = await response.json()
    if (
      result.id !== body.id ||
      result.error ||
      !result.result ||
      result.result.isError
    ) {
      throw new Error('Devify could not verify the authorized queries.')
    }
    return result.result
  }

  const init = await rpc('initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'aimychats-cloud-installer', version: '0.1.2' }
  })
  if (typeof init.protocolVersion !== 'string') {
    throw new Error('Devify did not return an MCP protocol version.')
  }
  headers['MCP-Protocol-Version'] = init.protocolVersion
  await rpc('notifications/initialized', {}, true)

  const response = await rpc('tools/call', {
    name: 'list_spaces',
    arguments: {}
  })
  const authorization =
    response.structuredContent ??
    JSON.parse(
      response.content?.find((item) => item.type === 'text')?.text ?? '{}'
    )
  const space = authorization.spaces?.[0]?.space_id
  const scopes = Array.isArray(authorization.scopes)
    ? authorization.scopes.filter((scope) => Object.hasOwn(queryTools, scope))
    : []
  if (
    authorization.spaces?.length !== 1 ||
    typeof space !== 'string' ||
    !scopes.length
  ) {
    throw new Error(
      'The connection needs one authorized personal space and a supported read scope.'
    )
  }
  await rpc('tools/call', {
    name: queryTools[scopes[0]],
    arguments: { space_id: space, page_size: 1 }
  })
  return [...new Set(scopes)]
}
