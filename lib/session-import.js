var crypto = require('node:crypto');
var fs = require('node:fs');
var history = require('./session-history');
var registry = require('./yoke/vendor-registry').VENDOR_REGISTRY;

// Scope new deletions to the provider. Older records had no provider field.
function key(vendor, id) {
  return (vendor || 'claude') + ':' + id;
}
function attach(ctx) {
  // A newly created CLI session often receives its title just after the first
  // user record. Only follow recent imports while Clay has not edited them.
  var recent = new WeakMap();
  function pending(session) {
    var entry = recent.get(session);
    if (!entry) return false;
    if (entry.until < Date.now() || session.title !== entry.title || session.titleManuallySet ||
        session.isProcessing || session.queryInstance || session.terminalId != null) {
      recent.delete(session);
      return false;
    }
    return true;
  }
  function state(vendor, includeRecent) {
    var known = new Set(), deleted = new Set();
    ctx.sessions.forEach(function (session) {
      if (session.cliSessionId && (session.vendor || 'claude') === vendor &&
          (includeRecent || !pending(session))) known.add(session.cliSessionId);
    });
    var prefix = key(vendor, '');
    ctx.deleted.forEach(function (entry) {
      if (!entry.includes(':')) deleted.add(entry);
      else if (entry.startsWith(prefix)) deleted.add(entry.slice(prefix.length));
    });
    return { known: known, deleted: deleted };
  }
  function visibilityFor(ownerId) {
    if (ctx.isMate || typeof ownerId !== 'string' || !ownerId.trim()) return 'private';
    if (typeof ctx.getImportAccess !== 'function') return 'private';
    try {
      var access = ctx.getImportAccess();
      if (access && !access.error && !access.isMate && !access.lifecycleExecutionPaused && !access.ownershipRecovery
          && access.ownerId === ownerId && access.importedSessionVisibility === 'inherit'
          && access.sessionVisibilityDefault === 'shared') return 'shared';
    } catch (error) { /* Adoption can continue privately without verified access. */ }
    return 'private';
  }
  function adopt(vendor, rows, ownerId) {
    if (!Object.hasOwn(registry, vendor) || ctx.isMate) return 0;
    var snapshot = state(vendor, true), added = 0, updated = false, watching = new Map();
    // A query may have started while the provider was listing its files.
    // Wait until Clay knows the ID before considering an apparent orphan.
    for (var existing of ctx.sessions.values()) {
      if (existing.vendor === vendor && existing.ownerId === ownerId && pending(existing)) {
        watching.set(existing.cliSessionId, existing);
      }
      if (!existing.cliSessionId && (existing.isProcessing || existing.queryInstance) &&
          (!existing.vendor || existing.vendor === vendor)) return 0;
    }
    for (var row of rows) {
      if (row.vendor !== vendor || snapshot.deleted.has(row.id)) continue;
      var prior = watching.get(row.id);
      if (prior && prior.title !== row.title && row.lastActivity >= prior.lastActivity) {
        var previous = prior.title;
        var activity = prior.lastActivity;
        prior.title = row.title;
        prior.lastActivity = row.lastActivity;
        if (ctx.save(prior)) {
          recent.get(prior).title = row.title;
          updated = true;
        } else {
          prior.title = previous;
          prior.lastActivity = activity;
        }
      }
      if (snapshot.known.has(row.id)) continue;
      var record = vendor === 'claude' ? row.id :
        'external-' + vendor + '-' + crypto.createHash('sha256').update(row.id).digest('hex');
      if (fs.existsSync(ctx.file(record))) continue;
      var session = ctx.create({
        cliSessionId: row.id, vendor: vendor, sessionVisibility: visibilityFor(ownerId), ownerId: ownerId,
        mode: registry[vendor].terminalResumeCommand ? 'tui' : 'gui',
      });
      session.adopted = true;
      session._importCwd = ctx.importCwd;
      session._sessionRecordId = record;
      session.title = row.title;
      session.createdAt = row.createdAt;
      session.lastActivity = row.lastActivity;
      if (row.history && row.history.length) history.replace(session, row.history);
      if (!ctx.save(session)) {
        history.retire(session);
        ctx.sessions.delete(session.localId);
        continue;
      }
      try {
        var date = new Date(row.lastActivity);
        fs.utimesSync(ctx.file(record), date, date);
      } catch (error) { /* The session is saved even if timestamps cannot be restored. */ }
      if (row.lastActivity >= Date.now() - 120000) {
        recent.set(session, { until: Date.now() + 120000, title: session.title });
      }
      snapshot.known.add(row.id);
      added++;
    }
    if (added || updated) ctx.broadcast();
    return added;
  }
  return { state: state, adopt: adopt, visibilityFor: visibilityFor };
}
module.exports = { key: key, attach: attach };
