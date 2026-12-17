// YOKE Claude Adapter
// --------------------
// Implements the YOKE interface using @anthropic-ai/claude-agent-sdk.
// This is the ONLY file (besides claude-worker.js) that imports the SDK.
// Also manages worker processes for OS-level user isolation.

var attachWorkerStartup = require("../claude-worker-startup").attachWorkerStartup;
var bindQueryAbort = require("../query-abort").bindAbort;
var path = require("path");
var fs = require("fs");
var os = require("os");
var net = require("net");
var crypto = require("crypto");
var { spawn } = require("child_process");
var { resolveOsUserInfo } = require("../../os-users");
var skillDiscovery = require("../skill-discovery");
var claudeUserInput = require("../claude-user-input");
var claudeCorrelation = require("../claude-message-correlation");
var claudeContextUsage = require("../claude-context-usage");
var claudeModelSwitch = require("../claude-model-switch");
var taskReaderModule = require("../claude-task-reader");

// SDK-specific knowledge stays in the adapter (not the relay): the host dialog
// kinds this client can render, declared to the SDK when an onUserDialog
// callback is wired. The CLI fails closed — kinds not listed here are never
// emitted. Keep in sync with the client's generic user-dialog renderer.
var SUPPORTED_DIALOG_KINDS = ["refusal_fallback_prompt"];

// Clay renders a per-task Stop control in the composer's background-tasks bar
// (public/modules/background-tasks-ui.js), wired through project-sessions.js
// `stop_task` -> adapter.stopTask -> rawQuery.stopTask (worker path: the
// stop_task message in claude-worker.js). Declaring that affordance makes an
// interrupt spare running background tasks so Stop only aborts the current
// turn. The CLI fails CLOSED on absence: without this, every interrupt would
// also kill background tasks, since a consumer with no per-task control could
// not otherwise stop a runaway one.
//
// Declared identically on the in-process and OS-user worker paths. The CLI
// takes first-attached-client-wins on multi-client sessions, so the two paths
// must not disagree, or which one connected first would decide whether Stop
// kills background work.
var PER_TASK_STOP_AFFORDANCE = true;

// --- System prompt recording (SDK `snapshot`) ---
// Records the conversation's system prompt once and replays it verbatim on
// every later request and resume, which keeps the prompt-cache prefix and
// extended-thinking context stable across CLI upgrades and flag changes.
//
// OFF for Clay's persistent sessions, deliberately. getSessionSystemPrompt
// (project.js) recomposes the append from live state every time the query is
// rebuilt - sticky notes, pair/Driver role, and the Mate Capsule catalog - and
// three call sites exist purely to force that re-render mid-conversation
// (project-capsule-catalog.js refreshSessions, project.js pair regrouping,
// sdk-bridge refreshEnvironmentRuntime). Because Clay resumes those
// conversations, a recorded prompt would pin the first render and silently
// swallow every later update until compaction.
//
// Callers whose prompt is fixed for the life of the conversation opt in with
// queryOpts.systemPromptSnapshot. A bare string prompt cannot be recorded, so
// it is promoted to the custom form the SDK requires.
function applySystemPromptSnapshot(systemPrompt, enabled) {
  if (!systemPrompt) return systemPrompt;
  enabled = enabled === true;
  if (typeof systemPrompt === "string" || Array.isArray(systemPrompt)) {
    return { type: "custom", prompt: systemPrompt, snapshot: enabled };
  }
  if (typeof systemPrompt === "object") {
    return Object.assign({}, systemPrompt, { snapshot: enabled });
  }
  return systemPrompt;
}

function attachPreToolUsePolicy(options, policy) {
  if (typeof policy !== "function") return;
  options.hooks = options.hooks || {};
  options.hooks.PreToolUse = (options.hooks.PreToolUse || []).concat([{
    hooks: [async function(input, toolUseId, hookOpts) {
      input = input || {};
      var decision = await policy(input.tool_name, input.tool_input || {}, {
        toolUseID: toolUseId || input.tool_use_id,
        signal: hookOpts && hookOpts.signal,
      });
      if (!decision) return { continue: true };
      return {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: decision.behavior === "deny" ? "deny" : "allow",
          permissionDecisionReason: decision.message || "Clay session policy",
          updatedInput: decision.updatedInput,
        },
      };
    }],
  }]);
}

function getSharedSkillPlugins(homeDir, existingPlugins, cwd, env, excludeSkills, readerUid) {
  var plugins = Array.isArray(existingPlugins) ? existingPlugins.slice() : [];
  // undefined means normal in-process Claude and may use the configured
  // daemon home; null means a failed mapped-user resolution and must fail
  // closed without constructing any personal bridges.
  if (homeDir === null) return plugins;
  var effectiveHome = homeDir === undefined ? require("../../config").REAL_HOME || os.homedir() : homeDir;
  var rootOptions = { homeDir: effectiveHome, env: env, scopedHome: !!homeDir };
  var roots = skillDiscovery.getSkillRoots(cwd, rootOptions);
  var codexRoot = roots.filter(function (root) { return root.source === "codex-user"; })[0];
  var codexOpts = { homeDir: effectiveHome, source: codexRoot.path, name: "codex", readerUid: readerUid };
  if (codexRoot && codexRoot.path !== path.join(effectiveHome, ".codex", "skills")) {
    codexOpts.name = "codex-" + crypto.createHash("sha256").update(codexRoot.path).digest("hex").slice(0, 12);
  }
  var bridgePath = skillDiscovery.ensureClaudeCodexPlugin(codexOpts);
  if (bridgePath) plugins.push({ type: "local", path: bridgePath, skipMcpDiscovery: true });
  for (var i = 0; i < roots.length; i++) {
    if (roots[i].source === "codex-user" || roots[i].source === "claude-user" || roots[i].source === "claude-project") continue;
    var rootId = crypto.createHash("sha256").update(roots[i].source + "\0" + path.resolve(roots[i].path)).digest("hex").slice(0, 12);
    var bridgeOpts = { homeDir: effectiveHome, source: roots[i].path, name: "shared-" + roots[i].source + "-" + rootId, readerUid: readerUid };
    // Per-query exclusions (Personal Agent behavior) apply only to bundled skills.
    var sharedPath = roots[i].source === "clay-builtin" && Array.isArray(excludeSkills) && excludeSkills.length
      ? skillDiscovery.ensureFilteredClaudePlugin(Object.assign({ exclude: excludeSkills }, bridgeOpts))
      : skillDiscovery.ensureClaudeCodexPlugin(bridgeOpts);
    if (sharedPath) plugins.push({ type: "local", path: sharedPath, skipMcpDiscovery: true });
  }
  return plugins;
}

function buildWorkerQueryOptions(queryOpts, claudeOpts, workerCwd, worker) {
  var queryOptions = {
    cwd: workerCwd,
    userInputMode: queryOpts.userInputMode || "auto",
  };
  // Omitted env must remain omitted across IPC: the mapped worker owns its
  // process environment and adds the deferred-replay setting before SDK use.
  if (queryOpts.env !== undefined) queryOptions.env = Object.assign({}, queryOpts.env);
  queryOptions.settingSources = claudeOpts.settingSources || ["user", "project", "local"];
  if (queryOpts.title) queryOptions.title = queryOpts.title;
  if (claudeOpts.includePartialMessages != null) queryOptions.includePartialMessages = claudeOpts.includePartialMessages;
  if (claudeOpts.enableFileCheckpointing != null) queryOptions.enableFileCheckpointing = claudeOpts.enableFileCheckpointing;
  if (claudeOpts.extraArgs) queryOptions.extraArgs = claudeOpts.extraArgs;
  if (claudeOpts.promptSuggestions != null) queryOptions.promptSuggestions = claudeOpts.promptSuggestions;
  if (claudeOpts.agentProgressSummaries != null) queryOptions.agentProgressSummaries = claudeOpts.agentProgressSummaries;
  if (claudeOpts.thinking) queryOptions.thinking = claudeOpts.thinking;
  if (claudeOpts.betas && claudeOpts.betas.length > 0) queryOptions.betas = claudeOpts.betas;
  if (claudeOpts.permissionMode) queryOptions.permissionMode = claudeOpts.permissionMode;
  if (claudeOpts.allowDangerouslySkipPermissions) queryOptions.allowDangerouslySkipPermissions = true;
  if (claudeOpts.settings) queryOptions.settings = claudeOpts.settings;
  if (queryOpts.systemPrompt) queryOptions.systemPrompt = applySystemPromptSnapshot(queryOpts.systemPrompt, queryOpts.systemPromptSnapshot);
  if (!queryOpts.systemPrompt && queryOpts.appendSystemPrompt) {
    queryOptions.systemPrompt = applySystemPromptSnapshot(
      { type: "preset", preset: "claude_code", append: queryOpts.appendSystemPrompt },
      queryOpts.systemPromptSnapshot
    );
  }
  var bridgeHome = worker && claudeOpts.originalHome !== null ? worker.home : claudeOpts.originalHome;
  queryOptions.plugins = queryOpts.skipSkills ? (claudeOpts.plugins || []) : getSharedSkillPlugins(bridgeHome, claudeOpts.plugins, workerCwd, queryOpts.env, queryOpts.skillOptions && queryOpts.skillOptions.excludeSkills, worker && worker.uid);
  if (queryOpts.toolServerDescriptors) queryOptions.mcpServerDescriptors = queryOpts.toolServerDescriptors;
  if (queryOpts.onUserDialog) queryOptions.supportedDialogKinds = SUPPORTED_DIALOG_KINDS;
  queryOptions.perTaskStopAffordance = PER_TASK_STOP_AFFORDANCE;
  if (queryOpts.onModelSwitch) queryOptions.reportModelSwitches = true;
  if (queryOpts.preToolUsePolicy) queryOptions.clayPreToolUsePolicy = true;
  if (queryOpts.model) queryOptions.model = queryOpts.model;
  if (queryOpts.effort) queryOptions.effort = queryOpts.effort;
  if (queryOpts.resumeSessionId) queryOptions.resume = queryOpts.resumeSessionId;
  if (queryOpts.persistSession === false) queryOptions.persistSession = false;
  if (claudeOpts.resumeSessionAt) queryOptions.resumeSessionAt = claudeOpts.resumeSessionAt;
  return queryOptions;
}

// --- SDK loading ---
// Async loader (ESM dynamic import, same pattern as current project.js getSDK)
var _sdkPromise = null;
function loadSDK() {
  if (!_sdkPromise) _sdkPromise = import("@anthropic-ai/claude-agent-sdk");
  return _sdkPromise;
}

// Sync loader (CJS require, for createToolServer which must be synchronous)
var _sdkSync = null;
function loadSDKSync() {
  if (!_sdkSync) {
    try { _sdkSync = require("@anthropic-ai/claude-agent-sdk"); } catch (e) {
      console.error("[yoke/claude] Failed to load SDK synchronously:", e.message);
      return null;
    }
  }
  return _sdkSync;
}

function claudeToolInputSchema(inputSchema) {
  if (!inputSchema || inputSchema.type !== "object" || !inputSchema.properties) return inputSchema || {};
  // Claude's SDK bundles a Zod processor that is incompatible with Zod 4
  // schemas from the daemon's dependency tree. Prefer the compatibility
  // surface shipped by Zod 4; the fallback keeps older installations working.
  var zod;
  try { zod = require("zod/v3"); } catch (e) { zod = require("zod"); }
  var z = zod.z || zod;
  var shape = {};
  var required = inputSchema.required || [];
  var keys = Object.keys(inputSchema.properties);
  for (var i = 0; i < keys.length; i++) {
    var key = keys[i];
    var property = inputSchema.properties[key] || {};
    var field;
    var nullable = Array.isArray(property.type) && property.type.indexOf("null") !== -1;
    var propertyType = nullable ? property.type.filter(function (type) { return type !== "null"; })[0] : property.type;
    if (Array.isArray(property.enum) && property.enum.length) field = z.enum(property.enum);
    else if (propertyType === "integer") field = z.number().int();
    else if (propertyType === "number") field = z.number();
    else if (propertyType === "boolean") field = z.boolean();
    else if (propertyType === "array") field = z.array(z.any());
    else if (propertyType === "object") field = z.record(z.any());
    else field = z.string();
    if (nullable) field = field.nullable();
    if (typeof property.minimum === "number" && typeof field.min === "function") field = field.min(property.minimum);
    if (typeof property.maximum === "number" && typeof field.max === "function") field = field.max(property.maximum);
    if (property.description && typeof field.describe === "function") field = field.describe(property.description);
    if (required.indexOf(key) === -1) field = field.optional();
    shape[key] = field;
  }
  return shape;
}

// --- Internal message queue (async iterable for SDK prompt) ---
function createMessageQueue() {
  var queue = [];
  var waiting = null;
  var ended = false;
  return {
    push: function(msg) {
      if (ended) return false;
      if (waiting) {
        var resolve = waiting;
        waiting = null;
        resolve({ value: msg, done: false });
      } else {
        queue.push(msg);
      }
      return true;
    },
    end: function() {
      ended = true;
      if (waiting) {
        var resolve = waiting;
        waiting = null;
        resolve({ value: undefined, done: true });
      }
    },
    [Symbol.asyncIterator]: function() {
      return {
        next: function() {
          if (queue.length > 0) return Promise.resolve({ value: queue.shift(), done: false });
          if (ended) return Promise.resolve({ value: undefined, done: true });
          return new Promise(function(resolve) { waiting = resolve; });
        },
      };
    },
  };
}

// --- Event flattening ---
// Converts raw Claude SDK events into flat objects with a yokeType field.
// This decouples processSDKMessage from the deeply-nested SDK event shapes.
function flattenEvent(raw) {
  // session_id and uuid are cross-cutting: attach to any event that has them
  var base = {};
  if (raw.user_message_uuid) base.userMessageId = raw.user_message_uuid;
  if (Array.isArray(raw.user_message_uuids)) base.userMessageIds = raw.user_message_uuids.slice();
  if (raw.resume_reason) base.resumeReason = raw.resume_reason;
  if (Number.isInteger(raw.result_index)) base.resultIndex = raw.result_index;
  if (raw.local_command) base.localCommand = raw.local_command;
  if (raw.origin && typeof raw.origin === "object") base.origin = raw.origin;
  if (raw.session_id) base.sessionId = raw.session_id;
  if (raw.uuid) {
    base.uuid = raw.uuid;
    base.messageType = raw.type;  // "user" or "assistant"
    base.parentToolUseId = raw.parent_tool_use_id || null;
  }

  if (raw.type === "active_goal" && !raw.parent_tool_use_id) {
    return require("../native-goal").event("claude", raw.session_id, raw.value) || {};
  }

  // --- stream_event with nested event ---
  if (raw.type === "stream_event" && raw.event) {
    var evt = raw.event;

    if (evt.type === "message_start") {
      base.yokeType = "turn_start";
      if (evt.message && evt.message.usage) {
        var u = evt.message.usage;
        base.inputTokens = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0);
      }
      return base;
    }

    if (evt.type === "content_block_start" && evt.content_block) {
      var block = evt.content_block;
      base.blockIndex = evt.index;
      base.blockId = "blk_" + evt.index;
      if (block.type === "tool_use") {
        base.yokeType = "tool_start";
        base.toolId = block.id;
        base.toolName = block.name;
      } else if (block.type === "thinking") {
        base.yokeType = "thinking_start";
      } else if (block.type === "text") {
        base.yokeType = "text_start";
      } else {
        base.yokeType = "block_start";
        base.blockType = block.type;
      }
      return base;
    }

    if (evt.type === "content_block_delta" && evt.delta) {
      base.blockIndex = evt.index;
      base.blockId = "blk_" + evt.index;
      if (evt.delta.type === "text_delta") {
        base.yokeType = "text_delta";
        base.text = evt.delta.text;
      } else if (evt.delta.type === "input_json_delta") {
        base.yokeType = "tool_input_delta";
        base.partialJson = evt.delta.partial_json;
      } else if (evt.delta.type === "thinking_delta") {
        base.yokeType = "thinking_delta";
        base.text = evt.delta.thinking;
      } else {
        base.yokeType = "block_delta";
        base.delta = evt.delta;
      }
      return base;
    }

    if (evt.type === "content_block_stop") {
      base.yokeType = "block_stop";
      base.blockIndex = evt.index;
      base.blockId = "blk_" + evt.index;
      return base;
    }

    if (evt.type === "message_stop") {
      base.yokeType = "turn_stop";
      return base;
    }

    // Unrecognized stream_event: pass through
    base.yokeType = "stream_event";
    base.event = evt;
    return base;
  }

  // --- system events ---
  if (raw.type === "system") {
    if (raw.subtype === "init") {
      base.yokeType = "init";
      base.model = raw.model;
      base.skills = raw.skills;
      base.slashCommands = raw.slash_commands;
      base.fastModeState = raw.fast_mode_state || null;
      base.permissionMode = raw.permissionMode || raw.permission_mode || null;
      // SDK 0.3.283: entries for a --plugin-dir that did not load, each with
      // a `path`. Forwarded so the user can see a plugin silently failed
      // instead of finding its commands/skills simply missing.
      base.pluginErrors = Array.isArray(raw.plugin_errors) ? raw.plugin_errors : null;
      return base;
    }
    if (raw.subtype === "status") {
      base.yokeType = "status";
      base.status = raw.status;
      base.permissionMode = raw.permissionMode || raw.permission_mode || null;
      return base;
    }
    // API retry notices are transient transport state, not conversation
    // errors. Preserve the structured counters so the host can bound overload
    // churn without recording one red error row per SDK retry.
    if (raw.subtype === "api_retry") {
      base.yokeType = "api_retry";
      base.attempt = raw.attempt || 0;
      base.maxRetries = raw.max_retries || 0;
      base.retryDelayMs = raw.retry_delay_ms || 0;
      base.error = raw.error || "unknown";
      base.errorStatus = raw.error_status == null ? null : raw.error_status;
      return base;
    }
    if (raw.subtype === "task_started") {
      base.yokeType = "task_started";
      base.parentToolId = raw.tool_use_id;
      base.taskId = raw.task_id;
      base.description = raw.description || "";
      return base;
    }
    if (raw.subtype === "task_progress") {
      base.yokeType = "task_progress";
      base.parentToolId = raw.tool_use_id;
      base.taskId = raw.task_id;
      base.usage = raw.usage || null;
      base.lastToolName = raw.last_tool_name || null;
      base.description = raw.description || "";
      base.summary = raw.summary || null;
      return base;
    }
    if (raw.subtype === "background_tasks_changed") {
      base.yokeType = "background_tasks_changed";
      base.tasks = normalizeBackgroundTasks(raw.tasks);
      return base;
    }
    if (raw.subtype === "task_updated") {
      base.yokeType = "task_updated";
      base.task_id = raw.task_id;
      base.patch = raw.patch || {};
      return base;
    }
    if (raw.subtype === "task_notification") {
      base.yokeType = "task_notification";
      base.parentToolId = raw.tool_use_id || raw.parent_tool_use_id;
      base.taskId = raw.task_id;
      base.status = raw.status || "completed";
      base.summary = raw.summary || "";
      base.usage = raw.usage || null;
      return base;
    }
    // Model refusal: the model declined and the CLI either fell back to
    // another model or ended the turn. Translate to a vendor-neutral
    // yokeType so the relay never sees SDK subtype strings.
    if (raw.subtype === "model_refusal_fallback") {
      base.yokeType = "model_refusal";
      base.refusalKind = "fallback";
      base.originalModel = raw.original_model || null;
      base.fallbackModel = raw.fallback_model || null;
      base.direction = raw.direction || null;
      base.category = raw.api_refusal_category || null;
      return base;
    }
    if (raw.subtype === "model_refusal_no_fallback") {
      base.yokeType = "model_refusal";
      base.refusalKind = "no_fallback";
      base.originalModel = raw.original_model || null;
      base.category = raw.api_refusal_category || null;
      base.explanation = raw.api_refusal_explanation || null;
      base.content = raw.content || null;
      return base;
    }
    // Slash-command list changed mid-session (e.g. skills discovered dynamically).
    if (raw.subtype === "commands_changed") {
      base.yokeType = "commands_changed";
      base.commandNames = Array.isArray(raw.commands)
        ? raw.commands.map(function(c) { return (c && typeof c === "object") ? c.name : c; }).filter(Boolean)
        : [];
      return base;
    }
    // The session worker is shutting down (reason is a host-set snake_case code).
    if (raw.subtype === "worker_shutting_down") {
      base.yokeType = "worker_shutting_down";
      base.reason = raw.reason || "";
      return base;
    }
    // Live thinking-token estimate (ephemeral progress).
    if (raw.subtype === "thinking_tokens") {
      base.yokeType = "thinking_tokens";
      base.estimatedTokens = raw.estimated_tokens || 0;
      base.estimatedTokensDelta = raw.estimated_tokens_delta || 0;
      return base;
    }
    if (raw.subtype === "session_writes_lost") {
      base.yokeType = "session_writes_lost";
      base.errorCode = raw.error_code;
      base.lost = raw.lost;
      base.transcriptSessionIds = raw.transcript_session_ids;
      return base;
    }
    // Informational system message (render-leveled: info/notice/suggestion/warning).
    if (raw.subtype === "informational") {
      base.yokeType = "informational";
      base.level = raw.level || "info";
      base.content = raw.content || "";
      base.toolUseId = raw.tool_use_id || null;
      base.preventContinuation = !!raw.prevent_continuation;
      return base;
    }
    // A tool call was denied (by classifier, rule, mode, or async agent).
    if (raw.subtype === "permission_denied") {
      base.yokeType = "permission_denied";
      base.toolName = raw.tool_name || "";
      base.toolUseId = raw.tool_use_id || null;
      base.agentId = raw.agent_id || null;
      base.reasonType = raw.decision_reason_type || null;
      base.reason = raw.decision_reason || null;
      base.message = raw.message || "";
      return base;
    }
    // Catch-all system event
    base.yokeType = "system";
    base.subtype = raw.subtype;
    base.error = raw.error;
    base.message = raw.message;
    base.text = raw.text;
    base.content = raw.content;
    return base;
  }

  // --- result ---
  if (raw.type === "result") {
    base.yokeType = "result";
    base.is_error = raw.is_error === true;
    base.numTurns = Number.isInteger(raw.num_turns) ? raw.num_turns : null;
    base.resultText = typeof raw.result === "string" ? raw.result : null;
    if (Number.isInteger(raw.queued_turn_count) && raw.queued_turn_count >= 0) base.queuedTurnCount = raw.queued_turn_count;
    base.cost = raw.total_cost_usd;
    base.duration = raw.duration_ms;
    base.usage = raw.usage || null;
    base.modelUsage = raw.modelUsage || null;
    base.subtype = raw.subtype;
    base.errors = raw.errors;
    base.terminalReason = raw.terminal_reason;
    // SDK 0.3.280: a known, named reason a stream-json run failed to start
    // (e.g. auth, provider_not_allowed) carried on the error result the CLI
    // writes before exiting, distinct from an ordinary in-turn execution error.
    base.startupFailureReason = raw.startup_failure_reason || null;
    base.fastModeState = raw.fast_mode_state || null;
    return base;
  }

  // --- assistant/user messages (tool results, subagent messages, fallback text) ---
  if (raw.type === "assistant" || raw.type === "user") {
    if (raw.parent_tool_use_id) {
      base.yokeType = "subagent_message";
      base.parentToolUseId = raw.parent_tool_use_id;
      base.messageRole = raw.type;
      base.content = raw.message ? raw.message.content : null;
      return base;
    }
    base.yokeType = "message";
    base.messageRole = raw.type;
    base.content = raw.message ? raw.message.content : null;
    // Structured sibling metadata for the single tool_result this message
    // carries (SDK type docs: "the tool's full Output object, not the string
    // content sent to the model" -- never the text Clay actually renders).
    // Its only use here is detecting `{ detachedToolCall: true }`: a call
    // that stepped aside for a priority message, whose real result "reaches
    // the model in a later turn" under the same tool_use_id.
    base.toolUseResult = raw.tool_use_result || null;
    if (raw.tool_use_result && raw.tool_use_result.detachedToolCall === true && Array.isArray(base.content)) {
      var detachedResults = base.content.filter(function(block) { return block && block.type === "tool_result"; });
      if (detachedResults.length === 1) base.detachedToolId = detachedResults[0].tool_use_id || null;
    }
    return base;
  }

  // --- rate_limit_event ---
  if (raw.type === "rate_limit_event" && raw.rate_limit_info) {
    base.yokeType = "rate_limit";
    base.rateLimitInfo = Object.assign({}, raw.rate_limit_info, { isUsingOverage: raw.rate_limit_info.isUsingOverage === true || raw.rate_limit_info.overageInUse === true });
    return base;
  }

  // --- prompt_suggestion ---
  if (raw.type === "prompt_suggestion") {
    base.yokeType = "prompt_suggestion";
    base.suggestion = raw.suggestion || "";
    return base;
  }

  // --- task_notification ---
  if (raw.type === "task_notification") {
    base.yokeType = "task_notification";
    base.parentToolId = raw.tool_use_id || raw.parent_tool_use_id;
    base.taskId = raw.task_id;
    base.status = raw.status || "completed";
    base.summary = raw.summary || "";
    base.usage = raw.usage || null;
    return base;
  }

  // --- tool_progress ---
  if (raw.type === "tool_progress") {
    base.yokeType = "tool_progress";
    base.parentToolId = raw.parent_tool_use_id;
    base.text = raw.content || "";
    return base;
  }

  // --- _worker_meta passthrough (not a raw SDK event) ---
  if (raw.type === "_worker_meta") {
    return raw;
  }

  // --- fallback: unknown event type ---
  base.yokeType = "unknown";
  base.rawType = raw.type;
  base.raw = raw;
  return base;
}

function normalizeBackgroundTasks(tasks) {
  if (!Array.isArray(tasks)) return [];
  return tasks.map(function(task) {
    var nativeType = task && task.task_type;
    var taskType = nativeType === "local_bash" ? "shell"
      : nativeType === "local_agent" ? "agent" : "other";
    var normalized = {
      task_id: task && task.task_id,
      task_type: taskType,
      description: (task && task.description) || "",
      run_id: task && task.run_id || null,
      parent_task_id: task && task.parent_task_id || null,
      // Housekeeping the CLI does not surface as user work (skip_transcript
      // tasks, auto-started live-update watchers). Clay keeps these out of its
      // activity indicators and lists them as a subdued secondary group.
      // Normalized to a boolean so consumers never have to test for absence.
      ambient: !!(task && task.ambient),
    };
    if (taskType === "agent" && typeof task.subagent_type === "string") {
      var label = task.subagent_type.replace(/\s+/g, " ").trim().slice(0, 80);
      if (label && label !== normalized.description) {
        normalized.description = label + (normalized.description ? " · " + normalized.description : "");
      }
    }
    // The SDK does not report a start time today. Forward one if a future
    // version adds it; otherwise the session stamps first-seen time.
    var startedAt = task && (task.started_at || task.startedAt || task.created_at);
    if (startedAt) normalized.started_at = startedAt;
    return normalized;
  });
}

// --- QueryHandle ---
// Wraps a raw SDK query object with the YOKE QueryHandle interface.
// Events are flattened via flattenEvent before yielding.
function createQueryHandle(rawQuery, messageQueue, abortController, cwd) {
  var taskReader = taskReaderModule.createReader(loadSDK, function () { return closed ? null : rawQuery; }, cwd);
  var correlation = claudeCorrelation.createCorrelation();
  var closed = false;
  var removeAbort = function () {};
  var resolveStopped;
  var stopped = new Promise(function(resolve) { resolveStopped = resolve; });
  var handle = {
    // Opaque adapter state (null for in-process queries)
    _adapterState: null,

    // Async iterable: yields flattened SDK events
    [Symbol.asyncIterator]: function() {
      var rawIter = rawQuery[Symbol.asyncIterator]();
      return {
        next: function() {
          return rawIter.next().then(function(result) {
            if (result.done) { closed = true; removeAbort(); resolveStopped(); }
            if (result.done) return result;
            taskReader.observe(result.value);
            return { value: correlation.result(result.value, flattenEvent(result.value)), done: false };
          }, function(err) {
            closed = true;
            removeAbort();
            resolveStopped();
            throw err;
          });
        },
      };
    },

    getSubmittedMessageCount: correlation.submitted,

    pushMessage: function(text, images) {
      if (closed) return false;
      var content = [];
      if (images && images.length > 0) {
        for (var i = 0; i < images.length; i++) {
          content.push({
            type: "image",
            source: { type: "base64", media_type: images[i].mediaType, data: images[i].data },
          });
        }
      }
      if (text) content.push({ type: "text", text: text });
      var message = correlation.message(content);
      var accepted = messageQueue.push(message);
      if (accepted) correlation.accepted(message);
      return accepted;
    },

    setModel: function(model) {
      if (rawQuery && typeof rawQuery.setModel === "function") {
        return rawQuery.setModel(model);
      }
      return Promise.resolve();
    },

    setEffort: function(effort) {
      // Claude SDK has no setEffort on active query.
      // Stored at Clay level for next query.
      return Promise.resolve();
    },

    setToolPolicy: function(policy) {
      // Map YOKE policy to Claude permission mode
      if (rawQuery && typeof rawQuery.setPermissionMode === "function") {
        var mode = policy === "allow-all" ? "bypassPermissions" : "default";
        return rawQuery.setPermissionMode(mode);
      }
      return Promise.resolve();
    },

    // Phase 3 backward compat: direct setPermissionMode with Claude-specific modes
    setPermissionMode: function(mode) {
      if (rawQuery && typeof rawQuery.setPermissionMode === "function") {
        return rawQuery.setPermissionMode(mode);
      }
      return Promise.resolve();
    },

    readBackgroundTask: taskReader.read,

    stopTask: function(taskId) {
      if (rawQuery && typeof rawQuery.stopTask === "function") {
        return rawQuery.stopTask(taskId);
      }
      return Promise.resolve();
    },

    reloadSkills: function() {
      if (rawQuery && typeof rawQuery.reloadSkills === "function") {
        return rawQuery.reloadSkills();
      }
      return Promise.resolve(null);
    },

    setMcpPermissionModeOverride: function(serverName, mode) {
      if (rawQuery && typeof rawQuery.setMcpPermissionModeOverride === "function") {
        return rawQuery.setMcpPermissionModeOverride(serverName, mode);
      }
      return Promise.resolve(null);
    },

    getContextUsage: function(options) {
      if (rawQuery && typeof rawQuery.getContextUsage === "function") {
        return rawQuery.getContextUsage(claudeContextUsage.options(options));
      }
      return Promise.resolve(null);
    },

    // Account plan usage through the SDK's usage call, which the SDK marks
    // experimental: guarded by capability, resolves null when absent, and the
    // caller validates the shape. Transcript scanning is skipped.
    getAccountUsage: function() {
      var method = rawQuery && rawQuery.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET;
      if (typeof method === "function") return Promise.resolve(method.call(rawQuery, { skipBehaviors: true }));
      return Promise.resolve(null);
    },

    supportedModels: function() {
      if (rawQuery && typeof rawQuery.supportedModels === "function") {
        return rawQuery.supportedModels();
      }
      return Promise.resolve([]);
    },

    abort: function() {
      closed = true;
      try { messageQueue.end(); } catch (e) {}
      if (abortController) {
        try { abortController.abort(); } catch (e) {}
      }
    },

    stopAndWait: function() {
      handle.abort();
      return stopped;
    },

    close: function() {
      closed = true;
      removeAbort();
      try { messageQueue.end(); } catch (e) {}
      if (rawQuery && typeof rawQuery.close === "function") {
        try { rawQuery.close(); } catch (e) {}
      }
    },

    // End the message queue without closing the raw query
    endInput: function() {
      closed = true;
      try { messageQueue.end(); } catch (e) {}
    },

    // Claude SDK specific: rewind files to a previous state
    rewindFiles: function(uuid, opts) {
      if (rawQuery && typeof rawQuery.rewindFiles === "function") {
        return rawQuery.rewindFiles(uuid, opts);
      }
      return Promise.reject(new Error("rewindFiles not supported"));
    },
  };

  removeAbort = bindQueryAbort(abortController, function () {
    closed = true;
    try { messageQueue.end(); } catch (e) {}
  });
  return require("../force-termination").retirement.install(handle, handle.abort, handle.close);
}

// ===================================================================
// Worker process management (OS-level multi-user)
// ===================================================================

// Ensure the package directory tree is world-readable so OS-level users
// can access the worker script and its dependencies (the install path
// may be under /root/.npm/_npx/ which defaults to 700)
(function ensurePackageReadable() {
  try {
    // Walk up from __dirname to find the package root (where node_modules lives)
    var pkgDir = path.join(__dirname, "..", "..", "..");
    // Open read+execute on each ancestor directory up to and including the
    // npx cache entry so that non-root users can traverse the path
    var dir = pkgDir;
    var dirs = [];
    while (dir !== path.dirname(dir)) {
      dirs.push(dir);
      dir = path.dirname(dir);
    }
    // Open o+rx on each ancestor so non-root users can traverse the path
    // (e.g. /root/.npm/_npx/.../node_modules/clay-server needs /root to be o+x)
    for (var di = 0; di < dirs.length; di++) {
      try {
        var st = fs.statSync(dirs[di]);
        // Add o+x (traverse) to all ancestors, o+rx to npm cache dirs
        var isNpmDir = dirs[di].indexOf(".npm") !== -1 || dirs[di].indexOf("node_modules") !== -1;
        var needed = isNpmDir ? 0o005 : 0o001; // rx for npm dirs, just x for ancestors like /root
        if ((st.mode & needed) !== needed) {
          fs.chmodSync(dirs[di], st.mode | needed);
        }
      } catch (e) {}
    }
    // Recursively make the package AND hoisted dependencies readable.
    // npm/npx may hoist deps (e.g. @anthropic-ai/claude-agent-sdk) to the
    // parent node_modules/ instead of inside clay-server/node_modules/.
    var { execSync: chmodExec } = require("child_process");
    // Find the top-level node_modules that contains clay-server
    var topNodeModules = path.join(pkgDir, "..");
    if (path.basename(topNodeModules) === "node_modules") {
      chmodExec("chmod -R o+rX " + JSON.stringify(topNodeModules), { stdio: "ignore", timeout: 15000 });
    } else {
      chmodExec("chmod -R o+rX " + JSON.stringify(pkgDir), { stdio: "ignore", timeout: 5000 });
    }
  } catch (e) {}
})();

// resolveLinuxUser delegates to shared os-users utility
function resolveLinuxUser(username) {
  return resolveOsUserInfo(username);
}

/**
 * Spawn an SDK worker process running as the given Linux user.
 * Returns a worker handle with send/kill/event methods.
 */
function spawnWorker(linuxUser, workerScriptPath, cwd) {
  var userInfo = resolveLinuxUser(linuxUser);
  var socketId = crypto.randomUUID();
  var socketPath = path.join(os.tmpdir(), "clay-worker-" + socketId + ".sock");

  var worker = {
    uid: userInfo.uid,
    home: userInfo.home,
    process: null,
    connection: null,
    socketPath: socketPath,
    server: null,
    messageHandlers: [],
    ready: false,
    readyPromise: null,
    _readyResolve: null,
    buffer: "",
  };

  attachWorkerStartup(worker);

  // Resolves when the worker process actually exits.
  // Used to prevent spawning a new worker before the old one finishes
  // flushing SDK session state to disk (race condition on resume).
  worker.exitPromise = new Promise(function(resolve) {
    worker._exitResolve = resolve;
  });

  // Create Unix socket server
  var spawnT0 = Date.now();
  worker.server = net.createServer(function(connection) {
    console.log("[PERF] spawnWorker: socket connection accepted +" + (Date.now() - spawnT0) + "ms");
    worker.connection = connection;
    connection.on("data", function(chunk) {
      worker.buffer += chunk.toString();
      var lines = worker.buffer.split("\n");
      worker.buffer = lines.pop();
      for (var i = 0; i < lines.length; i++) {
        if (!lines[i].trim()) continue;
        try {
          var msg = JSON.parse(lines[i]);
          if (msg.type === "ready") {
            console.log("[PERF] spawnWorker: 'ready' IPC received +" + (Date.now() - spawnT0) + "ms");
            worker.ready = true;
            if (worker._readyResolve) {
              worker._readyResolve();
              worker._readyResolve = null;
            }
          }
          for (var h = 0; h < worker.messageHandlers.length; h++) {
            worker.messageHandlers[h](msg);
          }
        } catch (e) {
          console.error("[yoke/claude] Failed to parse worker message:", e.message);
        }
      }
    });
    connection.on("error", function(err) {
      console.error("[yoke/claude] Worker connection error:", err.message);
      if (worker._readyReject) worker._readyReject(err);
    });
    connection.on("close", function() {
      if (worker._readyReject) worker._readyReject(new Error("Claude worker connection closed before ready."));
    });
  });
  worker.server.on("error", function(error) {
    if (worker._readyReject) worker._readyReject(error);
    cleanupWorker(worker);
  });

  worker.server.listen(socketPath, function() {
    console.log("[PERF] spawnWorker: socket listen ready +" + (Date.now() - spawnT0) + "ms");
    // Set socket permissions so the target user can connect
    try { fs.chmodSync(socketPath, 0o777); } catch (e) {}

    // Spawn worker process as the target Linux user.
    // Build a minimal, isolated env (no daemon env leakage).
    var workerEnv = require("../../build-user-env").buildUserEnv({
      uid: userInfo.uid,
      gid: userInfo.gid,
      home: userInfo.home,
      user: linuxUser,
      shell: userInfo.shell || "/bin/bash",
    });

    console.log("[yoke/claude] Spawning worker: uid=" + userInfo.uid + " gid=" + userInfo.gid + " cwd=" + cwd + " socket=" + socketPath);
    console.log("[yoke/claude] Worker script: " + workerScriptPath);
    console.log("[yoke/claude] Node: " + process.execPath);
    // Route through setpriv when group inheritance is enabled so the worker
    // (and the agent CLI it spawns) inherits the user's supplementary groups.
    var workerSpawn = require("../../os-users").wrapSpawnAsUser(process.execPath, [workerScriptPath, socketPath], {
      uid: userInfo.uid,
      gid: userInfo.gid,
      env: workerEnv,
      cwd: cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    worker.process = spawn(workerSpawn.command, workerSpawn.args, workerSpawn.options);

    worker.process.on("error", function(error) {
      if (worker._readyReject) worker._readyReject(error);
      worker.messageHandlers.forEach(function(handler) { handler({ type: "query_error", error: error.message, _fallback: true }); });
      cleanupWorker(worker);
      // Only a spawn failure proves that no child execution exists. Other
      // ChildProcess errors (for example a failed signal) are not exit evidence.
      if (!worker.process.pid && worker._exitResolve) { worker._exitResolve(); worker._exitResolve = null; }
    });
    worker.process.stdout.on("data", function(data) {
      console.log("[sdk-worker:" + linuxUser + "] " + data.toString().trim());
    });
    worker._stderrBuf = "";
    worker.process.stderr.on("data", function(data) {
      var text = data.toString().trim();
      worker._stderrBuf += text + "\n";
      console.error("[sdk-worker:" + linuxUser + "] " + text);
    });

    worker.process.on("exit", function(code, signal) {
      console.log("[yoke/claude] Worker for " + linuxUser + " exited (code=" + code + ", signal=" + signal + ")" + (worker._stderrBuf ? " stderr: " + worker._stderrBuf.trim() : ""));
      // Reject readyPromise if worker dies before becoming ready
      if (!worker.ready && worker._readyReject) {
        worker._readyReject(new Error("Claude worker exited before ready (code=" + code + ")."));
      }
      // Notify message handlers about unexpected exit so sessions don't hang.
      // Always dispatch a fallback query_error. The handler is idempotent:
      // it checks isProcessing before taking action, and cleanupSessionWorker
      // guards against stale workers. This covers all exit cases including
      // signal kills (code=null) and normal exits where the IPC query_error
      // was lost due to connection timing.
      console.log("[yoke/claude] Exit handler: pid=" + (worker.process ? worker.process.pid : "?") + " ready=" + worker.ready + " _queryEnded=" + worker._queryEnded + " _abortSent=" + worker._abortSent + " handlers=" + worker.messageHandlers.length);
      if (code === 0 && !worker.ready) {
        // Worker exited cleanly before sending "ready"
        for (var h = 0; h < worker.messageHandlers.length; h++) {
          worker.messageHandlers[h]({
            type: "query_error",
            error: "Worker exited before ready (code=0). stderr: " + (worker._stderrBuf || "(none)"),
            exitCode: 0,
            stderr: worker._stderrBuf || null,
          });
        }
      } else if (code !== 0 || code === null || signal) {
        // Worker crashed, was killed by signal, or exited abnormally
        var stderrText = worker._stderrBuf || "";
        var exitReason = signal
          ? "Worker killed by " + signal
          : (stderrText || "Worker exited with code " + code);
        for (var h = 0; h < worker.messageHandlers.length; h++) {
          worker.messageHandlers[h]({
            type: "query_error",
            error: exitReason,
            exitCode: code,
            stderr: stderrText || null,
          });
        }
      } else if (worker.messageHandlers.length > 0) {
        // Normal exit (code=0, ready=true). Dispatch fallback in case the
        // IPC query_done/query_error was lost (e.g. connection closed early).
        var fallbackMsg = worker._abortSent
          ? "Worker aborted"
          : "Worker exited before query completed";
        for (var h = 0; h < worker.messageHandlers.length; h++) {
          worker.messageHandlers[h]({
            type: "query_error",
            error: fallbackMsg,
            exitCode: 0,
            stderr: worker._stderrBuf || null,
            _fallback: true,
          });
        }
      }
      cleanupWorker(worker);
      if (worker._exitResolve) {
        worker._exitResolve();
        worker._exitResolve = null;
      }
    });
  });

  worker.send = function(msg) {
    return sendWorkerMessage(worker, msg);
  };

  worker.onMessage = function(handler) {
    worker.messageHandlers.push(handler);
  };

  worker.kill = function() {
    console.log("[yoke/claude] worker.kill() called, pid=" + (worker.process ? worker.process.pid : "?") + " stack=" + new Error().stack.split("\n").slice(1, 4).join(" | "));
    worker.send({ type: "shutdown" });
    // Force kill after 5 seconds if still alive (gives SDK time to save session)
    setTimeout(function() {
      if (worker.process && !worker.process.killed) {
        try { worker.process.kill("SIGKILL"); } catch (e) {}
      }
    }, 5000);
    // Don't call cleanupWorker here. Let the exit handler do it after
    // the worker has had time to save SDK session state to disk.
    // Closing the connection prematurely causes the worker to exit
    // before the SDK can flush its session file, leading to "no
    // conversation found" errors on resume (OS multi-user mode).
  };

  return worker;
}

function hasWritableWorkerConnection(worker) {
  var connection = worker && worker.connection;
  return !!connection
    && !connection.destroyed
    && !connection.writableEnded
    && connection.writable !== false;
}

function sendWorkerMessage(worker, msg) {
  if (!hasWritableWorkerConnection(worker)) return false;
  try {
    // A false return from socket.write means backpressure, not rejection. The
    // bytes are still queued, so delivery is accepted unless write throws.
    worker.connection.write(JSON.stringify(serializeWorkerValue(msg)) + "\n");
    return true;
  } catch (e) {
    console.error("[yoke/claude] Failed to send to worker:", e.message);
    return false;
  }
}

function canReuseWorker(worker) {
  return !!worker
    && worker.ready
    && worker.process
    && !worker.process.killed
    && worker.process.exitCode == null
    && hasWritableWorkerConnection(worker);
}

function cleanupWorker(worker) {
  console.log("[yoke/claude] cleanupWorker() called, pid=" + (worker.process ? worker.process.pid : "?") + " stack=" + new Error().stack.split("\n").slice(1, 4).join(" | "));
  if (worker._abortTimeout) { clearTimeout(worker._abortTimeout); worker._abortTimeout = null; }
  if (worker.connection && !worker.connection.destroyed) {
    try { worker.connection.end(); } catch (e) {}
  }
  if (worker.server) {
    try { worker.server.close(); } catch (e) {}
  }
  // Remove socket file
  try { fs.unlinkSync(worker.socketPath); } catch (e) {}
  worker.ready = false;
}

function serializeWorkerValue(value, seen) {
  if (value == null) return value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return String(value);
  if (typeof value === "function" || typeof value === "symbol" || typeof value === "undefined") return undefined;
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return value.toString("base64");

  if (!seen) seen = new WeakSet();
  if (typeof value === "object") {
    if (seen.has(value)) return undefined;
    seen.add(value);
  }

  if (Array.isArray(value)) {
    var arr = [];
    for (var i = 0; i < value.length; i++) {
      var item = serializeWorkerValue(value[i], seen);
      if (item !== undefined) arr.push(item);
    }
    return arr;
  }

  var out = {};
  var keys = Object.keys(value);
  for (var j = 0; j < keys.length; j++) {
    var key = keys[j];
    var child = serializeWorkerValue(value[key], seen);
    if (child !== undefined) out[key] = child;
  }
  return out;
}

// --- Worker QueryHandle ---
// Wraps worker IPC into the same async iterable + control interface as the
// in-process QueryHandle. This allows processQueryStream to iterate a worker
// query identically to an in-process query.

function createWorkerQueryHandle(worker, canUseTool, onElicitation, callMcpTool, onUserDialog, onUserInputRequest, onModelSwitch, preToolUsePolicy) {
  var interactionAbort = new AbortController();
  var contextRequests = claudeContextUsage.createRequests(worker);
  var taskRequests = taskReaderModule.createRequests(worker);
  var correlation = claudeCorrelation.createCorrelation();
  // Async iterable state
  var iterQueue = [];
  var iterWaiting = null;
  var iterEnded = false;
  var iterError = null;
  var resolveStopped;
  var stopped = new Promise(function(resolve) { resolveStopped = resolve; });
  if (worker.exitPromise) worker.exitPromise.then(resolveStopped);

  // Pending request/response correlation for handle methods that need a
  // result from the worker (e.g. rewindFiles). Each entry is keyed by a
  // requestId and holds { resolve, reject } of the in-flight Promise.
  var pendingRewinds = {};
  var pendingPermissionModes = {};
  var pendingMcpPermissionModes = {};

  function rejectPendingPermissionModes(error) {
    Object.keys(pendingPermissionModes).forEach(function(id) {
      var pending = pendingPermissionModes[id];
      delete pendingPermissionModes[id];
      clearTimeout(pending.timer);
      pending.reject(error);
    });
    Object.keys(pendingMcpPermissionModes).forEach(function(id) {
      var pending = pendingMcpPermissionModes[id];
      delete pendingMcpPermissionModes[id];
      clearTimeout(pending.timer);
      pending.reject(error);
    });
  }

  function pushToIter(value) {
    if (iterEnded) return;
    if (iterWaiting) {
      var resolve = iterWaiting;
      iterWaiting = null;
      resolve({ value: value, done: false });
    } else {
      iterQueue.push(value);
    }
  }

  function endIter() {
    interactionAbort.abort();
    contextRequests.close();
    taskRequests.close();
    if (iterEnded) return;
    iterEnded = true;
    if (iterWaiting) {
      var resolve = iterWaiting;
      iterWaiting = null;
      resolve({ value: undefined, done: true });
    }
  }

  function errorIter(err) {
    interactionAbort.abort();
    contextRequests.close();
    taskRequests.close();
    if (iterEnded) return;
    iterEnded = true;
    iterError = err;
    if (iterWaiting) {
      var reject = iterWaiting;
      iterWaiting = null;
      // We stored the reject function below; for simplicity, use a combined approach
      reject({ error: err });
    }
  }

  // Set up message handler on the worker
  worker.onMessage(function(msg) {
    switch (msg.type) {
      case "sdk_event":
        pushToIter(correlation.result(msg.event, flattenEvent(msg.event)));
        break;

      case "permission_request":
        if (canUseTool) {
          canUseTool(msg.toolName, msg.input, {
            toolUseID: msg.toolUseId,
            decisionReason: msg.decisionReason,
            defaultToNo: msg.defaultToNo === true,
            suppressAlwaysAllowRule: msg.suppressAlwaysAllowRule === true,
            mcpServer: msg.mcpServer || null,
            signal: interactionAbort.signal,
          }).then(function(result) {
            if (interactionAbort.signal.aborted) result = { behavior: "deny", message: "Query cancelled" };
            worker.send({ type: "permission_response", requestId: msg.requestId, result: result });
          }).catch(function(e) {
            console.error("[yoke/claude] permission_response send failed:", e.message || e);
          });
        }
        break;

      case "pre_tool_policy_request":
        if (preToolUsePolicy) {
          Promise.resolve().then(function() {
            return preToolUsePolicy(msg.toolName, msg.input || {}, { toolUseID: msg.toolUseId });
          }).then(function(result) {
            worker.send({ type: "pre_tool_policy_response", requestId: msg.requestId, result: result || null });
          }).catch(function(error) {
            worker.send({ type: "pre_tool_policy_response", requestId: msg.requestId, error: error.message || String(error) });
          });
        } else {
          worker.send({ type: "pre_tool_policy_response", requestId: msg.requestId, result: null });
        }
        break;

      case "ask_user_request":
        if (onUserInputRequest) {
          claudeUserInput.ask(onUserInputRequest, msg.input, {
            toolUseID: msg.toolUseId,
            signal: interactionAbort.signal,
          }).then(function(result) {
            if (interactionAbort.signal.aborted) return;
            worker.send({ type: "ask_user_response", toolUseId: msg.toolUseId, result: result });
          }).catch(function(e) {
            console.error("[yoke/claude] ask_user_response send failed:", e.message || e);
          });
        }
        break;

      case "elicitation_request":
        if (onUserInputRequest || onElicitation) {
          var workerElicitationRequest = {
            serverName: msg.serverName,
            message: msg.message,
            mode: msg.mode,
            url: msg.url,
            elicitationId: msg.elicitationId,
            requestedSchema: msg.requestedSchema,
          };
          var workerElicitation = onUserInputRequest
            ? claudeUserInput.elicitation(onUserInputRequest, workerElicitationRequest, {
              requestId: msg.requestId,
              signal: interactionAbort.signal,
            })
            : onElicitation(workerElicitationRequest, {
            signal: interactionAbort.signal,
          });
          workerElicitation.then(function(result) {
            if (interactionAbort.signal.aborted) return;
            worker.send({ type: "elicitation_response", requestId: msg.requestId, result: result });
          }).catch(function(e) {
            console.error("[yoke/claude] elicitation_response send failed:", e.message || e);
          });
        }
        break;

      case "user_dialog_request":
        if (onUserDialog) {
          onUserDialog({
            dialogKind: msg.dialogKind,
            payload: msg.payload || {},
            toolUseID: msg.toolUseId || undefined,
          }, {
            signal: interactionAbort.signal,
          }).then(function(result) {
            if (interactionAbort.signal.aborted) return;
            worker.send({ type: "user_dialog_response", requestId: msg.requestId, result: result });
          }).catch(function(e) {
            console.error("[yoke/claude] user_dialog_response send failed:", e.message || e);
          });
        } else {
          worker.send({ type: "user_dialog_response", requestId: msg.requestId, result: { behavior: "cancelled" } });
        }
        break;

      case "mcp_tool_call":
        if (callMcpTool) {
          callMcpTool(msg.serverName, msg.toolName, msg.args || {}).then(function(result) {
            worker.send({ type: "mcp_tool_result", requestId: msg.requestId, result: result });
          }).catch(function(e) {
            worker.send({
              type: "mcp_tool_result",
              requestId: msg.requestId,
              error: (e && e.message) ? e.message : String(e),
            });
          });
        }
        break;

      case "model_switched":
        if (onModelSwitch) onModelSwitch(msg.change);
        break;
      case "background_task_response":
        taskRequests.receive(msg);
        break;
      case "context_usage_response":
        contextRequests.receive(msg);
        break;
      case "permission_mode_result": {
        var modePending = pendingPermissionModes[msg.requestId];
        if (!modePending) break;
        delete pendingPermissionModes[msg.requestId];
        clearTimeout(modePending.timer);
        if (msg.error) modePending.reject(new Error(msg.error));
        else modePending.resolve();
        break;
      }
      case "mcp_permission_mode_result": {
        var mcpPending = pendingMcpPermissionModes[msg.requestId];
        if (!mcpPending) break;
        delete pendingMcpPermissionModes[msg.requestId];
        clearTimeout(mcpPending.timer);
        if (msg.error) mcpPending.reject(new Error(msg.error));
        else mcpPending.resolve(msg.result || null);
        break;
      }
      case "context_usage":
      case "model_changed":
      case "effort_changed":
      case "permission_mode_changed":
      case "worker_error":
        // Yield these as _worker_meta events so processQueryStream can handle them
        pushToIter({ type: "_worker_meta", subtype: msg.type, data: msg });
        break;

      case "rewind_files_response": {
        var rp = pendingRewinds[msg.requestId];
        if (rp) {
          delete pendingRewinds[msg.requestId];
          if (msg.error) rp.reject(new Error(msg.error));
          else rp.resolve(msg.result);
        }
        break;
      }

      case "query_done":
        if (worker._abortTimeout) { clearTimeout(worker._abortTimeout); worker._abortTimeout = null; }
        resolveStopped();
        rejectPendingPermissionModes(new Error("Worker query ended while changing permission mode"));
        console.log("[yoke/claude] IPC query_done received, pid=" + (worker.process ? worker.process.pid : "?"));
        worker._queryEnded = true;
        endIter();
        break;

      case "query_error": {
        if (!msg._fallback) {
          if (worker._abortTimeout) { clearTimeout(worker._abortTimeout); worker._abortTimeout = null; }
          resolveStopped();
        }
        rejectPendingPermissionModes(new Error(msg.error || "Worker exited while changing permission mode"));
        console.log("[yoke/claude] IPC query_error received, pid=" + (worker.process ? worker.process.pid : "?") + " _fallback=" + !!msg._fallback + " _queryEnded=" + worker._queryEnded + " error=" + (msg.error || "").substring(0, 100));
        // Skip fallback errors from exit handler if we already handled the real one
        if (msg._fallback && worker._queryEnded) break;
        worker._queryEnded = true;
        var err = new Error(msg.error || "Worker query error");
        err.exitCode = msg.exitCode;
        err.stderr = msg.stderr;
        // Also store the worker stderr buffer for when msg.stderr is empty
        if (!msg.stderr && worker._stderrBuf) {
          err.stderr = worker._stderrBuf.trim();
        }
        errorIter(err);
        break;
      }
    }
  });

  var handle = {
    // Opaque adapter state: contains worker reference and exit promise
    _adapterState: {
      worker: worker,
      exitPromise: worker.exitPromise,
    },

    [Symbol.asyncIterator]: function() {
      return {
        next: function() {
          // Check for error first
          if (iterError) {
            return Promise.reject(iterError);
          }
          if (iterQueue.length > 0) {
            var item = iterQueue.shift();
            if (item && item.error && iterEnded) {
              // This was an error signal
              return Promise.reject(item.error);
            }
            return Promise.resolve({ value: item, done: false });
          }
          if (iterEnded) {
            if (iterError) return Promise.reject(iterError);
            return Promise.resolve({ value: undefined, done: true });
          }
          return new Promise(function(resolve, reject) {
            iterWaiting = function(result) {
              if (result && result.error) {
                reject(result.error);
              } else {
                resolve(result);
              }
            };
          });
        },
      };
    },

    getSubmittedMessageCount: correlation.submitted,

    pushMessage: function(text, images) {
      if (iterEnded || worker._abortSent || (worker.process && (worker.process.killed || worker.process.exitCode != null))) return false;
      var content = [];
      if (images && images.length > 0) {
        for (var i = 0; i < images.length; i++) {
          content.push({
            type: "image",
            source: { type: "base64", media_type: images[i].mediaType, data: images[i].data },
          });
        }
      }
      if (text) content.push({ type: "text", text: text });
      var userMsg = correlation.message(content);
      var accepted = worker.send({ type: "push_message", content: userMsg }) === true;
      if (accepted) correlation.accepted(userMsg);
      return accepted;
    },

    setModel: function(model) {
      worker.send({ type: "set_model", model: model });
      return Promise.resolve();
    },

    setEffort: function(effort) {
      worker.send({ type: "set_effort", effort: effort });
      return Promise.resolve();
    },

    setToolPolicy: function(policy) {
      var mode = policy === "allow-all" ? "bypassPermissions" : "default";
      worker.send({ type: "set_permission_mode", mode: mode });
      return Promise.resolve();
    },

    setPermissionMode: function(mode) {
      return new Promise(function(resolve, reject) {
        var requestId = crypto.randomUUID();
        var timer = setTimeout(function() {
          if (!pendingPermissionModes[requestId]) return;
          delete pendingPermissionModes[requestId];
          reject(new Error("Timed out changing permission mode in worker."));
        }, worker.permissionModeTimeoutMs || 10000);
        pendingPermissionModes[requestId] = { resolve: resolve, reject: reject, timer: timer };
        try {
          if (worker.send({ type: "set_permission_mode", mode: mode, requestId: requestId }) !== true) {
            delete pendingPermissionModes[requestId]; clearTimeout(timer); reject(new Error("Worker is unavailable."));
          }
        } catch (error) {
          delete pendingPermissionModes[requestId]; clearTimeout(timer); reject(error);
        }
      });
    },

    readBackgroundTask: function(input) { return iterEnded ? Promise.reject(new Error("Task connection closed.")) : taskRequests.request(input); },

    stopTask: function(taskId) {
      worker.send({ type: "stop_task", taskId: taskId });
      return Promise.resolve();
    },

    reloadSkills: function() {
      worker.send({ type: "reload_skills" });
      return Promise.resolve(null);
    },

    setMcpPermissionModeOverride: function(serverName, mode) {
      return new Promise(function(resolve, reject) {
        var requestId = crypto.randomUUID();
        var timer = setTimeout(function() {
          if (!pendingMcpPermissionModes[requestId]) return;
          delete pendingMcpPermissionModes[requestId];
          reject(new Error("Timed out changing MCP permission mode in worker."));
        }, worker.permissionModeTimeoutMs || 10000);
        pendingMcpPermissionModes[requestId] = { resolve: resolve, reject: reject, timer: timer };
        try {
          if (worker.send({ type: "set_mcp_permission_mode_override", serverName: serverName, mode: mode, requestId: requestId }) !== true) {
            delete pendingMcpPermissionModes[requestId]; clearTimeout(timer); reject(new Error("Worker is unavailable."));
          }
        } catch (error) {
          delete pendingMcpPermissionModes[requestId]; clearTimeout(timer); reject(error);
        }
      });
    },

    getContextUsage: function(options) {
      return iterEnded ? Promise.resolve(null) : contextRequests.request(options);
    },

    // The OS-isolated worker protocol has no account usage request.
    getAccountUsage: function() { return Promise.resolve(null); },

    supportedModels: function() {
      return Promise.resolve([]);
    },

    abort: function() {
      if (iterEnded || worker._abortSent) return;
      console.log("[yoke/claude] ABORT sent to worker pid=" + (worker.process ? worker.process.pid : "?"));
      worker._abortSent = true;
      interactionAbort.abort();
      try { worker.send({ type: "abort" }); } catch (e) {}
      // If the worker doesn't finish within 5s (e.g. subagent stuck), force-kill it.
      // The worker exit handler will dispatch a fallback query_error and send done.
      if (worker._abortTimeout) clearTimeout(worker._abortTimeout);
      worker._abortTimeout = setTimeout(function() {
        if (worker.process && !worker.process.killed) {
          console.log("[yoke/claude] Abort timeout: force-killing worker pid=" + (worker.process ? worker.process.pid : "?"));
          try { worker.process.kill("SIGKILL"); } catch (e) {}
        }
      }, 5000);
    },

    stopAndWait: function() {
      handle.abort();
      return stopped;
    },

    close: function() {
      rejectPendingPermissionModes(new Error("Worker query closed while changing permission mode"));
      // End the iterator
      endIter();
      // Send end_messages to worker
      worker.send({ type: "end_messages" });
    },

    endInput: function() {
      worker.send({ type: "end_messages" });
    },

    // Claude SDK specific: rewind files to a previous state. The in-process
    // handle calls rawQuery.rewindFiles directly; the worker variant has to
    // hop through IPC and correlate the response by requestId.
    rewindFiles: function(uuid, opts) {
      var requestId = crypto.randomUUID();
      return new Promise(function(resolve, reject) {
        pendingRewinds[requestId] = { resolve: resolve, reject: reject };
        try {
          worker.send({ type: "rewind_files", requestId: requestId, uuid: uuid, opts: opts || {} });
        } catch (e) {
          delete pendingRewinds[requestId];
          reject(e);
        }
      });
    },
  };

  // A reused IPC worker must never receive cancellation from a previous query.
  var owner = {};
  worker._retirementOwner = owner;
  return require("../force-termination").retirement.install(handle, function () {
    if (worker._retirementOwner !== owner) throw new Error("Worker query changed");
    handle.abort();
  }, function () {
    if (worker._retirementOwner !== owner) throw new Error("Worker query changed");
    handle.close();
    worker.send({ type: "shutdown" });
  });
}


// --- Adapter factory ---

var resolveClaudeBinaryPath = require("../providers/claude-executable").resolve;

function createClaudeAdapter(opts) {
  var _cwd = (opts && opts.cwd) || process.cwd();
  var _cachedModels = [];
  var _claudeBinaryPath = resolveClaudeBinaryPath();
  var _querySDK = (opts && opts.loadSDK) || loadSDK;

  // Path to the worker script (for OS-level user isolation)
  var workerScriptPath = path.join(__dirname, "claude-worker.js");

  var adapter = {
    vendor: "claude",
    queryContract: require("./claude-query-contract"),
    userInputCapability: { mode: "native", native: true, transport: "AskUserQuestion/onElicitation" },

    // Path to worker script (sdk-bridge uses this to spawn worker processes)
    workerScriptPath: workerScriptPath,

    /**
     * Initialize the adapter. Performs SDK warmup to discover models, skills, etc.
     * If linuxUser is provided (via initOpts.linuxUser), delegates to a worker process.
     *
     * @param {object} initOpts
     * @param {string} [initOpts.cwd]
     * @param {boolean} [initOpts.dangerouslySkipPermissions]
     * @param {string} [initOpts.linuxUser] - OS user for worker isolation
     * @returns {Promise<{ models, defaultModel, skills, slashCommands, fastModeState, capabilities }>}
     */
    init: async function(initOpts) {
      var linuxUser = initOpts && initOpts.linuxUser;
      if (linuxUser) {
        return initViaWorker(linuxUser, initOpts);
      }

      var sdk = await loadSDK();
      var ac = new AbortController();
      var mq = createMessageQueue();
      mq.push({ type: "user", message: { role: "user", content: [{ type: "text", text: "hi" }] } });
      mq.end();

      var warmupOptions = {
        cwd: (initOpts && initOpts.cwd) || _cwd,
        settingSources: ["user", "project", "local"],
        abortController: ac,
        settings: { disableAllHooks: true },
      };
      warmupOptions.plugins = getSharedSkillPlugins(initOpts && initOpts.originalHome, null, initOpts && initOpts.cwd, initOpts && initOpts.env);
      if (_claudeBinaryPath) warmupOptions.pathToClaudeCodeExecutable = _claudeBinaryPath;

      if (initOpts && initOpts.dangerouslySkipPermissions) {
        warmupOptions.permissionMode = "bypassPermissions";
        warmupOptions.allowDangerouslySkipPermissions = true;
      }

      var result = {
        models: [],
        defaultModel: "",
        skills: [],
        slashCommands: [],
        fastModeState: null,
        capabilities: {
          effort: true,
          midSessionModelSwitch: true,
          fork: true,
          rollback: false,
          sessionListing: true,
          sessionRename: true,
          thinking: true,
          betas: true,
          rewind: true,
          sessionResume: true,
          promptSuggestions: true,
          elicitation: true,
          fileCheckpointing: true,
          contextCompacting: true,
          skillSharing: true,
          toolPolicy: ["ask", "allow-all"],
        },
      };

      // Capture the session_id from the system/init event so we can
      // delete the SDK-created jsonl file after we abort. The SDK starts
      // a real CLI session as soon as it receives our dummy "hi" prompt;
      // without cleanup these one-line ("hi") sessions pile up in the
      // Resume CLI session list.
      var warmupSessionId = null;
      try {
        var stream = sdk.query({ prompt: mq, options: warmupOptions });

        for await (var msg of stream) {
          if (msg.type === "system" && msg.subtype === "init") {
            warmupSessionId = msg.session_id || null;
            result.skills = msg.skills || [];
            result.defaultModel = msg.model || "";
            result.slashCommands = msg.slash_commands || [];
            result.fastModeState = msg.fast_mode_state || null;

            try {
              var models = await stream.supportedModels();
              result.models = require("../providers/claude-model-descriptions").list(models);
              _cachedModels = result.models;
            } catch (e) {
              // supportedModels may fail, models list will be empty
            }

            ac.abort();
            break;
          }
        }
      } catch (e) {
        if (e && e.name !== "AbortError" && !(e.message && e.message.indexOf("aborted") !== -1)) {
          throw e;
        }
      }

      // Delete the warmup CLI jsonl file. Best-effort: file may not exist
      // (race conditions, alt SDK behavior, etc.) - silently skip.
      if (warmupSessionId) {
        try {
          var wmCwd = (initOpts && initOpts.cwd) || _cwd;
          var wmEncoded = wmCwd.replace(/[^a-zA-Z0-9]/g, "-");
          var wmPath = path.join(os.homedir(), ".claude", "projects", wmEncoded, warmupSessionId + ".jsonl");
          fs.unlinkSync(wmPath);
        } catch (e) {}
      }

      return result;
    },

    /**
     * Return cached list of supported models.
     * @returns {Promise<string[]>}
     */
    supportedModels: function() {
      return Promise.resolve(_cachedModels.slice());
    },

    /**
     * Create a tool server from runtime-agnostic definitions.
     * Synchronous because MCP servers are created during project setup.
     *
     * @param {object} def
     * @param {string} def.name
     * @param {string} def.version
     * @param {Array} def.tools - [{ name, description, inputSchema, handler }]
     * @returns {object|null} Opaque MCP server config
     */
    createToolServer: function(def) {
      var sdk = loadSDKSync();
      if (!sdk || !sdk.createSdkMcpServer || !sdk.tool) {
        console.error("[yoke/claude] SDK not available for createToolServer");
        return null;
      }

      var sdkTools = [];
      for (var i = 0; i < def.tools.length; i++) {
        var t = def.tools[i];
        sdkTools.push(sdk.tool(t.name, t.description, claudeToolInputSchema(t.inputSchema), t.handler));
      }
      return sdk.createSdkMcpServer({
        name: def.name,
        version: def.version,
        tools: sdkTools,
      });
    },

    /**
     * Create a new query. Returns a QueryHandle (async iterable + control methods).
     *
     * If adapterOptions.CLAUDE.linuxUser is set, creates a worker-based query.
     * Otherwise, creates an in-process query.
     *
     * The caller must push the first message via handle.pushMessage()
     * and then iterate the handle for events.
     *
     * @param {object} queryOpts
     * @param {string}   [queryOpts.cwd]
     * @param {string}   [queryOpts.systemPrompt]
     * @param {string}   [queryOpts.model]
     * @param {string}   [queryOpts.effort]
     * @param {object}   [queryOpts.toolServers]  - mcpServers config object
     * @param {Function} [queryOpts.canUseTool]
     * @param {Function} [queryOpts.onElicitation]
     * @param {string}   [queryOpts.resumeSessionId]
     * @param {AbortController} [queryOpts.abortController] - Phase 3: pass full controller
     * @param {object}   [queryOpts.adapterOptions] - { CLAUDE: { ... } }
     * @returns {Promise<QueryHandle>}
     */
    createQuery: async function(queryOpts) {
      var co = (queryOpts.adapterOptions && queryOpts.adapterOptions.CLAUDE) || {};
      var linuxUser = co.linuxUser;

      // Worker path: OS-level user isolation
      if (linuxUser) {
        return createWorkerQuery(queryOpts, co, linuxUser);
      }

      // In-process path
      var sdk = await _querySDK();
      var mq = createMessageQueue();
      var ac = queryOpts.abortController || new AbortController();

      // Build SDK-specific options
      var sdkOptions = {
        cwd: queryOpts.cwd || _cwd,
        abortController: ac,
      };
      sdkOptions.env = require("../claude-session-persistence").queryEnv(queryOpts.env, process.env);
      if (_claudeBinaryPath) sdkOptions.pathToClaudeCodeExecutable = _claudeBinaryPath;

      // YOKE standard options -> SDK options
      if (queryOpts.systemPrompt) {
        sdkOptions.systemPrompt = applySystemPromptSnapshot(queryOpts.systemPrompt, queryOpts.systemPromptSnapshot);
      }
      // Additive variant: keep the full Claude Code system prompt and append.
      // A plain-string systemPrompt REPLACES the whole prompt, so pair
      // presets and other add-ons must come through here instead.
      if (!queryOpts.systemPrompt && queryOpts.appendSystemPrompt) {
        sdkOptions.systemPrompt = applySystemPromptSnapshot(
          { type: "preset", preset: "claude_code", append: queryOpts.appendSystemPrompt },
          queryOpts.systemPromptSnapshot
        );
      }
      if (queryOpts.model) sdkOptions.model = queryOpts.model;
      if (queryOpts.effort) sdkOptions.effort = queryOpts.effort;
      if (queryOpts.toolServers) sdkOptions.mcpServers = queryOpts.toolServers;
      var nativeUserInputHandler = queryOpts.userInputMode === "fallback" ? null : queryOpts.onUserInputRequest;
      if (queryOpts.canUseTool || nativeUserInputHandler) {
        sdkOptions.canUseTool = claudeUserInput.canUseTool(Object.assign({}, queryOpts, { onUserInputRequest: nativeUserInputHandler }));
      }
      attachPreToolUsePolicy(sdkOptions, queryOpts.preToolUsePolicy);
      if (nativeUserInputHandler) {
        sdkOptions.onElicitation = function (request, elicitOpts) { return claudeUserInput.elicitation(nativeUserInputHandler, request, elicitOpts); };
      } else if (queryOpts.userInputMode !== "fallback" && queryOpts.onElicitation) sdkOptions.onElicitation = queryOpts.onElicitation;
      if (queryOpts.onUserDialog) {
        sdkOptions.onUserDialog = queryOpts.onUserDialog;
        sdkOptions.supportedDialogKinds = SUPPORTED_DIALOG_KINDS;
      }
      sdkOptions.perTaskStopAffordance = PER_TASK_STOP_AFFORDANCE;
      if (queryOpts.resumeSessionId) sdkOptions.resume = queryOpts.resumeSessionId;
      if (queryOpts.persistSession === false) sdkOptions.persistSession = false;

      // Claude-specific options from adapterOptions.CLAUDE
      // Always set settingSources explicitly. SDK 0.2.119+ defaults to
      // loading ALL sources when omitted, but Clay relies on the caller
      // declaring its scope (e.g. auto-title and mention sub-queries pass
      // ["user"] only). Falling through to the SDK default would silently
      // include project/local settings in those isolated paths.
      sdkOptions.settingSources = co.settingSources || ["user", "project", "local"];
      if (queryOpts.title) sdkOptions.title = queryOpts.title;
      if (co.includePartialMessages != null) sdkOptions.includePartialMessages = co.includePartialMessages;
      if (co.enableFileCheckpointing != null) sdkOptions.enableFileCheckpointing = co.enableFileCheckpointing;
      if (co.extraArgs) sdkOptions.extraArgs = co.extraArgs;
      if (co.promptSuggestions != null) sdkOptions.promptSuggestions = co.promptSuggestions;
      if (co.agentProgressSummaries != null) sdkOptions.agentProgressSummaries = co.agentProgressSummaries;
      if (co.thinking) sdkOptions.thinking = co.thinking;
      if (co.betas && co.betas.length > 0) sdkOptions.betas = co.betas;
      if (co.permissionMode) sdkOptions.permissionMode = co.permissionMode;
      if (co.allowDangerouslySkipPermissions) sdkOptions.allowDangerouslySkipPermissions = true;
      if (co.resumeSessionAt) sdkOptions.resumeSessionAt = co.resumeSessionAt;
      if (co.settings) sdkOptions.settings = co.settings;
      sdkOptions.plugins = queryOpts.skipSkills ? (co.plugins || []) : getSharedSkillPlugins(co.originalHome, co.plugins, queryOpts.cwd || _cwd, queryOpts.env, queryOpts.skillOptions && queryOpts.skillOptions.excludeSkills);

      claudeModelSwitch.attach(sdkOptions, queryOpts.onModelSwitch);
      var rawQuery = sdk.query({ prompt: mq, options: sdkOptions });
      return createQueryHandle(rawQuery, mq, ac, sdkOptions.cwd || _cwd);
    },

    createOneShotQuery: async function(queryOpts) {
      var handle = await adapter.createQuery(Object.assign({}, queryOpts || {}, {
        persistSession: false,
        resumeSessionId: null,
      }));
      return { handle: handle, backendPersistence: "ephemeral" };
    },

    // --- Title generation ---
    generateTitle: async function(messages, opts) {
      return require("../title-query").generateTitle(adapter, messages, opts, {
        model: "haiku",
        persistSession: false,
        skipSkills: true,
        adapterOptions: { CLAUDE: {
          linuxUser: opts && opts.linuxUser,
          settingSources: [],
          permissionMode: "default",
        } },
      });
    },

    // --- Session management ---
    // These delegate to SDK module-level functions.

    getSessionInfo: function(sessionId, sessionOpts) {
      return loadSDK().then(function(sdk) {
        return sdk.getSessionInfo(sessionId, sessionOpts);
      });
    },

    listSessions: function(sessionOpts) {
      return loadSDK().then(function(sdk) {
        return sdk.listSessions(sessionOpts);
      });
    },

    renameSession: function(sessionId, title, sessionOpts) {
      return loadSDK().then(function(sdk) {
        return sdk.renameSession(sessionId, title, sessionOpts);
      });
    },

    forkSession: function(sessionId, sessionOpts) {
      return loadSDK().then(function(sdk) {
        return sdk.forkSession(sessionId, sessionOpts);
      });
    },

    // --- Internal (Phase 3 transition) ---
    // These are NOT part of the YOKE interface. They exist to support
    // incremental migration and will be removed in later phases.

    /**
     * Get the raw SDK module (async). Used by sdk-message-processor.js during transition.
     * @returns {Promise<object>}
     */
    _loadSDK: loadSDK,
  };

  // --- Worker query creation (internal) ---

  async function createWorkerQuery(queryOpts, claudeOpts, linuxUser) {
    var workerCwd = queryOpts.cwd || _cwd;

    // Check for previous worker state (reuse pattern)
    var workerState = claudeOpts._workerState;
    var worker;
    var reusingWorker = false;

    // Wait for previous worker exit if needed
    if (workerState && workerState.exitPromise
        && (!workerState.worker || !canReuseWorker(workerState.worker))) {
      await Promise.race([
        workerState.exitPromise,
        new Promise(function(resolve) { setTimeout(resolve, 3000); }),
      ]);
    }

    // Reuse existing worker if alive
    if (workerState && canReuseWorker(workerState.worker)) {
      worker = workerState.worker;
      reusingWorker = true;
      // Clear old message handlers so they don't fire for the new query
      worker.messageHandlers = [];
      worker._queryEnded = false;
      worker._abortSent = false;
    } else {
      worker = spawnWorker(linuxUser, workerScriptPath, workerCwd);
    }

    // Create the worker query handle (sets up message handler on worker)
    var workerUserInputHandler = queryOpts.userInputMode === "fallback" ? null : queryOpts.onUserInputRequest;
    var workerElicitationHandler = queryOpts.userInputMode === "fallback" ? null : queryOpts.onElicitation;
    var handle = createWorkerQueryHandle(worker, queryOpts.canUseTool, workerElicitationHandler, queryOpts.callMcpTool, queryOpts.onUserDialog, workerUserInputHandler, queryOpts.onModelSwitch, queryOpts.preToolUsePolicy);

    // Wait for worker to be ready before sending query_start
    if (!reusingWorker) {
      try { await worker.readyPromise; } catch (error) {
        worker.kill();
        throw error;
      }
    }

    // Build serializable query options (no callbacks, no AbortController).
    var queryOptions = buildWorkerQueryOptions(queryOpts, claudeOpts, workerCwd, worker);

    // Send query_start; the caller pushes the initial message via handle.pushMessage()
    // which routes through worker IPC.
    // NOTE: We do NOT send query_start with a prompt here. The caller (sdk-bridge)
    // will push the initial message and the worker receives it via push_message.
    // Instead, we send query_start with no prompt; the worker starts a query with
    // the message queue, and the first push_message will arrive.
    if (!worker.send({
      type: "query_start",
      prompt: null,
      options: queryOptions,
      singleTurn: !!claudeOpts.singleTurn,
      originalHome: claudeOpts.originalHome || null,
      projectPath: claudeOpts.projectPath || null,
      _perfT0: claudeOpts._perfT0 || Date.now(),
    })) {
      throw new Error("Claude worker IPC connection closed before query start");
    }

    return handle;
  }

  // --- Worker warmup (internal) ---

  async function initViaWorker(linuxUser, initOpts) {
    var worker;
    try {
      worker = spawnWorker(linuxUser, workerScriptPath, (initOpts && initOpts.cwd) || _cwd);
    } catch (e) {
      throw new Error("Failed to spawn warmup worker for " + linuxUser + ": " + (e.message || e));
    }

    var result = await new Promise(function(resolve, reject) {
      var warmupDone = false;

      worker.onMessage(function(msg) {
        if (msg.type === "warmup_done" && !warmupDone) {
          warmupDone = true;
          var r = msg.result || {};
          resolve({
            models: require("../providers/claude-model-descriptions").list(r.models),
            defaultModel: r.model || "",
            skills: r.skills || [],
            slashCommands: r.slashCommands || [],
            fastModeState: r.fastModeState || null,
            capabilities: {
              effort: true,
              midSessionModelSwitch: true,
              fork: true,
              rollback: false,
              sessionListing: true,
              sessionRename: true,
              thinking: true,
              betas: true,
              rewind: true,
              sessionResume: true,
              promptSuggestions: true,
              elicitation: true,
              fileCheckpointing: true,
              contextCompacting: true,
              skillSharing: true,
              toolPolicy: ["ask", "allow-all"],
            },
          });
          worker.kill();
        } else if (msg.type === "warmup_error" && !warmupDone) {
          warmupDone = true;
          worker.kill();
          reject(new Error(msg.error || "Warmup failed"));
        }
      });

      // Handle case where worker fails to connect
      worker.readyPromise.catch(function(e) {
        if (!warmupDone) {
          warmupDone = true;
          cleanupWorker(worker);
          reject(new Error("Warmup worker failed to connect: " + (e.message || e)));
        }
      });
    });

    // Wait for worker to be ready, then send warmup command
    // This is inside the Promise above, but we need readyPromise first
    // Actually, let's restructure: wait for ready, then send warmup
    // The Promise constructor above registers message handlers, but we need
    // to await readyPromise separately.

    // Rethinking: the Promise above is returned directly. We need to await
    // readyPromise before sending warmup. Let me use a different approach.

    return result;
  }

  // Override initViaWorker to properly sequence ready + warmup
  adapter.init = async function(initOpts) {
    var linuxUser = initOpts && initOpts.linuxUser;
    if (!linuxUser) {
      // In-process warmup (original code)
      var sdk = await loadSDK();
      var ac = new AbortController();
      var mq = createMessageQueue();
      mq.push({ type: "user", message: { role: "user", content: [{ type: "text", text: "hi" }] } });
      mq.end();

      var warmupOptions = {
        cwd: (initOpts && initOpts.cwd) || _cwd,
        settingSources: ["user", "project", "local"],
        abortController: ac,
        settings: { disableAllHooks: true },
      };
      warmupOptions.plugins = getSharedSkillPlugins(initOpts && initOpts.originalHome, null, initOpts && initOpts.cwd, initOpts && initOpts.env);
      if (_claudeBinaryPath) warmupOptions.pathToClaudeCodeExecutable = _claudeBinaryPath;

      if (initOpts && initOpts.dangerouslySkipPermissions) {
        warmupOptions.permissionMode = "bypassPermissions";
        warmupOptions.allowDangerouslySkipPermissions = true;
      }

      var result = {
        models: [],
        defaultModel: "",
        skills: [],
        slashCommands: [],
        fastModeState: null,
        capabilities: {
          effort: true,
          midSessionModelSwitch: true,
          fork: true,
          rollback: false,
          sessionListing: true,
          sessionRename: true,
          thinking: true,
          betas: true,
          rewind: true,
          sessionResume: true,
          promptSuggestions: true,
          elicitation: true,
          fileCheckpointing: true,
          contextCompacting: true,
          skillSharing: true,
          toolPolicy: ["ask", "allow-all"],
        },
      };

      try {
        var stream = sdk.query({ prompt: mq, options: warmupOptions });

        for await (var msg of stream) {
          if (msg.type === "system" && msg.subtype === "init") {
            result.skills = msg.skills || [];
            result.defaultModel = msg.model || "";
            result.slashCommands = msg.slash_commands || [];
            result.fastModeState = msg.fast_mode_state || null;

            try {
              var models = await stream.supportedModels();
              result.models = require("../providers/claude-model-descriptions").list(models);
              _cachedModels = result.models;
            } catch (e) {
              // supportedModels may fail, models list will be empty
            }

            ac.abort();
            break;
          }
        }
      } catch (e) {
        if (e && e.name !== "AbortError" && !(e.message && e.message.indexOf("aborted") !== -1)) {
          throw e;
        }
      }

      return result;
    }

    // Worker-based warmup
    var worker;
    var workerCwd = (initOpts && initOpts.cwd) || _cwd;
    try {
      worker = spawnWorker(linuxUser, workerScriptPath, workerCwd);
    } catch (e) {
      throw new Error("Failed to spawn warmup worker for " + linuxUser + ": " + (e.message || e));
    }

    try {
      await worker.readyPromise;
    } catch (e) {
      cleanupWorker(worker);
      throw new Error("Warmup worker failed to connect: " + (e.message || e));
    }

    var warmupOptions = { cwd: workerCwd, settingSources: ["user", "project", "local"], settings: { disableAllHooks: true } };
    warmupOptions.plugins = getSharedSkillPlugins(initOpts.originalHome === null ? null : worker.home, null, workerCwd, initOpts.env, null, worker.uid);
    if (_claudeBinaryPath) warmupOptions.pathToClaudeCodeExecutable = _claudeBinaryPath;
    if (initOpts && initOpts.dangerouslySkipPermissions) {
      warmupOptions.permissionMode = "bypassPermissions";
      warmupOptions.allowDangerouslySkipPermissions = true;
    }

    return new Promise(function(resolve, reject) {
      var warmupDone = false;

      worker.onMessage(function(msg) {
        if (msg.type === "warmup_done" && !warmupDone) {
          warmupDone = true;
          var r = msg.result || {};
          resolve({
            models: require("../providers/claude-model-descriptions").list(r.models),
            defaultModel: r.model || "",
            skills: r.skills || [],
            slashCommands: r.slashCommands || [],
            fastModeState: r.fastModeState || null,
            capabilities: {
              effort: true,
              midSessionModelSwitch: true,
              fork: true,
              rollback: false,
              sessionListing: true,
              sessionRename: true,
              thinking: true,
              betas: true,
              rewind: true,
              sessionResume: true,
              promptSuggestions: true,
              elicitation: true,
              fileCheckpointing: true,
              contextCompacting: true,
              skillSharing: true,
              toolPolicy: ["ask", "allow-all"],
            },
          });
          worker.kill();
        } else if (msg.type === "warmup_error" && !warmupDone) {
          warmupDone = true;
          worker.kill();
          reject(new Error(msg.error || "Warmup failed"));
        }
      });

      worker.send({ type: "warmup", options: warmupOptions });
    });
  };

  return adapter;
}

module.exports = {
  createClaudeAdapter: createClaudeAdapter,
  createMessageQueue: createMessageQueue,
  contractTestKit: {
    createMessageQueue: createMessageQueue,
    createQueryHandle: createQueryHandle,
    createWorkerQueryHandle: createWorkerQueryHandle,
    hasWritableWorkerConnection: hasWritableWorkerConnection,
    sendWorkerMessage: sendWorkerMessage,
    canReuseWorker: canReuseWorker,
    buildWorkerQueryOptions: buildWorkerQueryOptions,
    normalizeEvent: flattenEvent,
    attachPreToolUsePolicy: attachPreToolUsePolicy,
  },
};
