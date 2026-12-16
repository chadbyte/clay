// Only query an existing, negotiated ACP connection. Never initialise an
// agent, grant permissions or load a conversation to obtain its title.
async function listAcp(connection, cwd, options) {
  if (!connection || !connection.started || !options || options.dir !== cwd) return [];
  var rows = [], cursor;
  for (var i = 0; i < 3; i++) {
    if (options.signal && options.signal.aborted) return [];
    var params = { cwd: cwd };
    if (cursor) params.cursor = cursor;
    var page = await connection.send('session/list', params, 5000);
    if (!page || !Array.isArray(page.sessions)) throw new Error('Invalid ACP session list');
    rows = rows.concat(page.sessions.slice(0, 100));
    if (!page.nextCursor || page.nextCursor === cursor || rows.length >= 100) break;
    cursor = page.nextCursor;
  }
  return rows.slice(0, 100);
}

async function listThreads(server, cwd, options) {
  if (!server || !server.started || !options || options.dir !== cwd || options.signal && options.signal.aborted) return [];
  var page = await server.send('thread/list', {
    cwd: cwd, limit: 50, archived: false, sourceKinds: ['cli'], sortKey: 'updated_at',
  }, 5000);
  if (!page || !Array.isArray(page.data)) return [];
  return page.data.filter(function (thread) {
    return thread && thread.cwd === cwd && thread.source === 'cli' && !thread.ephemeral &&
      !thread.parentThreadId && !thread.forkedFromId && !thread.agentRole && !thread.agentNickname &&
      !thread.archived && typeof thread.preview === 'string' && thread.preview.trim();
  }).map(function (thread) {
    return { sessionId: thread.id, cwd: cwd, title: thread.name || thread.preview,
      createdAt: thread.createdAt * 1000, updatedAt: thread.updatedAt * 1000 };
  });
}

function time(value) { return typeof value === 'number' ? value : Date.parse(value); }

async function listSessions(options) {
  var adapter = options.adapter;
  if (!adapter || !adapter.listSessions) return [];
  var muse = adapter.vendor === 'muse';
  // Muse uses a separate short-lived SDK connection. Only use an already
  // configured runtime and never initialise a new vendor during discovery.
  if (muse && (!adapter.binaryPath || !adapter.sdkPromise)) return [];
  var list = await adapter.listSessions({ dir: options.cwd, signal: options.signal, limit: 50 });
  return list.filter(function (row) {
    if (!row || row.parentSessionId || row.archived || row.sideFrom || row.forkedFrom ||
        row.kind && row.kind !== 'root' || row.createdByClient && row.createdByClient.name === 'clay') return false;
    if (muse && !row.firstUserPrompt && !row.turnCount) return false;
    return (muse ? row.workspaceRoot : row.cwd) === options.cwd;
  }).map(function (row) {
    var prompt = muse && typeof row.firstUserPrompt === 'string' && row.firstUserPrompt;
    return {
      id: row.sessionId, title: row.name || row.title || prompt,
      createdAt: time(row.createdAt || row.updatedAt), lastActivity: time(row.updatedAt),
      history: prompt ? [{ type: 'user_message', text: prompt.slice(0, 8192) }] : [],
    };
  });
}

module.exports = { listThreads: listThreads, listAcp: listAcp, listSessions: listSessions };
