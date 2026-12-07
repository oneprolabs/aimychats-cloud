const key = 'aimychats-cloud-direct'

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function configureJson(text, url, token, type) {
  let config
  try {
    config = text === null ? {} : JSON.parse(text)
  } catch {
    throw new Error('JSON MCP settings could not be parsed.')
  }
  if (
    !isRecord(config) ||
    ('mcpServers' in config && !isRecord(config.mcpServers))
  ) {
    throw new Error('JSON MCP settings could not be parsed.')
  }
  const servers = config.mcpServers ?? {}
  const current = servers[key]
  if (
    Object.hasOwn(servers, key) &&
    (!isRecord(current) ||
      current.type !== type ||
      current.url !== url ||
      'command' in current ||
      !isRecord(current.headers) ||
      !/^Bearer [A-Za-z0-9._~-]+$/.test(current.headers.Authorization))
  ) {
    throw new Error('An existing MCP connection requires native setup.')
  }
  const entry = {
    ...current,
    ...(type ? { type } : {}),
    url,
    headers: { ...current?.headers, Authorization: 'Bearer ' + token }
  }
  return (
    JSON.stringify(
      { ...config, mcpServers: { ...servers, [key]: entry } },
      null,
      2
    ) + '\n'
  )
}
