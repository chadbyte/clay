// Bind a visible action to one live provider turn. Keep native IDs and query
// objects server-side. A queue revision alone cannot identify a running turn.
var crypto = require("node:crypto");
var targets = new WeakMap();

function target(session) {
  if (!session || !session.isProcessing || session._queryStarting || session.taskStopRequested ||
      session._workerAuthRequired || session._pendingMessageDrainPaused || session._runtimeRefreshRequested ||
      session._responseRecoveryStopPending || session._driverContinuationLease ||
      session.rateLimitResetsAt > Date.now() || session.abortController && session.abortController.signal.aborted) return null;
  var query = session.queryInstance;
  if (!query) return null;
  var turn = null;
  if (typeof query.getSteerTarget === "function" && typeof query.steerMessage === "function") {
    turn = query.getSteerTarget();
    if (!turn) return null;
  } else if (session.vendor !== "claude" || !session._awaitingTurnResult || typeof query.pushMessage !== "function") return null;
  var prior = targets.get(session);
  if (!prior || prior.query !== query || prior.turn !== turn || prior.generation !== session._sdkQueryGeneration) {
    prior = { query: query, turn: turn, generation: session._sdkQueryGeneration,
      public: { id: crypto.randomUUID(), images: !turn } };
    targets.set(session, prior);
  }
  return prior.public;
}

function matches(session, id, message) {
  var live = target(session);
  return !!live && live.id === id && (live.images || !message.images || !message.images.length);
}

function invalidate(session) { targets.delete(session); }

// Claude accepts streaming input through the bridge, which owns result
// accounting. A native steer belongs to the current turn and adds no result.
function deliver(session, id, sdk, text, images) {
  if (!matches(session, id, { images: images })) return false;
  var live = targets.get(session);
  if (live.turn) return live.query.steerMessage(live.turn, text, images);
  return sdk.pushMessage(session, text, images);
}

module.exports = { target: target, matches: matches, invalidate: invalidate, deliver: deliver };
