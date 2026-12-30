var pairMcp = require("./session-pair-mcp-server"); var { attachPairFactory } = require("./session-pair-factory"), { attachPairLifecycle } = require("./project-pair-lifecycle"), { attachPairTurnControl } = require("./session-pair-turn-control");
var driverEligibility = require("./session-driver-eligibility"), { attachWorkerPermission } = require("./project-worker-permission"), { attachWorkerProposal } = require("./project-worker-proposal");
var attachSessionPairPrompt = require("./project-session-pair-prompt").attachSessionPairPrompt;
var attachPairCloseTransaction = require("./project-pair-close-transaction").attachPairCloseTransaction;
var { attachPairMessage } = require("./project-pair-message"), { attachPairTaskControl } = require("./project-pair-task-control"), stopAutonomous = require("./project-pair-autonomous-stop").stopAutonomousWork, stopOwned = require("./project-pair-owned-stop").stopOwnedPair;
var pairHistory = require("./session-pair-history"), responseText = pairHistory.responseText, errorSince = pairHistory.errorSince, recentTurns = pairHistory.recentTurns, operationFingerprint = require("./session-pair-operation").fingerprint;
var beginPairQuery = require("./session-pair-query-start").beginPairQuery, attachPairResultPipeline = require("./project-pair-result-pipeline").attachPairResultPipeline;
var pairTarget = require("./session-pair-target"), splitRoles = require("./session-split-group-roles"), stopAllWorkers = require("./project-pair-global-stop").stopAllWorkers;
function toolResult(value) { return Promise.resolve({ content: [{ type: "text", text: JSON.stringify(value) }] }); } function toolError(err) { return Promise.resolve({ content: [{ type: "text", text: "Error: " + (err.message || err) }], isError: true }); }
function attachSessionPair(ctx) {
  var sm = ctx.sm, store = ctx.splitStore, workerProposal, workerPermission, lifecycle, taskControl, closeTransaction;
  var turnControl = attachPairTurnControl({ sm: sm, splitStore: store }), resultCapture;
  function targetOptions(options) { return Object.assign({}, options || {}, { multiWorkerFeature: ctx.multiWorkerFeature }); }
  function groupAndPartner(caller, missingPairMessage) {
    var args = arguments[2];
    var options = arguments[3];
    if (!caller) throw new Error("partner tools require a session-bound tool server");
    if (sm.sessions.get(caller.localId) !== caller) {
      throw new Error("this session is no longer live; the partner tools are bound to an exact session");
    }
    var group = store.groupForMember(caller.localId);
    if (!group) throw new Error(missingPairMessage || "this session is not in a split group");
    var target = pairTarget.resolveGroupTarget(sm, group, caller, args, targetOptions(options));
    if (options && options.mutation && !options.structural && !options.cancelQueued && target.partner && target.partner._workerHumanStopped) {
      throw new Error("The human stopped this Worker. Wait for the next human turn in the Driver.");
    }
    return target;
  }
  function rolesFor(session) {
    return pairTarget.rolesFor(sm, store, session);
  }
  var pairMessage = attachPairMessage({
    sm: sm,
    getSdk: ctx.getSdk,
    resolvePair: function (caller, args) { return groupAndPartner(caller, null, args, { mutation: true }); },
    turnControl: turnControl,
  });
  taskControl = attachPairTaskControl({
    sm: sm, resolvePair: function (caller, args, options) { return groupAndPartner(caller, null, args, options); }, rolesFor: rolesFor, turnControl: turnControl,
    sendFollowup: function (args, caller) { return sendToPartner(args, caller); },
  });
  function broadcastDelegation(group, caller, partner, active) {
    var message = { type: "split_delegation", groupId: group.id, from: caller.localId,
      to: partner.localId, active: !!active };
    if (typeof ctx.broadcastDelegation === "function") ctx.broadcastDelegation(group, message);
    else ctx.send(message);
  }
  function finishDelegation(group, caller, partner, token) {
    if (partner._pairDelegation !== token) return;
    delete partner._pairDelegation;
    delete partner._delegatedBy;
    broadcastDelegation(group, caller, partner, false);
  }
  function completeInterruptedTask(partner, caller, token) {
    if (!token) return null;
    return taskControl.complete(partner, caller, token, "interrupted",
      responseText(partner.history || [], token.startIndex), null);
  }
  function resumeDriverWithMessage(caller, text, meta) {
    if (!caller || caller.destroying) return false;
    if (turnControl.blockedReason(caller)) return false;
    var record = {
      type: "user_message",
      text: text,
      _internal: true,
    };
    if (meta) {
      var keys = Object.keys(meta);
      for (var i = 0; i < keys.length; i++) record[keys[i]] = meta[keys[i]];
    }
    sm.sendAndRecord(caller, record);
    caller.lastActivity = Date.now();
    var sdk = ctx.getSdk();
    if (!sdk) {
      sm.sendAndRecord(caller, { type: "error", text: "Could not resume the Driver: SDK bridge is not ready" });
      return false;
    }
    if (!caller.isProcessing) {
      caller.isProcessing = true;
      caller.sentToolResults = {};
      ctx.onProcessingChanged();
      sm.sendToSession(caller, { type: "status", status: "processing" });
    }
    if (!sdk.pushMessage(caller, text)) {
      beginPairQuery({ sdk: sdk, sm: sm, linuxUser: ctx.getLinuxUserForSession(caller), onProcessingChanged: ctx.onProcessingChanged }, caller, text);
    }
    sm.broadcastSessionList();
    return true;
  }
  function resumeDriverWithResult(caller, partner, token) {
    if (!token.detached || token.delivered || caller.destroying) return false;
    token.delivered = true;
    var failure = token.failure || null;
    var response = token.response || "";
    var text;
    if (token.interrupted) {
      text = "[Split Worker execution interrupted] The user interrupted the Split Worker mid-turn. Its work is PARTIAL and unverified — do not treat it as finished. Review what was done and decide next steps with the user.";
    } else {
      text = "A Split Worker task delegated through send_to_partner has finished.\n\n" +
        "Original task:\n" + token.message + "\n\n" +
        (failure ? "Split Worker error:\n" + failure : "Split Worker result:\n" + (response || "(No text response was recorded.)")) +
        "\n\nReview the result, verify it as needed, and continue the task.";
    }
    return resumeDriverWithMessage(caller, text, {
      partnerResult: true,
      partnerSessionId: partner.localId,
    });
  }
  function requestDetach(worker) {
    var token = worker && worker._pairDelegation;
    if (!token || token.detached || token.detachRequested) return false;
    if (token.outboxKey && ctx.resultOutbox && !ctx.resultOutbox.setRoute(token.outboxKey, "callback").ok) return false;
    token.wait = false; token.detachRequested = true;
    return true;
  }
  function handleTurnDone(partner) {
    var token = partner && partner._pairDelegation;
    if (!token) return false;
    if (token._capturePending || token._captureComplete) return false;
    if (!taskControl.matchesGeneration(partner, token)) return false;
    var group = store.groupForMember(partner.localId);
    if (!group || group.id !== token.groupId || group.members.indexOf(token.from) === -1) return false;
    var caller = sm.sessions.get(token.from);
    if (!caller || caller.ownerId !== partner.ownerId) return false;
    var liveRoles = splitRoles.resolveLiveRoles(sm, group);
    if (group.pair && (!liveRoles || liveRoles.driver !== caller || liveRoles.workers.indexOf(partner) === -1)) {
      finishDelegation(group, caller, partner, token);
      return false;
    }
    token.response = responseText(partner.history || [], token.startIndex);
    token.failure = errorSince(partner.history || [], token.startIndex);
    token.interrupted = !token.failure && !!partner._lastTurnInterrupted;
    if (token.interrupted) taskControl.ensureSystemInterruption(partner, token);
    var outcome = taskControl.complete(partner, caller, token, token.failure ? "failed" : (token.interrupted ? "interrupted" : "completed"), token.response, token.failure);
    return resultCapture.capture(caller, partner, token, outcome);
  }
  function waitForPartner(group, caller, partner, token, timeoutSeconds) {
    return new Promise(function (resolve, reject) {
      var deadline = Date.now() + timeoutSeconds * 1000;
      var timer = setInterval(function () {
        var currentGroup = store.groupForMember(caller.localId);
        var exactTarget = splitRoles.matchesLiveTarget(sm, currentGroup, caller, partner);
        if (!currentGroup || currentGroup.id !== group.id || !exactTarget) {
          clearInterval(timer);
          finishDelegation(group, caller, partner, token);
          reject(new Error("the split group was dissolved while waiting for the partner"));
          return;
        }
        if (!partner.isProcessing && !partner._queryStarting) {
          clearInterval(timer);
          if (!taskControl.matchesGeneration(partner, token)) return reject(new Error("the delegated task no longer matches this Worker generation"));
          var failure = errorSince(partner.history || [], token.startIndex);
          var interrupted = !failure && !!partner._lastTurnInterrupted;
          var response = responseText(partner.history || [], token.startIndex);
          if (interrupted) taskControl.ensureSystemInterruption(partner, token);
          var outcome = taskControl.complete(partner, caller, token, failure ? "failed" : (interrupted ? "interrupted" : "completed"), response, failure);
          resultCapture.capture(caller, partner, token, outcome);
          resolve({
            status: token._capturePending ? "capture_pending" : (failure ? "error" : (outcome.status === "completed" ? "complete" : outcome.status)),
            taskId: token.taskId,
            generation: token.generation,
            response: response,
            error: failure || undefined,
            outcome: outcome,
          });
          return;
        }
        if (Date.now() >= deadline || token.detachRequested) {
          clearInterval(timer);
          var routed = token.outboxKey && ctx.resultOutbox ? ctx.resultOutbox.setRoute(token.outboxKey, "callback") : { ok: true };
          if (!routed.ok) {
            monitorPartner(group, caller, partner, token);
            resolve({ status: "capture_pending", taskId: token.taskId, generation: token.generation, response: responseText(partner.history || [], token.startIndex), error: routed.error });
            return;
          }
          token.wait = false; token.detached = true;
          monitorPartner(group, caller, partner, token);
          resolve({ status: "running", taskId: token.taskId, generation: token.generation, response: responseText(partner.history || [], token.startIndex), hint: "The completed result will be pushed back automatically. Use read_partner only for a requested status, concrete failure or stall diagnosis, or capacity/queue decision; do not poll routinely." });
        }
      }, 500);
    });
  }
  function monitorPartner(group, caller, partner, token) {
    var timer = setInterval(function () {
      var currentGroup = store.groupForMember(caller.localId);
      var exactTarget = splitRoles.matchesLiveTarget(sm, currentGroup, caller, partner);
      if (!currentGroup || currentGroup.id !== group.id || !exactTarget || (!partner.isProcessing && !partner._queryStarting)) {
        clearInterval(timer);
        if (currentGroup && currentGroup.id === group.id && exactTarget) handleTurnDone(partner);
        else finishDelegation(group, caller, partner, token);
      }
    }, 500);
    if (timer && typeof timer.unref === "function") timer.unref();
  }
  async function sendToPartner(args, caller) {
    try {
      if (caller && caller._delegatedBy) throw new Error("delegated turns cannot delegate to another session");
      var resolved = groupAndPartner(caller,
        "send_to_partner requires an exact existing Driver/Split Worker pair; call propose_worker while unpaired", args, { mutation: true });
      var message = typeof args.message === "string" ? args.message.trim() : "";
      if (!message) throw new Error("message is required");
      turnControl.assertWorkerAction(caller);
      var wait = args.wait === true;
      var timeout = Number.isFinite(args.timeoutSeconds) ? Math.floor(args.timeoutSeconds) : 300;
      timeout = Math.max(1, Math.min(900, timeout));
      var partner = resolved.partner;
      if (partner._pairDelegation) throw new Error("the partner is already handling a delegated task");
      delete partner._pairInterruption; delete partner._lastInterruptedPairTask;
      var task = taskControl.begin(partner, caller, message, args.taskId);
      var token = Object.assign(task, { from: caller.localId, groupId: resolved.group.id, startIndex: partner.history.length, wait: wait });
      var started = resultCapture.begin(caller, partner, token, message, ctx.projectSlug);
      if (!started.ok) {
        token._retainOnError = true; partner._pairDelegation = token; partner._delegatedBy = caller.localId;
        sm.sendAndRecord(caller, { type: "error", text: "The Split Worker task was not dispatched because its durable completion record could not be created: " + started.error });
        return toolError(new Error(started.error));
      }
      partner._pairDelegation = token;
      partner._delegatedBy = caller.localId;
      sm.sendAndRecord(partner, {
        type: "user_message",
        text: message,
        delegated: true,
        delegatedBy: caller.localId,
        delegatedByTitle: caller.title || "Driver",
        delegatedByVendor: caller.vendor || "claude",
        delegatedTaskId: token.taskId,
        delegatedGeneration: token.generation,
      });
      partner.lastActivity = Date.now();
      partner.sentToolResults = {};
      broadcastDelegation(resolved.group, caller, partner, true);
      var sdk = ctx.getSdk();
      if (!sdk) throw new Error("SDK bridge is not ready");
      partner._workerAuthRequired = false;
      if (partner._forceStopRevision && !partner.isProcessing && !partner._queryStarting && !partner.queryInstance) partner.taskStopRequested = false;
      if (!partner.isProcessing) {
        partner.isProcessing = true;
        ctx.onProcessingChanged();
        sm.sendToSession(partner, { type: "status", status: "processing" });
      }
      var runtimeMessage = "[Split Worker taskId=" + token.taskId + " generation=" + (token.generation === null ? "unknown" : token.generation) + "]\n" + message + "\n\nBefore finishing, call report_partner_outcome with this exact taskId and only Worker-observed evidence.";
      if (!sdk.pushMessage(partner, runtimeMessage)) {
        partner._queryStartTs = Date.now();
        Promise.resolve(sdk.startQuery(partner, runtimeMessage, undefined, ctx.getLinuxUserForSession(partner))).catch(function (err) {
          partner.isProcessing = false;
          sm.sendAndRecord(partner, { type: "error", text: err.message || String(err) });
        });
      }
      sm.broadcastSessionList();
      if (!wait) {
        token.detached = true;
        monitorPartner(resolved.group, caller, partner, token);
        return toolResult({ status: "running", partnerId: partner.localId, taskId: token.taskId, generation: token.generation, hint: "The completed result will be pushed back automatically. Use read_partner only for a requested status, concrete failure or stall diagnosis, or capacity/queue decision; do not poll routinely." });
      }
      if (!partner.isProcessing && !partner._queryStarting) {
        if (!taskControl.matchesGeneration(partner, token)) return toolError(new Error("the delegated task no longer matches this Worker generation"));
        var immediateFailure = errorSince(partner.history || [], token.startIndex);
        var immediateResponse = responseText(partner.history || [], token.startIndex);
        var immediateOutcome = taskControl.complete(partner, caller, token, immediateFailure ? "failed" : "completed", immediateResponse, immediateFailure);
        var immediateCapture = resultCapture.capture(caller, partner, token, immediateOutcome);
        if (!immediateCapture && token._capturePending) return toolError(new Error("The completed Split Worker result could not be durably captured yet."));
        return toolResult({
          status: immediateFailure ? "error" : (immediateOutcome.status === "completed" ? "complete" : immediateOutcome.status),
          taskId: token.taskId,
          generation: token.generation,
          response: immediateResponse,
          error: immediateFailure || undefined,
          outcome: immediateOutcome,
        });
      }
      var completed = await waitForPartner(resolved.group, caller, partner, token, timeout);
      return toolResult(completed);
    } catch (e) {
      if (caller) {
        var group = store.groupForMember(caller.localId);
        if (group) {
          var failedRoles = splitRoles.resolveLiveRoles(sm, group);
          var failedTarget = failedRoles && splitRoles.resolveWorkerTarget(failedRoles.role, args && args.workerId);
          var partner = failedTarget && failedTarget.ok ? sm.sessions.get(failedTarget.workerId) : null;
          if (partner && partner._pairDelegation && partner._pairDelegation.from === caller.localId && !partner.isProcessing && !partner._pairDelegation._retainOnError) {
            finishDelegation(group, caller, partner, partner._pairDelegation);
          }
        }
      }
      return toolError(e);
    }
  }
  function readPartner(args, caller) {
    try {
      var resolved = groupAndPartner(caller, null, args, { readOnly: true });
      var count = Number.isFinite(args.lastTurns) ? Math.floor(args.lastTurns) : 1;
      count = Math.max(0, Math.min(5, count));
      var payload = {
        status: resolved.partner.isProcessing ? "running" : (resolved.partner._lastTurnInterrupted ? "interrupted" : "idle"),
        partnerId: resolved.partner.localId,
        title: resolved.partner.title || "New Session",
        turns: count > 0 ? recentTurns(resolved.partner, count) : [],
      };
      payload.capacity = lifecycle.optionalStatus(caller, args);
      return toolResult(payload);
    } catch (e) {
      return toolError(e);
    }
  }
  function interruptPartner(args, caller) {
    try {
      var resolved = groupAndPartner(caller, null, args, { mutation: true });
      var partner = resolved.partner;
      if (!partner.isProcessing && !partner._queryStarting) {
        return toolResult({ status: "idle", partnerId: partner.localId, title: partner.title || "New Session" });
      }
      taskControl.markInterruption(partner, "driver", args.reason || "The Driver interrupted the active task.");
      partner.taskStopRequested = true;
      if (partner.abortController) partner.abortController.abort();
      return toolResult({ status: "interrupting", partnerId: partner.localId, title: partner.title || "New Session" });
    } catch (e) {
      return toolError(e);
    }
  }
  function closeWorker(args, caller) {
    return closeTransaction.close(args, caller);
  }
  function closePartner(args, caller) {
    try {
      return toolResult(closeWorker(args, caller));
    } catch (e) {
      return toolError(e);
    }
  }
  function handleWorkerStop(worker) {
    worker._workerHumanStopped = true;
    require("./project-pair-global-stop").markWorkerStop(worker, {
      resultOutbox: ctx.resultOutbox, taskControl: taskControl, workerPermission: workerPermission
    });
  }
  function handleHumanStop(session) {
    var roles = turnControl.markHumanStop(session);
    return stopAllWorkers(session, roles, { resultOutbox: ctx.resultOutbox, taskControl: taskControl, workerPermission: workerPermission });
  }
  function stopOwnedPair(session, reason) { return stopOwned(session, rolesFor(session), turnControl, taskControl, workerPermission, reason); }
  function stopAutonomousWork(session, options) { return stopAutonomous(session, rolesFor(session), turnControl, taskControl, workerPermission, options); }
  function beginHumanTurn(session) {
    var resumed = turnControl.beginHumanTurn(session);
    var roles = resumed && rolesFor(session);
    if (roles) for (var i = 0; i < roles.workers.length; i++) {
      delete roles.workers[i]._workerHumanStopped;
      taskControl.drain(roles.driver, roles.workers[i]);
    }
    return resumed;
  }
  function stopBarrier(session) { return turnControl.blockedReason(session); }
  function getToolDefs(boundSession) {
    if (!boundSession) return pairMcp.getToolDefs({
      send: function () { return toolError(new Error("send_to_partner requires a session-bound tool server")); },
      read: function () { return toolError(new Error("read_partner requires a session-bound tool server")); },
      message: function () { return toolError(new Error("message_partner requires a session-bound tool server")); },
      interrupt: function () { return toolError(new Error("interrupt_partner requires a session-bound tool server")); },
      close: function () { return toolError(new Error("close_partner requires a session-bound tool server")); },
      status: function () { return toolError(new Error("partner_status requires a session-bound tool server")); },
      replace: function () { return toolError(new Error("replace_partner requires a session-bound tool server")); },
      evaluate: function () { return toolError(new Error("record_partner_evaluation requires a session-bound tool server")); },
    });
    var group = store.groupForMember(boundSession.localId);
    var boundRoles = group && group.pair ? splitRoles.resolveLiveRoles(sm, group) : null;
    if (boundRoles && boundRoles.workers.indexOf(boundSession) !== -1) return taskControl.workerToolDefs(boundSession);
    var adHocSplit = !!(group && !group.pair);
    if (!driverEligibility.isEligibleDriverSession(boundSession, sm)) return [];
    var persistentCatalog = require("./yoke/session-tool-transport").contract(boundSession.vendor || "claude").catalogLifetime === "conversation" && (!group || !!group.pair);
    if (!group && !persistentCatalog) {
      return workerProposal.getToolDefs(boundSession)
        .concat(workerPermission.getToolDefs(boundSession, { dormantDriver: true }));
    }
    var lifecycleHandlers = lifecycle.toolHandlers(boundSession);
    var tools = pairMcp.getToolDefs({
      send: function (args) {
        return turnControl.runOperation(boundSession, "send", args && args.operationId, function () {
          return sendToPartner(args || {}, boundSession);
        }, operationFingerprint(args, ["message", "wait", "timeoutSeconds", "taskId", "workerId"])).catch(toolError);
      },
      read: function (args) { return readPartner(args, boundSession); },
      message: function (args) {
        return turnControl.runOperation(boundSession, "message", args && args.requestId, function () {
          return pairMessage.send(args || {}, boundSession);
        }, pairMessage.fingerprint(args || {})).catch(function (err) {
          return toolResult({ status: "rejected", requestId: args && args.requestId || null, reason: err.message || String(err) });
        });
      },
      interrupt: function (args) { return interruptPartner(args, boundSession); },
      close: function (args) { return closePartner(args, boundSession); },
      status: lifecycleHandlers.status,
      replace: function (args) {
        return turnControl.runOperation(boundSession, "replace", args && args.operationId, function () {
          return workerProposal.proposeReplacement(args || {}, boundSession);
        }, operationFingerprint(args, ["interrupt", "message", "workerVendor", "workerModel", "workerEffort", "recommendationRationale", "evaluation", "supersedeProposalId", "workerId"])).catch(toolError);
      },
      evaluate: lifecycleHandlers.evaluate,
    }, { lifecycle: persistentCatalog || !adHocSplit });
    if (!adHocSplit) tools = tools.concat(taskControl.driverToolDefs({
      queue: function (args) { return taskControl.queue(args || {}, boundSession); },
      inspect: function (args) { return taskControl.inspect(args || {}, boundSession); },
      cancel: function (args) { return taskControl.cancel(args || {}, boundSession); },
      replace: function (args) { return taskControl.replaceTask(args || {}, boundSession); },
      resume: function (args) { return taskControl.resumeTask(args || {}, boundSession); },
    }));
    if (persistentCatalog) {
      return workerProposal.getToolDefs(boundSession, { persistent: true })
        .concat(tools)
        .concat(workerPermission.getToolDefs(boundSession, { dormantDriver: true }));
    }
    return tools.concat(adHocSplit ? [] : workerProposal.getToolDefs(boundSession, { persistent: true, controlsOnly: true }))
      .concat(workerPermission.getToolDefs(boundSession, { dormantDriver: false }));
  }
  var factory = attachPairFactory(ctx), createPairRecord = factory.createPairRecord,
    createWorkerForDriver = factory.createWorkerForDriver, createPair = factory.createPair,
    addWorkerForDriver = factory.addWorkerForDriver, replaceWorkerForDriver = factory.replaceWorkerForDriver,
    preflightWorkerForDriver = factory.preflightWorkerForDriver, createOwnedPair = factory.createOwnedPair, removeOwnedPair = factory.removeOwnedPair,
    preflightRuntime = factory.preflightRuntime;
  lifecycle = attachPairLifecycle({
    sm: sm,
    splitStore: store,
    createWorkerForDriver: function (driver, args) { return createWorkerForDriver(driver, args); },
    replaceWorkerForDriver: function (driver, worker, args) { return replaceWorkerForDriver(driver, worker, args); },
    preflightWorkerForDriver: function (driver, args) { return preflightWorkerForDriver(driver, args); },
    sendToPartner: function (args, caller) { return sendToPartner(args, caller); },
    finishDelegation: finishDelegation,
    completeInterruptedTask: completeInterruptedTask,
    cancelWorkerPermissions: function (worker, reason) { return workerPermission.cancelForSession(worker, reason); },
    markInterruption: function (worker, by, reason) { return taskControl.markInterruption(worker, by, reason); },
    taskStatus: function (worker) { return taskControl.status(worker); },
    proposalStatus: function (driver) { return workerProposal ? workerProposal.proposalStatus(driver) : null; },
    turnControl: turnControl,
    multiWorkerFeature: ctx.multiWorkerFeature,
  });
  workerPermission = attachWorkerPermission({
    sm: sm,
    splitStore: store,
    onProcessingChanged: ctx.onProcessingChanged,
    resumeDriverWithMessage: resumeDriverWithMessage,
    requestDetach: requestDetach,
  });
  workerProposal = attachWorkerProposal({
    sm: sm,
    isMate: ctx.isMate,
    splitStore: store,
    getSdk: ctx.getSdk,
    sendTo: ctx.sendTo,
    usersModule: ctx.usersModule,
    getLinuxUserForSession: ctx.getLinuxUserForSession,
    onProcessingChanged: ctx.onProcessingChanged,
    adapters: ctx.adapters,
    dangerouslySkipPermissions: ctx.dangerouslySkipPermissions,
    createPairRecord: createPairRecord,
    recordGenerationStart: function (driver, worker) { return lifecycle.recordGenerationStart(driver, worker); },
    sendToPartner: sendToPartner,
    replacementPolicy: turnControl.replacementPolicy,
    replacePartner: lifecycle.replacePartner,
    addWorkerForDriver: function (driver, args) { return addWorkerForDriver(driver, args); },
    preflightWorkerForDriver: preflightWorkerForDriver,
    multiWorkerFeature: ctx.multiWorkerFeature,
  });
  function handleMessage(ws, msg) {
    if (workerProposal.handleMessage(ws, msg)) return true;
    if (msg.type === "pair_session_options") {
      if (ctx.isMate) return false;
      ctx.sendTo(ws, {
        type: "pair_session_options",
        installedVendors: sm.installedVendors || [],
        modelsByVendor: sm.modelsByVendor || {},
        capabilitiesByVendor: sm.capabilitiesByVendor || {},
        lastVendor: sm.lastVendor || null,
      });
      return true;
    }
    if (msg.type === "pair_session_create") {
      createPair(ws, msg);
      return true;
    }
    return false;
  }
  var pairPrompt = attachSessionPairPrompt({ sm: sm, store: store, isMate: ctx.isMate, rolesFor: rolesFor,
    workerProposal: function () { return workerProposal; } });
  var resultPipeline = attachPairResultPipeline({ sm: sm, store: store, resultOutbox: ctx.resultOutbox, getSdk: ctx.getSdk, getLinuxUserForSession: ctx.getLinuxUserForSession, acceptanceTimeoutMs: ctx.acceptanceTimeoutMs, finishDelegation: finishDelegation, resumeDriverWithResult: resumeDriverWithResult, onPartnerResult: ctx.onPartnerResult, onStateChange: ctx.onResultStateChange, blockedReason: turnControl.blockedReason, drain: function (caller, partner) { return taskControl.drain(caller, partner); } });
  resultCapture = resultPipeline.capture; var resultDelivery = resultPipeline.delivery;
  closeTransaction = attachPairCloseTransaction({ store: store, multiWorkerFeature: ctx.multiWorkerFeature,
    resolvePair: function (caller, args) { return groupAndPartner(caller, null, args, { mutation: true, structural: true }); },
    taskControl: taskControl, resultCapture: resultCapture, workerPermission: workerPermission,
    responseText: responseText, errorSince: errorSince });
  return { beginHumanTurn: beginHumanTurn, getToolDefs: getToolDefs, handleHumanStop: handleHumanStop, handleWorkerStop: handleWorkerStop, stopOwnedPair: stopOwnedPair, stopAutonomousWork: stopAutonomousWork, stopBarrier: stopBarrier, handleMessage: handleMessage, handleTurnDone: handleTurnDone, getSystemPrompt: pairPrompt.getSystemPrompt,
    respondToWorkerProposal: workerProposal.respondToProposal, workerPermission: workerPermission, addWorkerForDriver: addWorkerForDriver, createOwnedPair: createOwnedPair, removeOwnedPair: removeOwnedPair, preflightRuntime: preflightRuntime,
    sendToPartner: sendToPartner, closeWorker: closeWorker, rolesFor: rolesFor, resultCapture: resultCapture, resultOutbox: ctx.resultOutbox, wakePartnerResult: function (caller, partner, token) { return resultDelivery.wake(caller, partner, token); }, getResultOutboxStatus: function () { return ctx.resultOutbox ? ctx.resultOutbox.status() : { records: [], persistenceError: null }; } };
} module.exports = { attachSessionPair: attachSessionPair, responseText: responseText, recentTurns: recentTurns };
