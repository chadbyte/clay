var provenance = require('./session-provenance');
var termination = require('./yoke/force-termination').retirement;
var crypto = require('crypto');
var identities = new WeakMap();
function identity(object) {
  if (!object || typeof object !== 'object') return null;
  if (!identities.has(object)) identities.set(object, crypto.randomUUID());
  return identities.get(object);
}
// Keep the exact query and Worker set private while binding a confirmation to them.
function revision(scope) {
  var keys = scope.map(function (target) {
    return [identity(target), identity(target.queryInstance), target.sessionOriginId, target.vendor,
      target._queryGeneration, target._sdkQueryGeneration, target._powerTurn, !!target._queryStarting];
  });
  return crypto.createHash('sha256').update(JSON.stringify(keys)).digest('base64url');
}
function targets(sm, session) {
  return [session].concat(provenance.isWorker(session) ? [] : provenance.ownedWorkersByDriver(Array.from(sm.sessions.values()))[session.localId] || []);
}
function one(sm, session) {
  if (session._queryStarting) return { supported: false, reason: 'Force termination is unavailable while this runtime is starting' };
  return typeof sm.getForceStopSupport === 'function' ? sm.getForceStopSupport(session) : termination.support(session.vendor || sm.defaultVendor, session.queryInstance);
}
// An inactive generation has no query to disconnect, but still needs a queue barrier.
function idle(session) {
  return !session.queryInstance && !session._queryStarting && !session.isProcessing && !session._awaitingTurnResult &&
    !session.abortController && !session._responseRecoveryStopPending && !session._pendingMessageClaimId &&
    !session.worker && !session._adapterWorkerState && !(session.pendingPush || []).length &&
    (session.runtimeMode || session.mode || 'gui') === 'gui';
}
function describe(sm, session, owned) {
  var scope = owned ? [session].concat(owned) : targets(sm, session);
  return Object.assign({}, capability(sm, session, scope), { revision: revision(scope) });
}
function capability(sm, session, scope) {
  var active = scope.filter(function (target) { return !idle(target); });
  if (!active.length) return one(sm, session);
  var connection = false;
  for (var i = 0; i < active.length; i++) {
    var state = one(sm, active[i]);
    if (!state.supported) return { supported: false, reason: state.reason + (active[i] === session ? '' : ' (owned Worker)') };
    if (state.scope === 'query-connection') connection = true;
  }
  return { supported: true, scope: connection ? 'query-connection' : 'query-runtime', externalEffects: 'unconfirmed' };
}
module.exports = { revision: revision, targets: targets, idle: idle, one: one, describe: describe };
