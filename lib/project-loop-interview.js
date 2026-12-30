var sessionHistory = require('./session-history');
var crypto = require("crypto");
var driverEligibility = require("./session-driver-eligibility");
var loopGuidance = require("./loop-guidance");

var MAX_OBJECTIVE = 20000;
var MAX_CRITERIA = 10;
var MAX_CRITERION = 1000;

function text(value, max) { return typeof value === "string" ? value.trim().substring(0, max) : ""; }
function criteria(value) { return (Array.isArray(value) ? value : []).slice(0, MAX_CRITERIA).map(function (item) { return text(item, MAX_CRITERION); }).filter(Boolean); }
function activeInterview(session) {
  var history = Array.isArray(session && session.history) ? session.history : [];
  var closed = new Set();
  for (var i = history.length - 1; i >= 0; i--) {
    var entry = history[i];
    if (!entry || !entry.interviewId) continue;
    if (entry.source === "loop_interview") return closed.has(entry.interviewId) ? null : entry;
    if (entry.source === "loop_interview_cancel" || entry.source === "loop_interview_close") closed.add(entry.interviewId);
  }
  return null;
}
function activeInterviewId(session) {
  var entry = activeInterview(session);
  return entry && entry.interviewId;
}
function validDraft(value) {
  if (!value || typeof value !== "object") return false;
  var checks = value.successCriteria === undefined ? [] : value.successCriteria;
  return (value.objective === undefined || typeof value.objective === "string" && value.objective.trim().length <= MAX_OBJECTIVE) &&
    Array.isArray(checks) && checks.length <= MAX_CRITERIA &&
    checks.every(function (item) { return typeof item === "string" && item.trim() && item.trim().length <= MAX_CRITERION && !/[\r\n]/.test(item.trim()); }) &&
    new Set(criteria(checks)).size === checks.length &&
    (value.maxMinutes === undefined || Number.isInteger(value.maxMinutes) && value.maxMinutes >= 1 && value.maxMinutes <= 1440) &&
    (value.maxContinuations === undefined || Number.isInteger(value.maxContinuations) && value.maxContinuations >= 1 && value.maxContinuations <= 100);
}
function brief(value) {
  if (!value || typeof value !== "object") return null;
  var objective = text(value.objective, MAX_OBJECTIVE);
  var successCriteria = criteria(value.successCriteria);
  if (!objective || successCriteria.length === 0) return null;
  return { version: 1, id: text(value.id, 200) || crypto.randomUUID(), objective: objective,
    successCriteria: successCriteria, maxContinuations: Math.max(1, Math.min(100, Math.floor(Number(value.maxContinuations) || 10))),
    maxMinutes: Math.max(1, Math.min(1440, Math.floor(Number(value.maxMinutes) || 60))), createdAt: Number(value.createdAt) || Date.now() };
}

function goalBrief(value) {
  if (!validDraft(value)) return null;
  var next = brief({ objective: value.objective, successCriteria: value.successCriteria,
    maxMinutes: value.maxMinutes, maxContinuations: value.maxContinuations });
  if (!next) return null;
  next.goal = true;
  return next;
}

function attachLoopInterview(ctx) {
  var sm = ctx.sm;
  var sendTo = ctx.sendTo;
  var autonomousRun = ctx.autonomousRun;
  function matches(session, msg) {
    return !!session && Number(msg.sessionId) === Number(session.localId) &&
      (!session.sessionOriginId || session.sessionOriginId === msg.sessionOriginId);
  }
  function eligible(session) { return !!(session && sessionHistory.isCurrent(session, sm.sessions) && !session.destroying && !ctx.isMate && (session.runtimeMode || session.mode) === "gui" && driverEligibility.isEligibleDriverSession(session) && !ctx.isDriverOperatedSession(session)); }
  function runActive(session) { return !!(session && session.autonomousRun && ["armed", "running", "reviewing", "waiting-worker", "waiting-user", "paused"].indexOf(session.autonomousRun.state) !== -1); }
  function hasInterview(session, requestId) {
    var history = Array.isArray(session && session.history) ? session.history : [];
    for (var i = history.length - 1; i >= 0; i--) if (history[i] && history[i].source === "loop_interview" && history[i].requestId === requestId) return true;
    return false;
  }
  function currentInterview(session) {
    return session.loopInterviewBrief && session.loopInterviewBrief.manual ? session.loopInterviewBrief.interviewId : activeInterviewId(session);
  }
  function interviewActive(session) {
    return !!currentInterview(session);
  }
  function startInterview(ws, msg) {
    var session = ctx.getSessionForWs(ws);
    var requestId = text(msg.requestId, 200);
    var result = { type: "loop_interview_start_result", sessionId: msg.sessionId, requestId: requestId, ok: false };
    if (!requestId || !matches(session, msg) || (ctx.canAccess && !ctx.canAccess(ws, session))) result.error = "This session is no longer available.";
    else if (hasInterview(session, requestId)) { result.ok = true; result.duplicate = true; }
    else if (!validDraft(msg)) result.error = "Check the objective, limits and up to ten distinct single-line checks.";
    else if (interviewActive(session) || session.loopInterviewBrief) result.error = "Finish or discard the current draft first.";
    else if (!eligible(session)) result.error = "Goals are available only in a Driver project chat.";
    else if (runActive(session)) result.error = "Finish the active goal before drafting another.";
    else if (session.isProcessing || session._queryStarting) result.error = "Wait for the current task to finish before starting a draft.";
    else {
      var priorHandoff = session.loopInterviewHandoff;
      session.loopInterviewHandoff = null;
      var objective = text(msg.objective, MAX_OBJECTIVE);
      var prompt = loopGuidance.interviewPrompt() + (objective ? "\nRequested outcome and constraints\n" + objective : "");
      var requestedChecks = criteria(msg.successCriteria);
      if (requestedChecks.length) prompt += "\nRequested checks\n" + requestedChecks.join("\n");
      if (Number.isInteger(msg.maxMinutes) && Number.isInteger(msg.maxContinuations)) {
        prompt += "\nUse " + msg.maxMinutes + " minutes and " + msg.maxContinuations + " continuations.";
      }
      var interviewId = crypto.randomUUID();
      var entry = { type: "user_message", text: "[Draft a goal]" + (objective ? "\n" + objective : ""), source: "loop_interview", interviewId: interviewId, requestId: requestId, _ts: Date.now() };
      entry.goalInput = { objective: objective, successCriteria: requestedChecks,
        maxMinutes: msg.maxMinutes || 60, maxContinuations: msg.maxContinuations || 10 };
      var recorded = sessionHistory.append(session, entry);
      if (sm.saveSessionFile(session) === false) {
        sessionHistory.removeLast(session, recorded);
        session.loopInterviewHandoff = priorHandoff;
        sendTo(ws, Object.assign({}, result, { error: "Could not save the draft. No request was sent." }));
        return true;
      }
      publish(session);
      ctx.sendToSession(session.localId, entry);
      session.isProcessing = true;
      ctx.onProcessingChanged();
      ctx.sendToSession(session.localId, { type: "status", status: "processing" });
      function canDeliver() {
        return eligible(session) && currentInterview(session) === interviewId && !session.loopInterviewBrief &&
          !runActive(session) && (!ctx.canAccess || ctx.canAccess(ws, session));
      }
      var generation = session._queryGeneration;
      function failed(error) {
        if (!sessionHistory.isCurrent(session, sm.sessions) || session._queryGeneration !== generation ||
            currentInterview(session) !== interviewId || session.loopInterviewBrief || runActive(session)) return;
        session.isProcessing = false;
        ctx.onProcessingChanged();
        ctx.sendToSession(session.localId, { type: "status", status: "idle" });
        if (ctx.getSessionForWs(ws) === session) sendTo(ws, Object.assign({}, result, {
          error: "Goal drafting could not start. " + (error && error.message || "Write the goal yourself or discard the draft.")
        }));
      }
      try {
        var started = ctx.sdk.startQuery(session, prompt, null, ctx.ensureProjectAccessForSession(session), canDeliver);
        generation = session._queryGeneration;
        Promise.resolve(started).then(function (accepted) {
          if (accepted === false) failed();
          else if (ctx.getSessionForWs(ws) === session) sendTo(ws, Object.assign({}, result, { ok: true }));
        }, failed);
      } catch (error) {
        generation = session._queryGeneration;
        failed(error);
      }
      return true;
    }
    ctx.sendTo(ws, result);
    return true;
  }
  function publish(session) {
    var pending = !session.loopInterviewBrief && activeInterview(session);
    sm.sendToSession(session, { type: "loop_interview_brief", sessionId: session.localId,
      sessionOriginId: session.sessionOriginId || null, interviewId: currentInterview(session),
      goalInput: pending && pending.goalInput || null, brief: session.loopInterviewBrief || null });
  }
  function propose(session, interviewId, args) {
    if (!eligible(session) || runActive(session) || session.loopInterviewBrief || !interviewId || currentInterview(session) !== interviewId) return Promise.resolve({ content: [{ type: "text", text: JSON.stringify({ status: "rejected", reason: "propose_loop is stale or unavailable outside the current Driver drafting session." }) }] });
    var requested = activeInterview(session).goalInput;
    var next = goalBrief(args);
    if (next && requested) {
      next.maxMinutes = requested.maxMinutes;
      next.maxContinuations = requested.maxContinuations;
    }
    if (!next) return Promise.resolve({ content: [{ type: "text", text: JSON.stringify({ status: "rejected", reason: "Provide an objective and at least one success criterion." }) }] });
    next.interviewId = interviewId;
    session.loopInterviewBrief = next;
    if (sm.saveSessionFile(session) === false) {
      session.loopInterviewBrief = null;
      return Promise.resolve({ content: [{ type: "text", text: JSON.stringify({ status: "rejected", reason: "Could not save the goal." }) }] });
    }
    publish(session);
    return Promise.resolve({ content: [{ type: "text", text: JSON.stringify({ status: "proposed", brief: next }) }] });
  }
  function getToolDefs(session) {
    if (!eligible(session) || runActive(session) || !interviewActive(session) || session.loopInterviewBrief) return [];
    var interviewId = currentInterview(session);
    return [{ name: "propose_loop", queryBound: true, description: "Draft a bounded goal for human review. This never starts execution or changes permissions.", inputSchema: { type: "object", properties: {
      objective: { type: "string" }, successCriteria: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 10 },
      maxContinuations: { type: "integer", minimum: 1, maximum: 100 }, maxMinutes: { type: "integer", minimum: 1, maximum: 1440 }
    }, required: ["objective", "successCriteria"], additionalProperties: false }, handler: function (args) { return propose(session, interviewId, args || {}); } }];
  }
  function handleMessage(ws, msg) {
    if (msg.type === "loop_interview_state") {
      var stateSession = ctx.getSessionForWs(ws);
      if (matches(stateSession, msg) && (!ctx.canAccess || ctx.canAccess(ws, stateSession))) publish(stateSession);
      return true;
    }
    if (msg.type === "loop_interview_start") return startInterview(ws, msg);
    if (["goal_draft", "loop_interview_start_run", "loop_interview_edit", "loop_interview_cancel"].indexOf(msg.type) === -1) return false;
    var session = ctx.getSessionForWs(ws);
    function reject(error) {
      sendTo(ws, { type: msg.type + "_result", ok: false, sessionId: msg.sessionId, requestId: text(msg.requestId, 200), error: error });
      return true;
    }
    if (!matches(session, msg) || (ctx.canAccess && !ctx.canAccess(ws, session)) || !eligible(session)) return reject("This session is no longer available.");
    var prior = session.loopInterviewBrief;
    if (msg.type !== "loop_interview_start_run") {
      if (runActive(session)) return reject("Finish the active run first.");
      if (prior && (msg.type === "goal_draft" || msg.proposalId !== prior.id || msg.version !== prior.version)) return reject("The brief changed. Review the latest version.");
      if (!prior && (msg.type === "loop_interview_edit" || (msg.interviewId || null) !== currentInterview(session))) return reject("This draft has changed.");
      var draft = null;
      if (msg.type !== "loop_interview_cancel") {
        draft = goalBrief(msg.brief);
        if (!draft) return reject("Enter an objective, 1–10 distinct single-line checks and valid limits.");
        draft.manual = prior ? prior.manual === true : true;
        draft.interviewId = prior ? prior.interviewId : crypto.randomUUID();
        if (prior) {
          draft.id = prior.id;
          draft.version = prior.version + 1;
          draft.createdAt = prior.createdAt;
        }
      }
      var closed = null;
      if (activeInterviewId(session) && (!draft || draft.manual)) {
        var cancelEntry = { type: "loop_interview_cancel", source: "loop_interview_cancel", interviewId: activeInterviewId(session), _ts: Date.now() };
        closed = sessionHistory.append(session, cancelEntry);
      }
      session.loopInterviewBrief = draft;
      if (sm.saveSessionFile(session) === false) {
        session.loopInterviewBrief = prior;
        if (closed) sessionHistory.removeLast(session, closed);
        return reject("Could not save the goal. Your previous draft is unchanged.");
      }
      publish(session);
      return true;
    }
    if (!text(msg.requestId, 200)) return reject("Missing start request.");
    var proposal = session.loopInterviewBrief;
    if (!proposal || proposal.interviewId !== currentInterview(session) || text(msg.proposalId, 200) !== proposal.id || Number(msg.version) !== Number(proposal.version)) {
      sendTo(ws, { type: "loop_interview_start_run_result", ok: false, sessionId: session.localId, requestId: text(msg.requestId, 200), error: "This goal is stale or no longer pending." });
      return true;
    }
    autonomousRun.startApprovedBrief(ws, session, proposal, text(msg.requestId, 200), function () {
      return !!(ctx.getSessionForWs(ws) === session && (!ctx.canAccess || ctx.canAccess(ws, session)) && eligible(session) && session.loopInterviewBrief && session.loopInterviewBrief.id === proposal.id && Number(session.loopInterviewBrief.version) === Number(proposal.version) && session.loopInterviewBrief.interviewId === currentInterview(session));
    }).then(function (ok) {
      if (ok && sessionHistory.isCurrent(session, sm.sessions) && session.loopInterviewBrief === proposal) {
        var closeEntry = { type: "loop_interview_close", source: "loop_interview_close", interviewId: proposal.interviewId, proposalId: proposal.id, proposalVersion: proposal.version, _ts: Date.now() };
        sessionHistory.append(session, closeEntry);
        sm.appendToSessionFile(session, closeEntry);
        session.loopInterviewBrief = null;
        sm.saveSessionFile(session);
        publish(session);
      }
    }).catch(function (error) {
      sendTo(ws, { type: "loop_interview_start_run_result", ok: false, sessionId: session.localId, requestId: text(msg.requestId, 200), error: error.message || String(error) });
    });
    return true;
  }
  return { getToolDefs: getToolDefs, handleMessage: handleMessage };
}

module.exports = { attachLoopInterview: attachLoopInterview, brief: brief, activeInterviewId: activeInterviewId };
