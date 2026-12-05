// What Griffin's Connections page may show (read-only): the approval mode the owner already chose in Settings, and the
// MCP connections they already added (mcp.json, via mcp.status()). Nothing here changes a setting, connects, or reads a
// secret: the page only gets names and states. Changing either still happens in the existing Settings window.

/** The approval mode from the shared settings the owner set on the General page (allowActions, skipAllow). */
export function permissionMode({ allowActions, skipAllow } = {}) {
  if (allowActions !== true) return { mode: 'off', label: 'Changes off', detail: 'Griffin doesn’t edit files or run commands.' };
  if (skipAllow === true) return { mode: 'skip', label: 'Don’t ask first', detail: 'Blocked steps stay blocked.' };
  return { mode: 'ask', label: 'Ask before changes', detail: 'Griffin asks before risky steps.' };
}

const STATES = new Set(['off', 'idle', 'connecting', 'connected', 'needs-key', 'needs-login', 'error']);

/** status: mcp.status() rows. config: the app config (mcpTrust, mcpTrustAll, allowActions, skipAllow). */
export function connectionsSnapshot(status, config = {}) {
  const rows = Array.isArray(status) ? status : [];
  return {
    permissions: permissionMode(config),
    trustAll: config.mcpTrustAll === true,
    connections: rows.filter((x) => typeof x?.name === 'string').map((x) => ({
      name: x.name,
      remote: x.remote === true,
      enabled: x.enabled !== false,
      state: STATES.has(x.state) ? x.state : 'idle',
      trust: config.mcpTrustAll === true || config.mcpTrust?.[x.name] === 'always' ? 'always' : 'ask',
    })),
  };
}
