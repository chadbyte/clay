var registry = require('./vendor-registry').VENDOR_REGISTRY;
var native = require('./discover-native');

function sourcesFor(vendor, adapter) {
  var entry = registry[vendor];
  if (!entry || !entry.sessionDiscovery) return [];
  if (entry.sessionDiscovery === 'claude-files') return [require('./discover-claude')];
  if (entry.sessionDiscovery === 'codex-rollouts') {
    return adapter && adapter.listSessions ? [require('./discover-codex'), native] : [require('./discover-codex')];
  }
  var local = require('./discover-local')[vendor];
  var sources = local ? [{ listSessions: function (options) {
    return require('./session-scan-queue').scan(vendor, options);
  } }] : [];
  if (adapter && adapter.listSessions && ['acp', 'msp'].includes(entry.sessionDiscovery)) sources.push(native);
  return sources;
}

function tracksWithoutAdapter(vendor) {
  return registry[vendor].sessionDiscovery === 'claude-files';
}

function normalise(row, vendor) {
  if (!row || typeof row.id !== 'string' || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,159}$/.test(row.id)) return null;
  if (typeof row.title !== 'string' || !row.title.trim()) return null;
  var title = row.title.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 160);
  if (!title) return null;
  var time = Date.now();
  var last = Number.isFinite(row.lastActivity) && row.lastActivity > 0 ? Math.min(time, row.lastActivity) : time;
  var created = Number.isFinite(row.createdAt) && row.createdAt > 0 ? Math.min(last, row.createdAt) : last;
  return { vendor: vendor, id: row.id, title: title, createdAt: created, lastActivity: last, history: readSession(row) };
}

// Copy only passive display text. A transcript must never inject a Clay
// permission, tool, identity, or lifecycle event into a restored session.
function readSession(row) {
  var history = [], left = 256 * 1024;
  if (Array.isArray(row.history)) {
    for (var item of row.history.slice(0, 300)) {
      if (!item || !['user_message', 'delta'].includes(item.type) || typeof item.text !== 'string') continue;
      if (item.text.length > left) break;
      history.push({ type: item.type, text: item.text });
      left -= item.text.length;
    }
  }
  return history;
}

async function listSessions(vendor, options) {
  var rows = [], seen = new Set();
  for (var source of sourcesFor(vendor, options.adapter)) {
    if (options.signal.aborted) return [];
    var result;
    try { result = await source.listSessions(options); }
    catch (error) { continue; }
    if (!Array.isArray(result)) continue;
    for (var value of result) {
      var row = normalise(value, vendor);
      if (!row || seen.has(row.id) || options.known.has(row.id) || options.deleted.has(row.id)) continue;
      seen.add(row.id);
      rows.push(row);
      if (rows.length === 100) return rows;
    }
  }
  return rows;
}

function watchSessions(vendor, options, refresh) {
  var stops = [];
  sourcesFor(vendor, options.adapter).forEach(function (source) {
    if (!source.watchSessions) return;
    try {
      var stop = source.watchSessions(options, refresh);
      if (typeof stop === 'function') stops.push(stop);
    } catch (error) { /* Reconcile on the next poll if a directory does not exist yet. */ }
  });
  return function () { stops.forEach(function (stop) { stop(); }); };
}

// Only the normal user-message path may start a resumed query.
async function resumeSession(adapter, session, options) {
  if (!adapter || !session.vendor || session.vendor !== adapter.vendor ||
      !session.cliSessionId || session.cliSessionId !== options.resumeSessionId) {
    throw new Error('The original provider or conversation is unavailable.');
  }
  return adapter.createQuery(Object.assign({}, options, { requireExistingSession: true }));
}

module.exports = { tracksWithoutAdapter: tracksWithoutAdapter, resumeSession: resumeSession, listSessions: listSessions, watchSessions: watchSessions, readSession: readSession, sourcesFor: sourcesFor };
