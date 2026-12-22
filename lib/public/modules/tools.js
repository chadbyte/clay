import { showAgentChoice, settleAgentChoice } from './ask-user-choice.js';
import { createSessionToolItem, createSessionToolGroup, sessionToolGroupSummary } from './session-tool-item.js';
import { renderProductReview } from './product-review.js';
import { applyClayToolItem, applyClayToolResult, finishClayToolItem, findEndedClayTool, clayToolResultGroup, bindDisclosure, bindToolGroupDisclosure, syncToolGroupDisclosure, syncClayToolGroup } from './clay-tool-activity.js';
import { rememberMountedToolGroup, mountedToolGroup, transcriptToolGroups, popupChatRenderingEnabled, popupChatRenderingActive, syncPopupActivityGroup, syncPopupChatToolGroups as syncPopupGroups } from './popup-chat-rendering.js';
import { escapeHtml, copyToClipboard } from './utils.js';
import { iconHtml, refreshIcons } from './icons.js';
import { renderMarkdown, highlightCodeBlocks, renderMermaidBlocks } from './markdown.js';
import { renderUnifiedDiff, renderSplitDiff, renderPatchDiff, reconstructPatchSources } from './diff.js';
import { openFile } from './filebrowser.js';
import { mateAvatarUrl } from './avatar.js';
import { getChatLayout } from './theme.js';
import { store } from './store.js';
import { getWs } from './ws-ref.js';
import { currentPaneReview } from './pane-binding.js';
import { applyPermissionHints } from './permission-hints.js';
import { VENDOR_NAMES } from './app-rendering.js';
import { startThinkingSegment, appendThinkingText, stopThinkingSegment, resetThinkingTurn, clearThinkingState, saveThinkingState, restoreThinkingState, updateThinkingTokenEstimate } from './thinking-lifecycle.js';
import { buildElicitationCard, markElicitationCard, showElicitationError } from './elicitation-form.js';
import { findAskUserCard, getAskUserRequestKey, hasAskUserRequest, rememberAskUserRequest, markAskUserRequestAnswered, saveAskUserState, restoreAskUserState, resetAskUserState } from './ask-user-state.js';
import { getProjectAssistantPlaceholder, resolveProjectAssistantIdentity, applyProjectAssistantIdentity } from './project-chat-identity.js';

var ctx;

// During history replay, individual tool renders (todos, file edits, command
// outputs) must not auto-scroll. The history_done handler arms sticky-bottom
// which pins the viewport to the true bottom after the whole replay settles.
// Per-tool scroll calls during replay fight that and re-anchor the user to
// whichever tool widget grew last (commonly the todo widget).
function maybeScrollToBottom() {
  if (store.get('replayingHistory')) return;
  if (ctx && ctx.scrollToBottom) ctx.scrollToBottom();
}

// --- Plan mode state ---
var inPlanMode = false;
var planContent = null;
var currentPlanCardEl = null;

// --- Todo state ---
var todoItems = [];
var todoWidgetEl = null;
var todoWidgetVisible = true; // whether in-chat widget is in viewport
var todoObserver = null;
// When a session is resumed without a live SDK process and still has
// pending/in_progress items, the widget is rendered in compact mode
// (header + count only) so it doesn't anchor visual position mid-page
// or extend the sticky-bottom settle window with a tall element.
var todoDeadCompact = false;
var todoMeta = {
  variant: "tasks",
  title: "Tasks",
  icon: "list-checks",
  showProgress: true,
  showCompletedCount: true,
  stickyEnabled: true,
};

// --- Tool tracking ---
var tools = {};
var pendingPermissions = {};
var deferredHistoryResults = new WeakMap();

// --- Tool group tracking ---
var currentToolGroup = null;
var toolGroupCounter = 0;
var toolGroups = {};

// --- Tool helpers ---
var PLAN_MODE_TOOLS = { EnterPlanMode: 1, ExitPlanMode: 1 };
var TODO_TOOLS = { TodoWrite: 1, TaskCreate: 1, TaskUpdate: 1, TaskList: 1, TaskGet: 1 };
var HIDDEN_RESULT_TOOLS = { EnterPlanMode: 1, ExitPlanMode: 1, TaskCreate: 1, TaskUpdate: 1, TaskList: 1, TaskGet: 1, TodoWrite: 1 };

// --- Tool group helpers ---
function closeToolGroup() {
  if (currentToolGroup) {
    currentToolGroup.closed = true;
  }
  currentToolGroup = null;
}

function findToolGroup(groupId) {
  return toolGroups[groupId] || null;
}


function updateToolGroupHeader(group) {
  if (!group || !group.el) return;
  var popupChat = group.popupChat && popupChatRenderingActive();
  var label = group.el.querySelector(".tool-group-label");
  var summary = sessionToolGroupSummary(group, tools);
  if (label && !popupChat) label.textContent = summary;

  var allDone = group.doneCount >= group.toolCount;
  var statusIcon = group.el.querySelector(".tool-group-status-icon");
  var bullet = group.el.querySelector(".tool-group-bullet");
  if (bullet) bullet.classList.toggle("error", allDone && group.errorCount > 0);

  if (allDone) {
    group.el.classList.add("done");
    if (group.errorCount > 0) {
      statusIcon.innerHTML = '<span class="err-icon">' + iconHtml("alert-triangle") + '</span>';
    } else {
      statusIcon.innerHTML = '<span class="check">' + iconHtml("check") + '</span>';
    }
    refreshIcons();
  }

  // Show group header only when 2+ visible tools (or always in a Mate conversation)
  var header = group.el.querySelector(".tool-group-header");
  var isMate = group.el.classList.contains("mate-tool-group");
  if (popupChat) {
    group.el.style.display = "";
    header.style.display = "";
    if (!group.userToggled) group.el.classList.add("collapsed");
  } else if (isMate) {
    // Mate conversation: hide entire group when no tools, show collapsed when tools exist
    if (group.toolCount === 0) {
      group.el.style.display = "none";
    } else {
      group.el.style.display = "";
      header.style.display = "";
      if (!group.userToggled) {
        group.el.classList.add("collapsed");
      }
    }
  } else if (group.toolCount >= 2) {
    header.style.display = "";
    // When 2+ tools, ensure collapsed by default (unless user already toggled)
    if (!group.userToggled && !group.el.classList.contains("expanded-by-user")) {
      group.el.classList.add("collapsed");
    }
  } else {
    header.style.display = "none";
    group.el.classList.remove("collapsed");
  }
  syncToolGroupDisclosure(group.el);
  if (popupChat) syncPopupActivityGroup(group);
  syncClayToolGroup(group);
}

export function syncPopupChatToolGroups(enabled) {
  var identity = resolveProjectAssistantIdentity();
  var groups = transcriptToolGroups(ctx.messagesEl);
  var restoring = groups.filter(function (group) { return group.popupChat; });
  syncPopupGroups(enabled, groups, identity);
  restoring.forEach(function (group) { if (!group.popupChat) updateToolGroupHeader(group); });
}

function isPlanFile(filePath) {
  var info = (store.get('vendorInfo') || {})[store.get('currentVendor')] || {};
  return !!filePath && (info.planPathSegments || []).some(function (segment) { return filePath.indexOf(segment) !== -1; });
}

export function toolSummary(name, input) {
  if (!input || typeof input !== "object") return "";
  switch (name) {
    case "Read": return shortPath(input.file_path);
    case "Edit": return shortPath(input.file_path);
    case "Write": return shortPath(input.file_path);
    case "Bash": return (input.command || "").substring(0, 80);
    case "Glob": return input.pattern || "";
    case "Grep": return (input.pattern || "") + (input.path ? " in " + shortPath(input.path) : "");
    case "WebFetch": return input.url || "";
    case "WebSearch": return input.query || "";
    case "Task": return input.description || "";
    case "EnterPlanMode": return "";
    case "ExitPlanMode": return "";
    default: return JSON.stringify(input).substring(0, 60);
  }
}

export function toolActivityText(name, input) {
  if (name === "Bash" && input && input.description) return input.description;
  if (name === "Read" && input && input.file_path) return "Reading " + shortPath(input.file_path);
  if (name === "Edit" && input && input.file_path) return "Editing " + shortPath(input.file_path);
  if (name === "Write" && input && input.file_path) return "Writing " + shortPath(input.file_path);
  if (name === "Grep" && input && input.pattern) return "Searching for " + input.pattern;
  if (name === "Glob" && input && input.pattern) return "Finding " + input.pattern;
  if (name === "WebSearch" && input && input.query) return "Searching: " + input.query;
  if (name === "WebFetch") return "Fetching URL...";
  if (name === "Task" && input && input.description) return input.description;
  if (name === "EnterPlanMode") return "Entering plan mode...";
  if (name === "ExitPlanMode") return "Finalizing the plan...";
  return "Running " + name + "...";
}

// The sublabel for a call that has finished. `toolActivityText` is written in
// the present progressive for a call in flight, so re-asserting it after a
// result has arrived leaves a finished card claiming to still be running —
// which is how a failed custom tool ended up reading "Running
// send_to_partner..." beside its own error output.
//
// Only ever used where a result exists, so a genuinely in-flight call is never
// relabelled. A failure states so plainly; a success keeps whatever specific
// description the activity text produced ("Reading foo.js"), because that still
// describes the call accurately, and only the generic present-progressive
// fallback is replaced.
export function toolTerminalText(name, input, isError) {
  if (isError) return name + " failed";
  var activity = toolActivityText(name, input);
  return activity === "Running " + name + "..." ? name : activity;
}

function shortPath(p) {
  if (!p) return "";
  var parts = p.split("/");
  return parts.length > 3 ? ".../" + parts.slice(-3).join("/") : p;
}

// --- AskUserQuestion ---
export function renderAskUserQuestion(toolId, input, agentChoice) {
  var existingCard = findAskUserCard(ctx.messagesEl, toolId);
  if (existingCard) return existingCard;
  if (hasAskUserRequest(toolId)) return null;

  ctx.finalizeAssistantBlock();
  stopThinking();
  closeToolGroup();

  var questions = input.questions || [];
  if (questions.length === 0) return;

  var container = document.createElement("div");
  container.className = "ask-user-container";
  if (input.source === "mcp-import") container.classList.add("mcp-import-consent");
  container.dataset.toolId = toolId;
  var requestKey = getAskUserRequestKey(toolId);
  container.dataset.askUserRequestKey = requestKey;
  rememberAskUserRequest(toolId);

  // Mate conversation: wrap in avatar + content layout (same as msg-assistant)
  var mateContentWrap = null;
  if (resolveProjectAssistantIdentity().kind === 'mate') {
    container.classList.add("mate-ask-user");
    var identity = resolveProjectAssistantIdentity();
    var mateName = identity.name;
    var mateAvatar = identity.avatarUrl;

    var avi = document.createElement("img");
    avi.className = "dm-bubble-avatar";
    avi.src = mateAvatar;
    container.appendChild(avi);

    mateContentWrap = document.createElement("div");
    mateContentWrap.className = "dm-bubble-content";

    var headerEl = document.createElement("div");
    headerEl.className = "dm-bubble-header";
    headerEl.innerHTML =
      '<span class="dm-bubble-name">' + escapeHtml(mateName) + '</span>' +
      '<span class="dm-bubble-time">' + String(new Date().getHours()).padStart(2, "0") + ":" + String(new Date().getMinutes()).padStart(2, "0") + '</span>';
    mateContentWrap.appendChild(headerEl);
  }

  var answers = {};
  var multiSelections = {};
  if (agentChoice) {
    container.dataset.agentChoice = "true";
    showAgentChoice(container, agentChoice);
  }

  questions.forEach(function (q, qIdx) {
    var qDiv = document.createElement("div");
    qDiv.className = "ask-user-question";

    if (q.header) {
      var qHeader = document.createElement("div");
      qHeader.className = "ask-user-question-header";
      qHeader.textContent = q.header;
      qDiv.appendChild(qHeader);
    }

    var qText = document.createElement("div");
    qText.className = "ask-user-question-text";
    qText.textContent = q.question || "";
    if (renderProductReview(qText, q)) qDiv.dataset.answerLabel = q.review.action;
    qDiv.appendChild(qText);

    var optionsDiv = document.createElement("div");
    optionsDiv.className = "ask-user-options";

    var isMulti = q.multiSelect || false;
    var suggested = agentChoice ? agentChoice.choices[qIdx] : [];
    if (isMulti) multiSelections[qIdx] = new Set(suggested);
    else if (suggested.length) answers[qIdx] = suggested[0];

    (q.options || []).forEach(function (opt) {
      var btn = document.createElement("button");
      btn.className = "ask-user-option";
      if (suggested.indexOf(opt.label) >= 0) btn.classList.add("selected");
      btn.innerHTML =
        '<div class="option-label"></div>' +
        (opt.description ? '<div class="option-desc"></div>' : '');
      btn.querySelector(".option-label").textContent = opt.label;
      if (opt.description) btn.querySelector(".option-desc").textContent = opt.description;
      if (opt.markdown) {
        var pre = document.createElement("pre");
        pre.className = "option-markdown";
        pre.textContent = opt.markdown;
        btn.appendChild(pre);
      }

      btn.addEventListener("click", function () {
        if (container.classList.contains("answered")) return;

        if (isMulti) {
          delete answers[qIdx];
          otherInput.value = "";
          var set = multiSelections[qIdx];
          if (set.has(opt.label)) {
            set.delete(opt.label);
            btn.classList.remove("selected");
          } else {
            set.add(opt.label);
            btn.classList.add("selected");
          }
        } else {
          optionsDiv.querySelectorAll(".ask-user-option").forEach(function (b) {
            b.classList.remove("selected");
          });
          btn.classList.add("selected");
          answers[qIdx] = opt.label;
          otherInput.value = "";
        }
      });

      optionsDiv.appendChild(btn);
    });

    qDiv.appendChild(optionsDiv);

    // "Other" text input
    var otherDiv = document.createElement("div");
    otherDiv.className = "ask-user-other";
    var otherInput = document.createElement("input");
    otherInput.type = "text";
    otherInput.placeholder = "Other...";
    if (suggested.length && !(q.options || []).length) otherInput.value = answers[qIdx] = suggested[0];
    otherInput.addEventListener("input", function () {
      if (container.classList.contains("answered")) return;
      if (!otherInput.value.trim()) delete answers[qIdx];
      if (otherInput.value.trim()) {
        optionsDiv.querySelectorAll(".ask-user-option").forEach(function (b) {
          b.classList.remove("selected");
        });
        if (isMulti) multiSelections[qIdx] = new Set();
        answers[qIdx] = otherInput.value.trim();
      }
    });
    otherInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        submitAskUserAnswer(container, toolId, questions, answers, multiSelections);
      }
    });
    otherDiv.appendChild(otherInput);
    if (q.allowOther !== false || !(q.options || []).length) qDiv.appendChild(otherDiv);
    container.appendChild(qDiv);
  });

  // Submit button: always show
  var submitBtn = document.createElement("button");
  submitBtn.className = "ask-user-submit";
  submitBtn.textContent = "Submit";
  submitBtn.addEventListener("click", function () {
    submitAskUserAnswer(container, toolId, questions, answers, multiSelections);
  });
  var actions = document.createElement("div");
  actions.className = "ask-user-actions";
  actions.appendChild(submitBtn);

  // Skip button
  var skipBtn = document.createElement("button");
  skipBtn.className = "ask-user-skip";
  skipBtn.textContent = "Skip";
  skipBtn.addEventListener("click", function () {
    if (!currentPaneReview(container)) return;
    if (container.classList.contains("answered")) return;
    container.classList.add("answered");
    markAskUserRequestAnswered(toolId);
    enableMainInput();
    if (ctx.ws && ctx.connected) {
      ctx.ws.send(JSON.stringify({ type: "stop", paneBinding: container.paneBinding || undefined }));
    }
  });
  actions.appendChild(skipBtn);
  container.appendChild(actions);

  // Mate conversation: move all content into the bubble content wrapper
  if (mateContentWrap) {
    var children = [];
    for (var ci = 0; ci < container.childNodes.length; ci++) {
      if (container.childNodes[ci] !== container.querySelector(".dm-bubble-avatar")) {
        children.push(container.childNodes[ci]);
      }
    }
    for (var cj = 0; cj < children.length; cj++) {
      mateContentWrap.appendChild(children[cj]);
    }
    container.appendChild(mateContentWrap);
  }

  container.paneBinding = store.get("panePendingBinding") || store.get("paneCommittedBinding") || null;
  ctx.addToMessages(container);
  disableMainInput();
  ctx.setActivity(null);
  maybeScrollToBottom();
}

export function disableMainInput() {
  ctx.inputEl.disabled = true;
  ctx.inputEl.placeholder = "Answer the question above to continue...";
}

export function enableMainInput() {
  ctx.inputEl.disabled = false;
  ctx.inputEl.placeholder = getProjectAssistantPlaceholder(store.snap(), store.get('currentVendor'));
}

function submitAskUserAnswer(container, toolId, questions, answers, multiSelections) {
  if (!currentPaneReview(container)) return;
  if (container.classList.contains("answered") || container.dataset.askUserSubmitted === "true") return;

  var result = {};
  for (var i = 0; i < questions.length; i++) {
    var q = questions[i];
    if (q.multiSelect && multiSelections[i] && multiSelections[i].size > 0) {
      result[i] = container.dataset.agentChoice ? Array.from(multiSelections[i]) : Array.from(multiSelections[i]).join(", ");
    } else if (answers[i]) {
      result[i] = answers[i];
    }
  }

  if (Object.keys(result).length === 0) return;
  if (container.dataset.agentChoice) {
    if (!ctx.ws || !ctx.connected || questions.some(function (q, i) { return q.required !== false && !result[i]; })) return;
    ctx.ws.send(JSON.stringify({ type: "ask_user_response", paneBinding: container.paneBinding || undefined, toolId: toolId, answers: result }));
    return;
  }

  container.classList.add("answered");
  container.dataset.askUserSubmitted = "true";
  enableMainInput();
  if (ctx.stopUrgentBlink) ctx.stopUrgentBlink();

  // Show user's answers inline
  showAnswerSummary(container, questions, result);

  if (ctx.ws && ctx.connected) {
    ctx.ws.send(JSON.stringify({
      type: "ask_user_response",
      paneBinding: container.paneBinding || undefined,
      toolId: toolId,
      answers: result,
    }));
  }
}

function showAnswerSummary(container, questions, answers) {
  if (!answers || Object.keys(answers).length === 0) return;
  var existing = container.querySelector(".ask-user-answer-summary");
  if (existing) return;
  var summary = document.createElement("div");
  summary.className = "ask-user-answer-summary";
  for (var key in answers) {
    if (!answers.hasOwnProperty(key)) continue;
    var row = document.createElement("div");
    row.className = "ask-user-answer-row";
    var qi = parseInt(key, 10);
    var questionNode = container.querySelectorAll(".ask-user-question")[qi];
    var label = questionNode && questionNode.dataset.answerLabel || (questions && questions[qi] && (questions[qi].header || questions[qi].question)) || "Answer";
    row.innerHTML = '<span class="ask-user-answer-label">' + escapeHtml(label) + '</span>' +
      '<span class="ask-user-answer-value">' + escapeHtml(String(answers[key])) + '</span>';
    summary.appendChild(row);
  }
  // Insert before submit button
  var submitBtn = container.querySelector(".ask-user-submit");
  if (submitBtn) {
    submitBtn.parentNode.insertBefore(summary, submitBtn);
  } else {
    container.appendChild(summary);
  }
}

export function markAskUserAnswered(toolId, answers, byAgent) {
  var container = findAskUserCard(ctx.messagesEl, toolId);
  if (container && !container.classList.contains("answered")) {
    container.classList.add("answered");
    markAskUserRequestAnswered(toolId);
    enableMainInput();
    if (container.dataset.agentChoice) settleAgentChoice(container, byAgent, answers);
    // Restore answers from history replay
    if (answers && Object.keys(answers).length > 0) {
      // Find matching questions from the tool_executing input
      var questions = null;
      var askQuestions = container.querySelectorAll(".ask-user-question");
      if (askQuestions.length > 0) {
        questions = [];
        for (var qi = 0; qi < askQuestions.length; qi++) {
          var qTextEl = askQuestions[qi].querySelector(".ask-user-question-text");
          questions.push({ question: qTextEl ? qTextEl.textContent : "" });
        }
      }
      showAnswerSummary(container, questions, answers);
      // Also mark selected options to match the answers
      for (var key in answers) {
        if (!answers.hasOwnProperty(key)) continue;
        var idx = parseInt(key, 10);
        if (askQuestions[idx]) {
          var answerVal = String(answers[key]);
          var options = askQuestions[idx].querySelectorAll(".ask-user-option");
          var matched = false;
          for (var oi = 0; oi < options.length; oi++) {
            var labelEl = options[oi].querySelector(".option-label");
            if (labelEl && (Array.isArray(answers[key]) ? answers[key].indexOf(labelEl.textContent) >= 0 : labelEl.textContent === answerVal)) {
              options[oi].classList.add("selected");
              matched = true;
            }
          }
          // If not matched to an option, fill the "Other" input
          if (!matched) {
            var otherInput = askQuestions[idx].querySelector(".ask-user-other input");
            if (otherInput) otherInput.value = answerVal;
          }
        }
      }
    }
  }
}

// --- Permission request ---
function permissionInputSummary(toolName, input) {
  if (!input || typeof input !== "object") return "";
  switch (toolName) {
    case "Bash": return input.command || input.description || "";
    case "Edit": return shortPath(input.file_path);
    case "Write": return shortPath(input.file_path);
    case "Read": return shortPath(input.file_path);
    case "Glob": return input.pattern || "";
    case "Grep": return (input.pattern || "") + (input.path ? " in " + shortPath(input.path) : "");
    default: return toolSummary(toolName, input);
  }
}

export function renderPermissionRequest(requestId, toolName, toolInput, decisionReason, mateId, vendor, hints) {
  if (pendingPermissions[requestId]) return;
  ctx.finalizeAssistantBlock();
  stopThinking();
  closeToolGroup();

  // ExitPlanMode: render as plan confirmation instead of generic permission
  if (toolName === "ExitPlanMode") {
    renderPlanPermission(requestId);
    applyPermissionHints(pendingPermissions[requestId], { defaultToNo: hints && hints.defaultToNo });
    return;
  }

  // Channel layout or Mate conversation: conversational "Can I ...?" style
  if (resolveProjectAssistantIdentity().kind === "mate" || getChatLayout() === "channel") {
    renderConversationalPermission(requestId, toolName, toolInput, mateId, vendor);
    applyPermissionHints(pendingPermissions[requestId], hints);
    return;
  }

  // Bubble layout: formal "Permission Required" dialog
  renderFormalPermission(requestId, toolName, toolInput, decisionReason);
  applyPermissionHints(pendingPermissions[requestId], hints);
}

function renderFormalPermission(requestId, toolName, toolInput, decisionReason) {
  var container = document.createElement("div");
  container.className = "permission-container";
  container.dataset.requestId = requestId;

  // Header
  var header = document.createElement("div");
  header.className = "permission-header";
  header.innerHTML =
    '<span class="permission-icon">' + iconHtml("shield") + '</span>' +
    '<span class="permission-title">Permission Required</span>';

  // Body
  var body = document.createElement("div");
  body.className = "permission-body";

  var summary = document.createElement("div");
  summary.className = "permission-summary";
  var summaryText = permissionInputSummary(toolName, toolInput);
  summary.innerHTML =
    '<span class="permission-tool-name"></span>' +
    (summaryText ? '<span class="permission-tool-desc"></span>' : '');
  summary.querySelector(".permission-tool-name").textContent = toolName;
  if (summaryText) {
    summary.querySelector(".permission-tool-desc").textContent = summaryText;
  }
  body.appendChild(summary);

  if (decisionReason) {
    var reason = document.createElement("div");
    reason.className = "permission-reason";
    reason.textContent = decisionReason;
    body.appendChild(reason);
  }

  // Collapsible details
  var details = document.createElement("details");
  details.className = "permission-details";
  var detailsSummary = document.createElement("summary");
  detailsSummary.textContent = "Details";
  var detailsPre = document.createElement("pre");
  detailsPre.textContent = JSON.stringify(toolInput, null, 2);
  details.appendChild(detailsSummary);
  details.appendChild(detailsPre);
  body.appendChild(details);

  // Actions
  var actions = document.createElement("div");
  actions.className = "permission-actions";

  var allowBtn = document.createElement("button");
  allowBtn.className = "permission-btn permission-allow";
  allowBtn.textContent = "Allow Once";
  allowBtn.addEventListener("click", function () {
    sendPermissionResponse(container, requestId, "allow");
  });

  var allowAlwaysBtn = document.createElement("button");
  allowAlwaysBtn.className = "permission-btn permission-allow-session";
  allowAlwaysBtn.textContent = "Allow for Session";
  allowAlwaysBtn.addEventListener("click", function () {
    sendPermissionResponse(container, requestId, "allow_always");
  });

  var denyBtn = document.createElement("button");
  denyBtn.className = "permission-btn permission-deny";
  denyBtn.textContent = "Deny";
  denyBtn.addEventListener("click", function () {
    sendPermissionResponse(container, requestId, "deny");
  });

  actions.appendChild(allowBtn);
  actions.appendChild(allowAlwaysBtn);
  actions.appendChild(denyBtn);

  container.appendChild(header);
  container.appendChild(body);
  container.appendChild(actions);
  container.paneBinding = store.get("panePendingBinding") || store.get("paneCommittedBinding") || null;
  ctx.addToMessages(container);

  pendingPermissions[requestId] = container;
  refreshIcons();
  ctx.setActivity(null);
  maybeScrollToBottom();
}

function renderPlanPermission(requestId) {
  if (pendingPermissions[requestId]) return;
  var container = document.createElement("div");
  container.className = "permission-container plan-permission";
  container.dataset.requestId = requestId;

  // Header
  var header = document.createElement("div");
  header.className = "permission-header plan-permission-header";
  header.innerHTML =
    '<span class="permission-icon">' + iconHtml("check-circle") + '</span>' +
    '<span class="permission-title">Plan Approval</span>';

  // Body (plan content already visible above, no need to repeat)
  var body = document.createElement("div");
  body.className = "permission-body";

  // Actions row 1: main buttons
  var actions = document.createElement("div");
  actions.className = "permission-actions plan-permission-actions";

  // Option 1: Clear context & auto-accept
  var clearBtn = document.createElement("button");
  clearBtn.className = "permission-btn plan-btn-clear";
  var contextPct = ctx.getContextPercent ? ctx.getContextPercent() : 0;
  clearBtn.innerHTML = iconHtml("refresh-cw") + ' <span>Clear context' +
    (contextPct > 0 ? ' <span class="plan-ctx-pct">(' + contextPct + '% used)</span>' : '') +
    ' &amp; auto-accept</span>';
  clearBtn.addEventListener("click", function () {
    sendPlanResponse(container, requestId, "allow_clear_context");
  });

  // Option 2: Auto-accept edits
  var approveBtn = document.createElement("button");
  approveBtn.className = "permission-btn permission-allow";
  approveBtn.textContent = "Auto-accept edits";
  approveBtn.addEventListener("click", function () {
    sendPlanResponse(container, requestId, "allow_accept_edits");
  });

  // Option 3: Manually approve edits
  var manualBtn = document.createElement("button");
  manualBtn.className = "permission-btn permission-allow-session";
  manualBtn.textContent = "Manually approve";
  manualBtn.addEventListener("click", function () {
    sendPlanResponse(container, requestId, "allow");
  });

  // Option 4: Reject
  var rejectBtn = document.createElement("button");
  rejectBtn.className = "permission-btn permission-deny";
  rejectBtn.textContent = "Reject";
  rejectBtn.addEventListener("click", function () {
    sendPlanResponse(container, requestId, "deny");
  });

  actions.appendChild(clearBtn);
  actions.appendChild(approveBtn);
  actions.appendChild(manualBtn);
  actions.appendChild(rejectBtn);

  // Feedback input row (Option 4: tell Claude what to change)
  var feedbackRow = document.createElement("div");
  feedbackRow.className = "plan-feedback-row";
  var feedbackInput = document.createElement("input");
  feedbackInput.type = "text";
  feedbackInput.className = "plan-feedback-input";
  feedbackInput.placeholder = "Tell Claude what to change...";
  var feedbackSendBtn = document.createElement("button");
  feedbackSendBtn.className = "plan-feedback-send";
  feedbackSendBtn.innerHTML = iconHtml("arrow-up");
  feedbackSendBtn.disabled = true;

  feedbackInput.addEventListener("input", function () {
    feedbackSendBtn.disabled = !feedbackInput.value.trim();
  });
  feedbackInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey && feedbackInput.value.trim()) {
      e.preventDefault();
      submitPlanFeedback();
    }
  });
  feedbackSendBtn.addEventListener("click", function () {
    if (feedbackInput.value.trim()) submitPlanFeedback();
  });

  function submitPlanFeedback() {
    var text = feedbackInput.value.trim();
    if (!text) return;
    sendPlanResponse(container, requestId, "deny_with_feedback", text);
  }

  feedbackRow.appendChild(feedbackInput);
  feedbackRow.appendChild(feedbackSendBtn);

  container.appendChild(header);
  container.appendChild(body);
  container.appendChild(actions);
  container.appendChild(feedbackRow);
  container.paneBinding = store.get("panePendingBinding") || store.get("paneCommittedBinding") || null;
  ctx.addToMessages(container);

  pendingPermissions[requestId] = container;
  refreshIcons();
  ctx.setActivity(null);
  maybeScrollToBottom();
  // Focus the feedback input after render
  setTimeout(function () { if (currentPaneReview(container)) feedbackInput.focus(); }, 50);
}

function sendPlanResponse(container, requestId, decision, feedback) {
  if (!currentPaneReview(container)) return;
  if (container.classList.contains("resolved")) return;
  container.classList.add("resolved");
  if (ctx.stopUrgentBlink) ctx.stopUrgentBlink();

  var labelMap = {
    "allow": "Approved (manual)",
    "allow_accept_edits": "Approved (auto-accept)",
    "allow_clear_context": "Approved (clear + auto-accept)",
    "deny": "Rejected",
    "deny_with_feedback": "Feedback sent",
  };
  var label = labelMap[decision] || decision;
  var isDeny = decision === "deny" || decision === "deny_with_feedback";
  var resolvedClass = isDeny ? "resolved-denied" : "resolved-allowed";
  container.classList.add(resolvedClass);

  // Replace actions + feedback with decision label
  var actionsEl = container.querySelector(".plan-permission-actions");
  if (actionsEl) {
    actionsEl.innerHTML = '<span class="permission-decision-label">' + label + '</span>';
  }
  var feedbackRowEl = container.querySelector(".plan-feedback-row");
  if (feedbackRowEl) feedbackRowEl.remove();

  if (ctx.ws && ctx.connected) {
    var payload = {
      type: "permission_response",
      paneBinding: container.paneBinding || undefined,
      requestId: requestId,
      decision: decision,
    };
    if (feedback) payload.feedback = feedback;
    if (decision === "allow_clear_context" && planContent) {
      payload.planContent = planContent;
    }
    ctx.ws.send(JSON.stringify(payload));
  }

  delete pendingPermissions[requestId];
}

function matePermissionInfo(toolName, toolInput) {
  var input = toolInput && typeof toolInput === "object" ? toolInput : {};
  var verb = "use " + toolName;
  var target = "";

  switch (toolName) {
    case "Write": verb = "write to"; target = shortPath(input.file_path); break;
    case "Edit": verb = "edit"; target = shortPath(input.file_path); break;
    case "Read": verb = "read"; target = shortPath(input.file_path); break;
    case "Bash": verb = "run"; target = input.description || (input.command || "").substring(0, 80); break;
    case "Grep": verb = "search"; target = input.pattern || ""; break;
    case "Glob": verb = "search for files in"; target = input.pattern || ""; break;
    case "WebFetch": verb = "fetch"; target = input.url || ""; break;
    case "WebSearch": verb = "search the web for"; target = input.query || ""; break;
  }
  return { verb: verb, target: target };
}

function resolvePermissionIdentity(mateId, vendor) {
  // Use the Mate bound to this session, including legacy DM targets.
  if (resolveProjectAssistantIdentity().kind === 'mate') {
    var identity = resolveProjectAssistantIdentity();
    var name = identity.name;
    var avatar = identity.avatarUrl;
    // Override if specific mateId provided (e.g. @mention)
    if (mateId && ctx.getMateById) {
      var mentionMate = ctx.getMateById(mateId);
      if (mentionMate) {
        name = (mentionMate.profile && mentionMate.profile.displayName) || mentionMate.displayName || mentionMate.name || name;
        avatar = mateAvatarUrl(mentionMate, 36);
      }
    }
    return { name: name, avatar: avatar };
  }
  // Channel with Mate mention
  if (mateId && ctx.getMateById) {
    var mate = ctx.getMateById(mateId);
    if (mate) {
      return {
        name: (mate.profile && mate.profile.displayName) || mate.displayName || mate.name || "Mate",
        avatar: mateAvatarUrl(mate, 36)
      };
    }
  }
  // Project chat: use vendor name and avatar
  var vendorAvatars = {
    claude: "/claude-code-avatar.png",
    codex: "/codex-avatar.png",
    antigravity: "/antigravity-avatar.png",
    opencode: "/opencode-avatar.svg",
    kimi: "/kimi-avatar.svg",
    grok: "/grok-avatar.svg",
    copilot: "/copilot-avatar.svg",
    qwen: "/qwen-avatar.svg",
    junie: "/junie-avatar.svg",
    kiro: "/kiro-avatar.svg",
  };
  var vendorName = (vendor && VENDOR_NAMES[vendor]) || VENDOR_NAMES.claude;
  return {
    name: vendorName,
    avatar: (vendor && vendorAvatars[vendor]) || vendorAvatars.claude,
  };
}

function renderConversationalPermission(requestId, toolName, toolInput, mateId, vendor) {
  var identity = resolvePermissionIdentity(mateId, vendor);
  var info = matePermissionInfo(toolName, toolInput);
  var askMsg = "Can I " + info.verb + (info.target ? " " + info.target : "") + "?";

  var container = document.createElement("div");
  container.className = "permission-container mate-permission";
  container.dataset.requestId = requestId;

  // Avatar (left column)
  var avi = document.createElement("img");
  avi.className = "dm-bubble-avatar dm-bubble-avatar-mate";
  avi.src = identity.avatar;
  avi.alt = "";
  container.appendChild(avi);

  // Content (right column)
  var content = document.createElement("div");
  content.className = "dm-bubble-content";

  // Name + time header
  var headerRow = document.createElement("div");
  headerRow.className = "dm-bubble-header";
  headerRow.innerHTML =
    '<span class="dm-bubble-name">' + escapeHtml(identity.name) + '</span>' +
    '<span class="dm-bubble-time">' + String(new Date().getHours()).padStart(2, "0") + ":" + String(new Date().getMinutes()).padStart(2, "0") + '</span>';
  content.appendChild(headerRow);

  // Ask text
  var askEl = document.createElement("div");
  askEl.className = "mate-perm-ask";
  askEl.textContent = askMsg;
  content.appendChild(askEl);

  // Collapsible details
  var details = document.createElement("details");
  details.className = "mate-perm-details";
  var summary = document.createElement("summary");
  summary.textContent = "Details";
  var pre = document.createElement("pre");
  pre.textContent = JSON.stringify(toolInput, null, 2);
  details.appendChild(summary);
  details.appendChild(pre);
  content.appendChild(details);

  // Buttons
  var actions = document.createElement("div");
  actions.className = "permission-actions mate-permission-actions";

  var allowBtn = document.createElement("button");
  allowBtn.className = "mate-permission-reply mate-permission-allow";
  allowBtn.textContent = "Sure";
  allowBtn.addEventListener("click", function () {
    sendPermissionResponse(container, requestId, "allow");
  });

  var alwaysBtn = document.createElement("button");
  alwaysBtn.className = "mate-permission-reply mate-permission-always";
  alwaysBtn.textContent = "Allow for session";
  alwaysBtn.addEventListener("click", function () {
    sendPermissionResponse(container, requestId, "allow_always");
  });

  var denyBtn = document.createElement("button");
  denyBtn.className = "mate-permission-reply mate-permission-deny";
  denyBtn.textContent = "No";
  denyBtn.addEventListener("click", function () {
    sendPermissionResponse(container, requestId, "deny");
  });

  actions.appendChild(allowBtn);
  actions.appendChild(alwaysBtn);
  actions.appendChild(denyBtn);
  content.appendChild(actions);

  container.appendChild(content);

  container.paneBinding = store.get("panePendingBinding") || store.get("paneCommittedBinding") || null;
  ctx.addToMessages(container);
  pendingPermissions[requestId] = container;
  refreshIcons();
  ctx.setActivity(null);
  maybeScrollToBottom();
}

function sendPermissionResponse(container, requestId, decision) {
  if (!currentPaneReview(container)) return;
  if (container.classList.contains("resolved")) return;
  container.classList.add("resolved");
  if (ctx.stopUrgentBlink) ctx.stopUrgentBlink();

  var label = decision === "deny" ? "Denied" : decision === "allow_always" ? "Allowed for session" : "Allowed";
  var resolvedClass = decision === "deny" ? "resolved-denied" : "resolved-allowed";
  container.classList.add(resolvedClass);

  // Replace actions with decision label
  var actions = container.querySelector(".permission-actions");
  if (actions) {
    actions.innerHTML = '<span class="permission-decision-label">' + label + '</span>';
  }

  if (ctx.ws && ctx.connected) {
    ctx.ws.send(JSON.stringify({
      type: "permission_response",
      paneBinding: container.paneBinding || undefined,
      requestId: requestId,
      decision: decision,
    }));
  }

  delete pendingPermissions[requestId];
}

export function markPermissionResolved(requestId, decision) {
  var container = pendingPermissions[requestId];
  if (!container) {
    // Find by data attribute (history replay)
    container = ctx.messagesEl.querySelector('[data-request-id="' + requestId + '"]');
  }
  if (!container || container.classList.contains("resolved")) return;

  container.classList.add("resolved");

  // Plan-specific decisions
  var planLabelMap = {
    "allow_accept_edits": "Approved (auto-accept)",
    "allow_clear_context": "Approved (clear + auto-accept)",
    "deny_with_feedback": "Feedback sent",
  };
  var isDeny = decision === "deny" || decision === "deny_with_feedback";
  var resolvedClass = isDeny ? "resolved-denied" : "resolved-allowed";
  container.classList.add(resolvedClass);

  var label = planLabelMap[decision] || (decision === "deny" ? "Denied" : decision === "allow_always" ? "Allowed for session" : "Allowed");
  var actions = container.querySelector(".permission-actions") || container.querySelector(".plan-permission-actions");
  if (actions) {
    actions.innerHTML = '<span class="permission-decision-label">' + label + '</span>';
  }
  // Remove feedback row if present (plan permission)
  var feedbackRow = container.querySelector(".plan-feedback-row");
  if (feedbackRow) feedbackRow.remove();

  delete pendingPermissions[requestId];
}

export function markPermissionCancelled(requestId) {
  var container = pendingPermissions[requestId];
  if (!container) {
    container = ctx.messagesEl.querySelector('[data-request-id="' + requestId + '"]');
  }
  if (!container || container.classList.contains("resolved")) return;

  container.classList.add("resolved", "resolved-cancelled");
  var actions = container.querySelector(".permission-actions");
  if (actions) {
    actions.innerHTML = '<span class="permission-decision-label">Cancelled</span>';
  }

  delete pendingPermissions[requestId];
}

// --- MCP elicitation rendering ---
// Form building, validation and resolved states live in elicitation-form.js.

var pendingElicitations = {};

function findElicitationCard(requestId) {
  return pendingElicitations[requestId]
    || ctx.messagesEl.querySelector('.elicitation-container[data-request-id="' + requestId + '"]');
}

export function renderElicitationRequest(msg) {
  if (pendingElicitations[msg.requestId]) return;
  ctx.finalizeAssistantBlock();
  stopThinking();
  closeToolGroup();
  var container = buildElicitationCard(msg, function () {
    if (ctx.stopUrgentBlink) ctx.stopUrgentBlink();
  });
  container.paneBinding = store.get("panePendingBinding") || store.get("paneCommittedBinding") || null;
  ctx.addToMessages(container);
  pendingElicitations[msg.requestId] = container;
  refreshIcons();
  ctx.setActivity(null);
  maybeScrollToBottom();
}

export function markElicitationResolved(requestId, action) {
  markElicitationCard(findElicitationCard(requestId), action);
  delete pendingElicitations[requestId];
}

export function markElicitationError(requestId, error, expired) {
  showElicitationError(findElicitationCard(requestId), error, expired);
  if (expired) delete pendingElicitations[requestId];
}

// --- Host user dialog (SDK request_user_dialog) ---
// Generic, defensive renderer. We declare only kinds we handle in
// supportedDialogKinds (server side), but treat the payload as opaque: render
// a human message + any provided choices, fall back to Proceed/Cancel, and
// log the raw payload so unseen shapes can be refined. Cancel is always safe.

var pendingUserDialogs = {};

function sendUserDialogResponse(container, requestId, behavior, result) {
  if (!currentPaneReview(container)) return;
  if (container.classList.contains("resolved")) return;
  container.classList.add("resolved");
  if (ctx.stopUrgentBlink) ctx.stopUrgentBlink();

  var isCancel = behavior !== "completed";
  container.classList.add(isCancel ? "resolved-denied" : "resolved-allowed");

  var actions = container.querySelector(".permission-actions");
  if (actions) {
    actions.innerHTML = '<span class="permission-decision-label">' + (isCancel ? "Cancelled" : "Submitted") + '</span>';
  }

  if (ctx.ws && ctx.connected) {
    var msg = {
      type: "user_dialog_response",
      paneBinding: container.paneBinding || undefined,
      requestId: requestId,
      behavior: isCancel ? "cancelled" : "completed",
    };
    if (!isCancel) msg.result = result;
    ctx.ws.send(JSON.stringify(msg));
  }

  delete pendingUserDialogs[requestId];
}

export function renderUserDialogRequest(msg) {
  if (pendingUserDialogs[msg.requestId]) return;
  ctx.finalizeAssistantBlock();
  stopThinking();
  closeToolGroup();

  var payload = msg.payload || {};
  try { console.log("[user_dialog] kind=" + msg.dialogKind + " payload=", payload); } catch (e) {}

  var container = document.createElement("div");
  container.className = "permission-container user-dialog-container";
  container.dataset.requestId = msg.requestId;

  // Header
  var titleText = payload.title || "Claude needs a decision";
  var header = document.createElement("div");
  header.className = "permission-header";
  header.innerHTML =
    '<span class="permission-icon">' + iconHtml("key") + '</span>' +
    '<span class="permission-title">' + escapeHtml(titleText) + '</span>';

  // Body: best-effort human message from common payload fields
  var body = document.createElement("div");
  body.className = "permission-body";
  var messageText = payload.message || payload.prompt || payload.question || payload.text || "";
  if (messageText) {
    var messageEl = document.createElement("div");
    messageEl.className = "permission-reason";
    messageEl.textContent = String(messageText);
    body.appendChild(messageEl);
  }
  var kindEl = document.createElement("div");
  kindEl.className = "user-dialog-kind";
  kindEl.style.cssText = "margin-top: 6px; font-size: 11px; color: var(--text-muted);";
  kindEl.textContent = msg.dialogKind || "dialog";
  body.appendChild(kindEl);

  // Actions
  var actions = document.createElement("div");
  actions.className = "permission-actions";

  // If the payload carries explicit choices, render one button per choice.
  var choices = Array.isArray(payload.options) ? payload.options
    : Array.isArray(payload.choices) ? payload.choices
    : null;

  if (choices && choices.length) {
    for (var i = 0; i < choices.length; i++) {
      (function (choice) {
        var label = (choice && (choice.label || choice.title || choice.name)) || String(choice);
        var value = (choice && ("value" in choice)) ? choice.value : choice;
        var btn = document.createElement("button");
        btn.className = "permission-btn permission-allow";
        btn.textContent = label;
        btn.addEventListener("click", function () {
          sendUserDialogResponse(container, msg.requestId, "completed", value);
        });
        actions.appendChild(btn);
      })(choices[i]);
    }
  } else {
    var proceedBtn = document.createElement("button");
    proceedBtn.className = "permission-btn permission-allow";
    proceedBtn.textContent = "Proceed";
    proceedBtn.addEventListener("click", function () {
      sendUserDialogResponse(container, msg.requestId, "completed", {});
    });
    actions.appendChild(proceedBtn);
  }

  var cancelBtn = document.createElement("button");
  cancelBtn.className = "permission-btn permission-deny";
  cancelBtn.textContent = "Cancel";
  cancelBtn.addEventListener("click", function () {
    sendUserDialogResponse(container, msg.requestId, "cancelled", null);
  });
  actions.appendChild(cancelBtn);

  container.appendChild(header);
  container.appendChild(body);
  container.appendChild(actions);
  container.paneBinding = store.get("panePendingBinding") || store.get("paneCommittedBinding") || null;
  ctx.addToMessages(container);

  pendingUserDialogs[msg.requestId] = container;
  refreshIcons();
  ctx.setActivity(null);
  maybeScrollToBottom();
}

export function markUserDialogResolved(requestId, behavior) {
  var container = pendingUserDialogs[requestId];
  if (!container) {
    container = ctx.messagesEl.querySelector('.user-dialog-container[data-request-id="' + requestId + '"]');
  }
  if (!container || container.classList.contains("resolved")) return;

  container.classList.add("resolved");
  var isCancel = behavior !== "completed";
  container.classList.add(isCancel ? "resolved-denied" : "resolved-allowed");

  var actionsEl = container.querySelector(".permission-actions");
  if (actionsEl) {
    actionsEl.innerHTML = '<span class="permission-decision-label">' + (isCancel ? "Cancelled" : "Submitted") + '</span>';
  }
  delete pendingUserDialogs[requestId];
}

// --- Live thinking-token estimate ---
// Annotates the active thinking block's label with a running token estimate.
// No-op when no thinking block is active.
export function updateThinkingTokens(estimatedTokens) {
  updateThinkingTokenEstimate(estimatedTokens);
}

// --- Plan mode rendering ---
export function renderPlanBanner(type) {
  ctx.finalizeAssistantBlock();
  stopThinking();
  closeToolGroup();

  var el = document.createElement("div");
  el.className = "plan-banner";

  if (type === "enter") {
    inPlanMode = true;
    planContent = null;
    currentPlanCardEl = null;
    el.innerHTML =
      '<span class="plan-banner-icon">' + iconHtml("map") + '</span>' +
      '<span class="plan-banner-text">Entered plan mode</span>' +
      '<span class="plan-banner-hint">Exploring codebase and designing implementation...</span>';
    el.classList.add("plan-enter");
  } else {
    inPlanMode = false;
    el.innerHTML =
      '<span class="plan-banner-icon">' + iconHtml("check-circle") + '</span>' +
      '<span class="plan-banner-text">Plan ready for review</span>';
    el.classList.add("plan-exit");
  }

  ctx.addToMessages(el);
  refreshIcons();
  maybeScrollToBottom();
  return el;
}

export function renderPlanCard(content) {
  ctx.finalizeAssistantBlock();
  closeToolGroup();
  planContent = content;

  var el = currentPlanCardEl && currentPlanCardEl.isConnected ? currentPlanCardEl : null;
  var header;
  var body;
  var isNew = !el;
  if (!el) {
    el = document.createElement("div");
    el.className = "plan-card";

    header = document.createElement("div");
    header.className = "plan-card-header";
    header.innerHTML =
      '<span class="plan-card-icon">' + iconHtml("file-text") + '</span>' +
      '<span class="plan-card-title">Implementation Plan</span>' +
      '<button class="plan-card-copy" title="Copy plan">' + iconHtml("copy") + '</button>' +
      '<span class="plan-card-chevron">' + iconHtml("chevron-down") + '</span>';

    body = document.createElement("div");
    body.className = "plan-card-body";

    header.addEventListener("click", function () {
      el.classList.toggle("collapsed");
    });

    el.appendChild(header);
    el.appendChild(body);
    ctx.addToMessages(el);
    currentPlanCardEl = el;
  } else {
    header = el.querySelector(".plan-card-header");
    body = el.querySelector(".plan-card-body");
  }

  body.innerHTML = renderMarkdown(content);
  highlightCodeBlocks(body);
  renderMermaidBlocks(body);

  var copyBtn = header.querySelector(".plan-card-copy");
  if (copyBtn) {
    copyBtn.onclick = function (e) {
      e.stopPropagation();
      copyToClipboard(content).then(function () {
        copyBtn.innerHTML = iconHtml("check");
        refreshIcons();
        setTimeout(function () {
          copyBtn.innerHTML = iconHtml("copy");
          refreshIcons();
        }, 1500);
      });
    };
  }

  refreshIcons();
  if (isNew) maybeScrollToBottom();
  return el;
}

// --- Todo rendering ---
function todoStatusIcon(status) {
  switch (status) {
    case "completed": return iconHtml("check-circle");
    case "in_progress": return iconHtml("loader", "icon-spin");
    default: return iconHtml("circle");
  }
}

export function handleTodoWrite(input) {
  if (!input || !Array.isArray(input.todos)) return;
  todoMeta = normalizeTodoMeta(input.meta);
  todoItems = input.todos.map(function (t, i) {
    return {
      id: t.id || String(i + 1),
      content: t.content || t.subject || "",
      status: t.status || "pending",
      activeForm: t.activeForm || "",
    };
  });
  // A fresh TodoWrite during replay is just historical state. After replay
  // ends, applyDeadSessionTodoCompaction (called from history_done) decides
  // whether to compact. During live operation, sessionIsProcessing is true
  // and applyDeadSessionTodoCompaction is a no-op for compaction.
  renderTodoWidget();
  applyDeadSessionTodoCompaction();
}

export function handleTaskCreate(input) {
  if (!input) return;
  todoMeta = normalizeTodoMeta();
  var id = String(todoItems.length + 1);
  todoItems.push({
    id: id,
    content: input.subject || input.description || "",
    status: "pending",
    activeForm: input.activeForm || "",
  });
  renderTodoWidget();
}

export function handleTaskUpdate(input) {
  if (!input || !input.taskId) return;
  todoMeta = normalizeTodoMeta();
  for (var i = 0; i < todoItems.length; i++) {
    if (todoItems[i].id === input.taskId) {
      if (input.status === "deleted") {
        todoItems.splice(i, 1);
      } else {
        if (input.status) todoItems[i].status = input.status;
        if (input.subject) todoItems[i].content = input.subject;
        if (input.activeForm) todoItems[i].activeForm = input.activeForm;
      }
      break;
    }
  }
  renderTodoWidget();
}

function normalizeTodoMeta(meta) {
  if (meta && meta.variant === "plan") {
    return {
      variant: "plan",
      title: "Plan",
      icon: "map",
      showProgress: false,
      showCompletedCount: false,
      stickyEnabled: false,
    };
  }
  return {
    variant: "tasks",
    title: "Tasks",
    icon: "list-checks",
    showProgress: true,
    showCompletedCount: true,
    stickyEnabled: true,
  };
}

function renderTodoWidget() {
  if (todoItems.length === 0) {
    if (todoWidgetEl) { todoWidgetEl.remove(); todoWidgetEl = null; }
    if (todoObserver) { todoObserver.disconnect(); todoObserver = null; }
    todoWidgetVisible = true;
    todoMeta = normalizeTodoMeta();
    updateTodoSticky();
    return;
  }

  var isNew = !todoWidgetEl;
  if (isNew) {
    todoWidgetEl = document.createElement("div");
    todoWidgetEl.className = "todo-widget";
  }
  todoWidgetEl.className = "todo-widget"
    + (todoMeta.variant === "plan" ? " todo-widget-plan" : "")
    + (todoDeadCompact ? " todo-widget-dead-compact" : "");

  var completed = 0;
  for (var i = 0; i < todoItems.length; i++) {
    if (todoItems[i].status === "completed") completed++;
  }

  var countText = todoMeta.showCompletedCount
    ? (completed + "/" + todoItems.length)
    : (todoItems.length + " " + (todoItems.length === 1 ? "step" : "steps"));

  var html = '<div class="todo-header">' +
    '<span class="todo-header-icon">' + iconHtml(todoMeta.icon) + '</span>' +
    '<span class="todo-header-title">' + todoMeta.title + '</span>' +
    '<span class="todo-header-count">' + countText + '</span>' +
    '</div>';
  if (todoMeta.showProgress) {
    html += '<div class="todo-progress"><div class="todo-progress-bar" style="width:' +
      (todoItems.length > 0 ? Math.round(completed / todoItems.length * 100) : 0) + '%"></div></div>';
  }
  html += '<div class="todo-items">';
  for (var i = 0; i < todoItems.length; i++) {
    var t = todoItems[i];
    var statusClass = t.status === "completed" ? "completed" : t.status === "in_progress" ? "in-progress" : "pending";
    html += '<div class="todo-item ' + statusClass + '">' +
      '<span class="todo-item-icon">' + todoStatusIcon(t.status) + '</span>' +
      '<span class="todo-item-text">' + escapeHtml(t.status === "in_progress" && t.activeForm ? t.activeForm : t.content) + '</span>' +
      '</div>';
  }
  html += '</div>';

  todoWidgetEl.innerHTML = html;

  if (isNew) {
    ctx.addToMessages(todoWidgetEl);
    setupTodoObserver();
    // Click-to-expand for compact mode. Toggling the override class lets
    // the user inspect items without permanently un-compacting the widget.
    todoWidgetEl.addEventListener("click", function (e) {
      if (!todoWidgetEl.classList.contains("todo-widget-dead-compact")) return;
      // Only expand on header click, not on items inside an already-expanded view
      var header = e.target.closest(".todo-header");
      if (!header) return;
      todoWidgetEl.classList.toggle("todo-widget-dead-expanded");
    });
  }
  updateTodoSticky();
  refreshIcons();
  maybeScrollToBottom();
}

export function applyDeadSessionTodoCompaction() {
  // Called after history_done and on status changes. Decides whether the
  // current session is "dead" (resumed, no live SDK process) and whether
  // the todo widget has unfinished items that will never resolve.
  var isLive = !!store.get('sessionIsProcessing');
  var hasUnfinished = false;
  for (var i = 0; i < todoItems.length; i++) {
    var s = todoItems[i].status;
    if (s === "in_progress" || s === "pending") { hasUnfinished = true; break; }
  }
  todoDeadCompact = !isLive && hasUnfinished;
  if (todoWidgetEl) {
    todoWidgetEl.classList.toggle("todo-widget-dead-compact", todoDeadCompact);
    if (!todoDeadCompact) todoWidgetEl.classList.remove("todo-widget-dead-expanded");
  }
}

function setupTodoObserver() {
  if (todoObserver) { todoObserver.disconnect(); todoObserver = null; }
  if (!todoWidgetEl) return;

  var messagesEl = document.getElementById("messages");
  if (!messagesEl) return;

  todoObserver = new IntersectionObserver(function (entries) {
    todoWidgetVisible = entries[0].isIntersecting;
    updateTodoStickyVisibility();
  }, { root: messagesEl, threshold: 0 });

  todoObserver.observe(todoWidgetEl);
}

function updateTodoStickyVisibility() {
  var stickyEl = document.getElementById("todo-sticky");
  if (!stickyEl) return;
  if (!todoMeta.stickyEnabled) {
    stickyEl.classList.add("hidden");
    return;
  }

  if (todoWidgetVisible) {
    stickyEl.classList.add("hidden");
  } else {
    // Only show if there are active (non-completed) tasks
    var hasActive = false;
    for (var i = 0; i < todoItems.length; i++) {
      if (todoItems[i].status !== "completed") { hasActive = true; break; }
    }
    if (hasActive) {
      stickyEl.classList.remove("hidden");
    }
  }
}

function updateTodoSticky() {
  var stickyEl = document.getElementById("todo-sticky");
  if (!stickyEl) return;
  if (!todoMeta.stickyEnabled) {
    stickyEl.classList.add("hidden");
    stickyEl.innerHTML = "";
    return;
  }

  // Hide if no active tasks (all completed or empty)
  var hasActive = false;
  for (var i = 0; i < todoItems.length; i++) {
    if (todoItems[i].status !== "completed") { hasActive = true; break; }
  }
  if (!hasActive) {
    stickyEl.classList.add("hidden");
    return;
  }

  var completed = 0;
  for (var i = 0; i < todoItems.length; i++) {
    if (todoItems[i].status === "completed") completed++;
  }
  var pct = Math.round(completed / todoItems.length * 100);
  var wasCollapsed = stickyEl.innerHTML === "" ? true : stickyEl.classList.contains("collapsed");

  var inProgressItem = null;
  for (var j = 0; j < todoItems.length; j++) {
    if (todoItems[j].status === "in_progress") { inProgressItem = todoItems[j]; break; }
  }

  var html = '<div class="todo-sticky-inner">' +
    '<div class="todo-sticky-header">' +
    '<span class="todo-sticky-icon">' + iconHtml("list-checks") + '</span>' +
    '<span class="todo-sticky-title">Tasks</span>' +
    (inProgressItem ? '<span class="todo-sticky-active">' + iconHtml("loader", "icon-spin") + ' ' + escapeHtml(inProgressItem.activeForm || inProgressItem.content) + '</span>' : '') +
    '<span class="todo-sticky-count">' + completed + '/' + todoItems.length + '</span>' +
    '<span class="todo-sticky-chevron">' + iconHtml("chevron-down") + '</span>' +
    '</div>' +
    '<div class="todo-sticky-progress"><div class="todo-sticky-progress-bar" style="width:' + pct + '%"></div></div>' +
    '<div class="todo-sticky-items">';

  for (var i = 0; i < todoItems.length; i++) {
    var t = todoItems[i];
    var statusClass = t.status === "completed" ? "completed" : t.status === "in_progress" ? "in-progress" : "pending";
    html += '<div class="todo-sticky-item ' + statusClass + '">' +
      '<span class="todo-sticky-item-icon">' + todoStatusIcon(t.status) + '</span>' +
      '<span class="todo-sticky-item-text">' + escapeHtml(t.status === "in_progress" && t.activeForm ? t.activeForm : t.content) + '</span>' +
      '</div>';
  }

  html += '</div></div>';
  stickyEl.innerHTML = html;

  // Only show sticky when in-chat widget is not visible in viewport
  if (todoWidgetVisible) {
    stickyEl.classList.add("hidden");
  } else {
    stickyEl.classList.remove("hidden");
  }
  if (wasCollapsed) stickyEl.classList.add("collapsed");

  stickyEl.querySelector(".todo-sticky-header").addEventListener("click", function () {
    stickyEl.classList.toggle("collapsed");
  });

  refreshIcons();
}

// --- Thinking ---
export function startThinking() {
  ctx.finalizeAssistantBlock();
  var el = startThinkingSegment();
  if (resolveProjectAssistantIdentity().kind !== 'mate') {
    ctx.setActivity("thinking");
  }
  return el;
}

export function appendThinking(text) {
  appendThinkingText(text);
}

export function stopThinking(duration) {
  stopThinkingSegment(duration);
}

export function resetThinkingGroup() {
  resetThinkingTurn();
}

// --- Tool items ---
export function createToolItem(id, name) {
  ctx.finalizeAssistantBlock();
  stopThinking();

  // Group management: create new group or reuse existing open group
  if (!currentToolGroup || currentToolGroup.closed) {
    toolGroupCounter++;
    var identity = resolveProjectAssistantIdentity();
    var isMateToolGroup = identity.kind === 'mate';
    var groupEl = createSessionToolGroup(isMateToolGroup ? identity.avatarUrl : null);
    if (isMateToolGroup) groupEl.classList.add('mate-tool-group');
    groupEl.dataset.groupId = "g" + toolGroupCounter;

    applyProjectAssistantIdentity(groupEl, identity);
    bindToolGroupDisclosure(groupEl, function () {
      var group = mountedToolGroup(groupEl);
      if (group) { group.userToggled = true; syncPopupActivityGroup(group); }
    });

    ctx.addToMessages(groupEl);
    refreshIcons();

    currentToolGroup = {
      el: groupEl,
      id: "g" + toolGroupCounter,
      toolNames: [],
      toolIds: [],
      toolRecords: {},
      toolCount: 0,
      doneCount: 0,
      errorCount: 0,
      closed: false,
      popupChat: false,
    };
    toolGroups[currentToolGroup.id] = currentToolGroup;
    rememberMountedToolGroup(currentToolGroup);
  }

  var el = createSessionToolItem(id, name);

  tools[id] = { el: el, name: name, input: null, done: false, groupId: currentToolGroup.id };
  applyClayToolItem(tools[id]);
  // Append to group instead of messages directly
  currentToolGroup.el.querySelector(".tool-group-items").appendChild(el);
  currentToolGroup.toolNames.push(name);
  currentToolGroup.toolIds.push(id);
  currentToolGroup.toolRecords[id] = tools[id];
  currentToolGroup.toolCount++;
  updateToolGroupHeader(currentToolGroup);
  if (popupChatRenderingEnabled(resolveProjectAssistantIdentity())) syncPopupChatToolGroups(true);

  refreshIcons();
  maybeScrollToBottom();

  ctx.setActivity(tools[id].clayActivity ? tools[id].clayActivity.label : "Running " + name + "...");
}

export function updateToolExecuting(id, name, input) {
  var tool = tools[id];
  if (!tool) return;

  tool.input = input;
  if (applyClayToolItem(tool)) {
    ctx.setActivity(tool.clayActivity.label);
    updateToolGroupHeader(findToolGroup(tool.groupId));
    maybeScrollToBottom();
    return;
  }
  var descEl = tool.el.querySelector(".tool-desc");
  descEl.textContent = toolSummary(name, input);

  // Make file path clickable for Read/Edit/Write tools
  var filePath = input && input.file_path;
  if (filePath && (name === "Read" || name === "Edit" || name === "Write")) {
    descEl.classList.add("tool-desc-link");
    descEl.dataset.filePath = filePath;
    descEl.insertAdjacentHTML("beforeend", '<span class="tool-desc-link-icon">' + iconHtml("external-link") + '</span>');
    refreshIcons();
    (function (toolName, toolInput) {
      descEl.onclick = function (e) {
        e.stopPropagation();
        if (toolName === "Edit" && toolInput && (toolInput.old_string || toolInput.new_string)) {
          openFile(filePath, { diff: { oldStr: toolInput.old_string || "", newStr: toolInput.new_string || "" } });
        } else {
          openFile(filePath);
        }
      };
    })(name, input);
  }

  ctx.setActivity(toolActivityText(name, input));

  var subtitleText = tool.el.querySelector(".tool-subtitle-text");
  if (subtitleText) subtitleText.textContent = toolActivityText(name, input);
  syncPopupActivityGroup(findToolGroup(tool.groupId));

  maybeScrollToBottom();
}

// Shared chrome (filename header + unified/split toggle) for diff renderings.
// makeUnified and makeSplit are factories that return a fresh body element.
function buildDiffChrome(filePath, linkOldStr, linkNewStr, makeUnified, makeSplit) {
  var wrapper = document.createElement("div");
  wrapper.className = "edit-diff";

  var header = document.createElement("div");
  header.className = "edit-diff-header";

  var pathSpan = document.createElement("span");
  pathSpan.className = "edit-diff-path edit-diff-path-link";
  pathSpan.textContent = filePath || "";
  if (filePath) {
    (function (fp, os, ns) {
      pathSpan.addEventListener("click", function (e) {
        e.stopPropagation();
        openFile(fp, { diff: { oldStr: os || "", newStr: ns || "" } });
      });
    })(filePath, linkOldStr, linkNewStr);
  }
  header.appendChild(pathSpan);

  var isMobile = "ontouchstart" in window;
  var isSplit = false;

  var unifiedBtn = document.createElement("button");
  unifiedBtn.className = "edit-diff-toggle active";
  unifiedBtn.innerHTML = iconHtml("list");
  unifiedBtn.title = "Unified view";

  var splitBtn = document.createElement("button");
  splitBtn.className = "edit-diff-toggle";
  splitBtn.innerHTML = iconHtml("columns-2");
  splitBtn.title = "Split view";

  var toggleWrap = document.createElement("span");
  toggleWrap.className = "edit-diff-toggles";
  if (isMobile) toggleWrap.style.display = "none";
  toggleWrap.appendChild(unifiedBtn);
  toggleWrap.appendChild(splitBtn);
  header.appendChild(toggleWrap);

  wrapper.appendChild(header);

  var currentBody = makeUnified();
  wrapper.appendChild(currentBody);

  unifiedBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    if (!isSplit) return;
    isSplit = false;
    unifiedBtn.classList.add("active");
    splitBtn.classList.remove("active");
    wrapper.removeChild(currentBody);
    currentBody = makeUnified();
    wrapper.appendChild(currentBody);
    refreshIcons();
  });

  splitBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    if (isSplit) return;
    isSplit = true;
    splitBtn.classList.add("active");
    unifiedBtn.classList.remove("active");
    wrapper.removeChild(currentBody);
    currentBody = makeSplit();
    wrapper.appendChild(currentBody);
    refreshIcons();
  });

  return wrapper;
}

function renderEditDiff(oldStr, newStr, filePath) {
  var lang = getLanguageFromPath(filePath);
  return buildDiffChrome(
    filePath,
    oldStr,
    newStr,
    function () { return renderUnifiedDiff(oldStr, newStr, lang); },
    function () { return renderSplitDiff(oldStr, newStr, lang); }
  );
}

function renderPatchDiffBlock(patchText, filePath) {
  var lang = getLanguageFromPath(filePath);
  var sources = reconstructPatchSources(patchText, true);
  return buildDiffChrome(
    filePath,
    sources.oldStr,
    sources.newStr,
    function () { return renderPatchDiff(patchText, lang); },
    function () { return renderSplitDiff(sources.oldStr, sources.newStr, lang, sources.ops); }
  );
}

function isDiffContent(text) {
  var lines = text.split("\n");
  var hasHunkHeader = false;
  var hasPatchLine = false;
  for (var i = 0; i < Math.min(lines.length, 20); i++) {
    var l = lines[i];
    if (l.startsWith("@@")) hasHunkHeader = true;
    if (l.startsWith("---") || l.startsWith("+++")) hasPatchLine = true;
    if ((l.startsWith("+") && !l.startsWith("+++")) || (l.startsWith("-") && !l.startsWith("---"))) {
      hasPatchLine = true;
    }
  }
  return (hasHunkHeader && hasPatchLine) || hasPatchLine;
}

function getLanguageFromPath(filePath) {
  if (!filePath) return null;
  var parts = filePath.split("/");
  var filename = parts[parts.length - 1].toLowerCase();
  var dotIdx = filename.lastIndexOf(".");
  if (dotIdx === -1 || dotIdx === filename.length - 1) return null;
  var ext = filename.substring(dotIdx + 1);
  var map = {
    js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
    ts: "typescript", tsx: "typescript", mts: "typescript",
    py: "python", rb: "ruby", rs: "rust", go: "go",
    java: "java", kt: "kotlin", kts: "kotlin",
    cs: "csharp", cpp: "cpp", cc: "cpp", c: "c", h: "c", hpp: "cpp",
    css: "css", scss: "scss", less: "less",
    html: "xml", htm: "xml", xml: "xml", svg: "xml",
    json: "json", yaml: "yaml", yml: "yaml",
    md: "markdown", sh: "bash", bash: "bash", zsh: "bash",
    sql: "sql", swift: "swift", php: "php",
    toml: "ini", ini: "ini", conf: "ini",
    lua: "lua", r: "r", pl: "perl",
    ex: "elixir", exs: "elixir",
    erl: "erlang", hs: "haskell",
    graphql: "graphql", gql: "graphql",
  };
  return map[ext] || null;
}

function parseLineNumberedContent(text) {
  var lines = text.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  if (lines.length === 0) return null;

  var pattern = /^\s*(\d+)[→\t](.*)$/;
  var checkCount = Math.min(lines.length, 5);
  var matchCount = 0;
  for (var i = 0; i < checkCount; i++) {
    if (pattern.test(lines[i])) matchCount++;
  }
  if (matchCount < Math.ceil(checkCount * 0.6)) return null;

  var numbers = [];
  var code = [];
  for (var i = 0; i < lines.length; i++) {
    var m = lines[i].match(pattern);
    if (m) {
      numbers.push(m[1]);
      code.push(m[2]);
    } else {
      numbers.push("");
      code.push(lines[i]);
    }
  }
  return { numbers: numbers, code: code };
}

var IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".ico"]);

function isImagePath(filePath) {
  if (!filePath) return false;
  var dotIdx = filePath.lastIndexOf(".");
  if (dotIdx === -1) return false;
  return IMAGE_EXTS.has(filePath.substring(dotIdx).toLowerCase());
}

function renderCanonicalToolResult(tool, group, content, isError) {
  if (!applyClayToolResult(tool, content, isError)) return false;
  var hasError = tool.clayActivity.phase === "error" || tool.clayActivity.phase === "cancelled";
  finishToolResult(tool, group, hasError);
  return true;
}

function renderToolResultBody(tool, resultBlock, displayContent, isError, images) {
  var hasEditDiff = !isError && tool.name === "Edit" && tool.input && tool.input.old_string && tool.input.new_string;
  var hasPatch = !isError && !hasEditDiff && isDiffContent(displayContent);
  if (hasEditDiff) {
    resultBlock.appendChild(renderEditDiff(tool.input.old_string, tool.input.new_string, tool.input.file_path));
  } else if (hasPatch) {
    var patchFilePath = tool.input && tool.input.file_path ? tool.input.file_path : null;
    if (patchFilePath) {
      resultBlock.appendChild(renderPatchDiffBlock(displayContent, patchFilePath));
    } else {
      resultBlock.appendChild(renderPatchDiff(displayContent, null));
    }
  } else if (!isError && tool.name === "Read" && tool.input && tool.input.file_path && isImagePath(tool.input.file_path)) {
    // Image file: show inline preview
    var imgWrap = document.createElement("div");
    imgWrap.className = "tool-result-image";
    var img = document.createElement("img");
    if (images && images.length > 0) {
      img.src = "data:" + images[0].mediaType + ";base64," + images[0].data;
    } else {
      img.src = "api/file?path=" + encodeURIComponent(tool.input.file_path);
    }
    img.alt = tool.input.file_path.split("/").pop();
    img.draggable = false;
    img.addEventListener("click", function (e) {
      e.stopPropagation();
      e.preventDefault();
      if (ctx.showImageModal) ctx.showImageModal(this.src);
    });
    imgWrap.appendChild(img);
    resultBlock.appendChild(imgWrap);
    return { expand: true, inlineImage: true };
  } else if (displayContent && !isError && tool.name === "Read" && tool.input && tool.input.file_path) {
    var parsed = parseLineNumberedContent(displayContent);
    if (parsed) {
      var lang = getLanguageFromPath(tool.input.file_path);
      var viewer = document.createElement("div");
      viewer.className = "code-viewer";

      var gutter = document.createElement("pre");
      gutter.className = "code-gutter";
      gutter.textContent = parsed.numbers.join("\n");

      var codeBlock = document.createElement("pre");
      codeBlock.className = "code-content";
      var codeText = parsed.code.join("\n");

      if (lang) {
        try {
          var highlighted = hljs.highlight(codeText, { language: lang });
          var codeEl = document.createElement("code");
          codeEl.className = "hljs language-" + lang;
          codeEl.innerHTML = highlighted.value;
          codeBlock.appendChild(codeEl);
        } catch (e) {
          codeBlock.textContent = codeText;
        }
      } else {
        codeBlock.textContent = codeText;
      }

      viewer.appendChild(gutter);
      viewer.appendChild(codeBlock);

      // Sync vertical scroll between gutter and code
      viewer.addEventListener("scroll", function () {
        gutter.scrollTop = viewer.scrollTop;
        codeBlock.scrollTop = viewer.scrollTop;
      });

      resultBlock.appendChild(viewer);
    } else {
      var pre = document.createElement("pre");
      pre.textContent = displayContent;
      resultBlock.appendChild(pre);
    }
  } else if (displayContent) {
    var pre = document.createElement("pre");
    if (isError) pre.className = "is-error";
    pre.textContent = displayContent;
    resultBlock.appendChild(pre);
  }
  return { expand: !!hasEditDiff || (hasPatch && tool.name === "Edit"), inlineImage: false };
}

function updateToolResultSubtitle(tool, isError) {
  // Re-render the sublabel from the now-complete input (streaming can have
  // built it from a partial one), but in its terminal form: a result has
  // arrived, so this call is no longer running.
  var subtitleText = tool.el.querySelector(".tool-subtitle-text");
  if (subtitleText) {
    subtitleText.textContent = toolTerminalText(tool.name, tool.input, isError);
  }
}

export function updateToolResult(id, content, isError, images) {
  var tool = tools[id] || findEndedClayTool(ctx.messagesEl, id);
  if (!tool || !tool.el) return;

  var group = clayToolResultGroup(tool, findToolGroup(tool.groupId));
  if (renderCanonicalToolResult(tool, group, content, isError)) {
    maybeScrollToBottom();
    return;
  }

  updateToolResultSubtitle(tool, isError);
  var resultBlock = document.createElement("div");
  var displayContent = visibleToolResultText(content || "(no output)");
  if (displayContent.length > 10000) displayContent = displayContent.substring(0, 10000) + "\n... (truncated)";

  var rendered = renderToolResultBody(tool, resultBlock, displayContent, isError, images);
  resultBlock.className = rendered.expand ? "tool-result-block" : "tool-result-block collapsed";
  if (rendered.expand) tool.el.classList.add("expanded");
  tool.el.appendChild(resultBlock);

  tool.el.querySelector(".tool-header").addEventListener("click", function () {
    resultBlock.classList.toggle("collapsed");
    tool.el.classList.toggle("expanded");
  });

  finishToolResult(tool, group, !!isError);
  syncPopupActivityGroup(group);
  maybeScrollToBottom();
}

export function showDeferredHistoryToolResult(message) {
  var tool = tools[message.id] || findEndedClayTool(ctx.messagesEl, message.id);
  var sessionId = store.get("activeSessionId");
  var origin = store.get("sessionOriginId");
  if (!tool || !tool.el || !origin || !Number.isSafeInteger(message._historyIndex)) return;
  var block = document.createElement("div");
  block.dataset.historyToolResult = String(message._historyIndex);
  block.dataset.historyToolId = message.id;
  var group = clayToolResultGroup(tool, findToolGroup(tool.groupId));
  deferredHistoryResults.set(block, { tool: tool, group: group, isError: !!message.is_error });
  var button = document.createElement("button");
  button.type = "button";
  button.textContent = "Load full result";
  block.appendChild(button);
  if (message.content) {
    var preview = document.createElement("pre");
    preview.textContent = visibleToolResultText(message.content);
    block.prepend(preview);
  }
  function load() {
    if (button.disabled || store.get("activeSessionId") !== sessionId || store.get("sessionOriginId") !== origin) return;
    var ws = getWs();
    if (!ws || ws.readyState !== 1) { button.textContent = "Reconnect to load result"; return; }
    ws.send(JSON.stringify({ type: "get_history_tool_result", sessionId: sessionId,
      sessionOriginId: origin, index: message._historyIndex, toolId: message.id }));
    button.disabled = true;
    button.textContent = "Loading result…";
    button.resultTimeout = setTimeout(function () { retryHistoryToolResult(button); }, 90000);
  }
  button.addEventListener("click", load);
  if (tool.clayActivity) {
    tool.clayOutcome = { phase: message.is_error ? "error" : "returned" };
    tool.appendDeferredEvidence = function (evidence) {
      evidence.appendChild(block);
      if (button.isConnected) load();
    };
  } else {
    updateToolResultSubtitle(tool, !!message.is_error);
    block.className = "tool-result-block collapsed";
    tool.el.appendChild(block);
    var header = tool.el.querySelector(".tool-header");
    if (header) {
      header.setAttribute("aria-expanded", "false");
      bindDisclosure(header, function () {
        var collapsed = block.classList.toggle("collapsed");
        tool.el.classList.toggle("expanded", !collapsed);
        header.setAttribute("aria-expanded", String(!collapsed));
        if (!collapsed && button.isConnected) load();
      });
    } else block.classList.remove("collapsed");
  }
  finishToolResult(tool, group, !!message.is_error);
  syncPopupActivityGroup(group);
}

function visibleToolResultText(text) {
  return (text || "").replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
}

function retryHistoryToolResult(button) {
  clearTimeout(button.resultTimeout);
  button.disabled = false;
  button.textContent = "Retry loading result";
}

export function deliverDeferredHistoryToolResult(message) {
  if (message.sessionId !== store.get("activeSessionId") || message.sessionOriginId !== store.get("sessionOriginId") ||
    !Number.isSafeInteger(message.index)) return;
  var block = ctx.messagesEl.querySelector('[data-history-tool-result="' + message.index + '"]');
  if (!block || block.dataset.historyToolId !== message.toolId) return;
  var record = deferredHistoryResults.get(block);
  if (!record) return;
  var button = block.querySelector("button");
  if (!button) return;
  if (!message.detail) return retryHistoryToolResult(button);
  clearTimeout(button.resultTimeout);
  var detail = message.detail;
  block.replaceChildren();
  var canonical = renderCanonicalToolResult(record.tool, record.group, detail.content, record.isError);
  var images = (detail.images || []).filter(function (image) {
    return image && /^image\/(png|jpeg|gif|webp|avif|bmp|x-icon|svg\+xml)$/.test(image.mediaType) &&
      typeof image.data === "string";
  });
  var inlineImage = !canonical && renderToolResultBody(record.tool, block, visibleToolResultText(detail.content), record.isError, images).inlineImage;
  (inlineImage ? images.slice(1) : images).forEach(function (image) {
    var wrap = document.createElement("div");
    wrap.className = "tool-result-image";
    var img = document.createElement("img");
    img.src = "data:" + image.mediaType + ";base64," + image.data;
    img.alt = "Tool result";
    img.addEventListener("click", function (event) {
      event.stopPropagation();
      if (ctx.showImageModal) ctx.showImageModal(img.src);
    });
    wrap.appendChild(img);
    block.appendChild(wrap);
  });
  if (!block.firstChild) {
    if (canonical) {
      delete record.tool.appendDeferredEvidence;
      block.remove();
    } else block.textContent = "(no output)";
  }
  deferredHistoryResults.delete(block);
}

function finishToolResult(tool, group, isError) {
  if (group && tool.el) {
    if (!tool.done) group.doneCount++;
    if (!!tool.errorCounted !== isError) group.errorCount += isError ? 1 : -1;
    tool.errorCounted = isError;
  }
  tool.done = true;
  if (!tool.el) return;
  tool.el.classList.add("done");
  tool.el.classList.toggle("error", isError);

  var icon = tool.el.querySelector(".tool-status-icon");
  if (isError) {
    icon.innerHTML = '<span class="err-icon">' + iconHtml("alert-triangle") + '</span>';
  } else {
    icon.innerHTML = '<span class="check">' + iconHtml("check") + '</span>';
  }
  refreshIcons();
  finishClayToolItem(tool, group);
  updateToolGroupHeader(group);
}

export function markToolDone(id, isError) {
  var tool = tools[id];
  if (!tool || tool.done) return;
  finishToolResult(tool, findToolGroup(tool.groupId), !!isError);
}

export function markAllToolsDone() {
  for (var id in tools) {
    if (tools.hasOwnProperty(id) && !tools[id].done) {
      markToolDone(id, false);
    }
  }
}

// --- Sub-agent (Task tool) log ---
export function updateSubagentActivity(parentToolId, text) {
  var tool = tools[parentToolId];
  if (!tool || !tool.el) return;

  // Update subtitle text with current activity
  var subtitleText = tool.el.querySelector(".tool-subtitle-text");
  if (subtitleText) subtitleText.textContent = text;

  // Update or create the subagent log
  var log = tool.el.querySelector(".subagent-log");
  if (!log) {
    log = document.createElement("div");
    log.className = "subagent-log";
    tool.el.appendChild(log);
  }

  ctx.setActivity(text);
  maybeScrollToBottom();
}

export function addSubagentToolEntry(parentToolId, toolName, toolId, text) {
  var tool = tools[parentToolId];
  if (!tool || !tool.el) return;

  // Update subtitle
  var subtitleText = tool.el.querySelector(".tool-subtitle-text");
  if (subtitleText) subtitleText.textContent = text;

  // Create log if needed
  var log = tool.el.querySelector(".subagent-log");
  if (!log) {
    log = document.createElement("div");
    log.className = "subagent-log";
    tool.el.appendChild(log);
  }

  // Add entry
  var entry = document.createElement("div");
  entry.className = "subagent-log-entry";
  entry.innerHTML =
    '<span class="subagent-log-bullet"></span>' +
    '<span class="subagent-log-tool"></span>' +
    '<span class="subagent-log-text"></span>';
  entry.querySelector(".subagent-log-tool").textContent = toolName;
  entry.querySelector(".subagent-log-text").textContent = text;
  log.appendChild(entry);

  // Auto-scroll to latest entry
  log.scrollTop = log.scrollHeight;

  ctx.setActivity(text);
  maybeScrollToBottom();
}

function fmtTokens(n) {
  if (n >= 1000000) return (n / 1000000).toFixed(1) + "M";
  if (n >= 1000) return (n / 1000).toFixed(1) + "K";
  return String(n);
}

function fmtDuration(ms) {
  var secs = Math.floor(ms / 1000);
  if (secs >= 60) return Math.floor(secs / 60) + "m " + (secs % 60) + "s";
  return secs + "s";
}

export function updateSubagentProgress(parentToolId, usage, lastToolName, summary) {
  var tool = tools[parentToolId];
  if (!tool || !tool.el) return;
  var progressEl = tool.el.querySelector(".subagent-progress");
  if (!progressEl) {
    progressEl = document.createElement("div");
    progressEl.className = "subagent-progress";
    var log = tool.el.querySelector(".subagent-log");
    if (log) tool.el.insertBefore(progressEl, log);
    else tool.el.appendChild(progressEl);
  }
  var parts = [];
  if (usage) {
    if (usage.total_tokens) parts.push(fmtTokens(usage.total_tokens) + " tokens");
    if (usage.tool_uses) parts.push(usage.tool_uses + " tools");
    if (usage.duration_ms) parts.push(fmtDuration(usage.duration_ms));
  }
  if (lastToolName) parts.push(lastToolName);
  progressEl.textContent = parts.join(" · ");

  // AI-generated progress summary (agentProgressSummaries)
  if (summary) {
    var summaryEl = tool.el.querySelector(".subagent-summary");
    if (!summaryEl) {
      summaryEl = document.createElement("div");
      summaryEl.className = "subagent-summary";
      progressEl.parentNode.insertBefore(summaryEl, progressEl.nextSibling);
    }
    summaryEl.textContent = summary;
  }
}

export function initSubagentStop(parentToolId, taskId) {
  var tool = tools[parentToolId];
  if (!tool || !tool.el) return;
  var header = tool.el.querySelector(".tool-header");
  if (!header || header.querySelector(".subagent-stop-btn")) return;
  var btn = document.createElement("button");
  btn.className = "subagent-stop-btn";
  btn.textContent = "Stop";
  btn.addEventListener("click", function(e) {
    e.stopPropagation();
    if (ctx.ws) ctx.ws.send(JSON.stringify({ type: "stop_task", taskId: taskId, parentToolId: parentToolId }));
    btn.disabled = true;
    btn.textContent = "Stopping...";
  });
  header.appendChild(btn);
}

export function updateSubagentTaskStatus(parentToolId, patch) {
  var tool = tools[parentToolId];
  if (!tool || !tool.el) return;
  if (patch.description) {
    var summaryEl = tool.el.querySelector(".subagent-summary");
    if (!summaryEl) {
      var progressEl = tool.el.querySelector(".subagent-progress");
      if (progressEl) {
        summaryEl = document.createElement("div");
        summaryEl.className = "subagent-summary";
        progressEl.parentNode.insertBefore(summaryEl, progressEl.nextSibling);
      }
    }
    if (summaryEl) summaryEl.textContent = patch.description;
  }
  if (patch.status === "failed" || patch.status === "killed") {
    var subtitleText = tool.el.querySelector(".tool-subtitle-text");
    if (subtitleText) subtitleText.textContent = patch.status === "failed" ? "Agent failed" : "Agent killed";
    var stopBtn = tool.el.querySelector(".subagent-stop-btn");
    if (stopBtn) stopBtn.remove();
  }
}

export function markSubagentDone(parentToolId, status, summary, usage) {
  var tool = tools[parentToolId];
  if (!tool || !tool.el) return;

  var label = "Agent finished";
  if (status === "failed") label = "Agent failed";
  else if (status === "stopped") label = "Agent stopped";

  var subtitleText = tool.el.querySelector(".tool-subtitle-text");
  if (subtitleText) subtitleText.textContent = label;

  // Remove stop button
  var stopBtn = tool.el.querySelector(".subagent-stop-btn");
  if (stopBtn) stopBtn.remove();

  // Final usage update
  if (usage) updateSubagentProgress(parentToolId, usage, null);
}

var _lastCumulativeCost = 0;

export function resetTurnMetaCost() {
  _lastCumulativeCost = 0;
}

export function addTurnMeta(cost, duration) {
  closeToolGroup();
  var div = document.createElement("div");
  div.className = "turn-meta";
  div.dataset.turn = ctx.turnCounter;
  var parts = [];
  if (cost != null) {
    // cost is cumulative total_cost_usd from the SDK.
    // When the SDK session restarts, total_cost_usd resets to 0 so cost
    // can drop below _lastCumulativeCost.  In that case the entire cost
    // value IS the delta for this turn (fresh SDK session).
    var delta = cost - _lastCumulativeCost;
    if (delta < 0) delta = cost;
    _lastCumulativeCost = cost;
    var deltaStr = delta > 0 ? "+$" + delta.toFixed(4) : "$0.0000";
    parts.push(deltaStr + " \u2192 $" + cost.toFixed(4));
  }
  if (duration != null) parts.push((duration / 1000).toFixed(1) + "s");
  if (parts.length) {
    div.textContent = parts.join(" \u00b7 ");
    ctx.addToMessages(div);
    maybeScrollToBottom();
  }
}

// --- Tool group exports ---
export { closeToolGroup };

export function removeToolFromGroup(toolId) {
  var tool = tools[toolId];
  if (!tool || !tool.groupId) return;
  var group = findToolGroup(tool.groupId);
  if (!group) return;
  group.toolCount--;
  if (group.toolIds) group.toolIds = group.toolIds.filter(function (id) { return id !== toolId; });
  // Remove tool name from the names array (remove first occurrence)
  var idx = group.toolNames.indexOf(tool.name);
  if (idx !== -1) group.toolNames.splice(idx, 1);
  if (tool.done) group.doneCount--;
  updateToolGroupHeader(group);
}

// Expose state getters and reset
export function getTools() { return tools; }
export function isInPlanMode() { return inPlanMode; }
export function getPlanContent() { return planContent; }
export function setPlanContent(c) { planContent = c; }
export function isPlanFilePath(fp) { return isPlanFile(fp); }
export function getPlanModeTools() { return PLAN_MODE_TOOLS; }
export function getTodoTools() { return TODO_TOOLS; }
export function getHiddenResultTools() { return HIDDEN_RESULT_TOOLS; }

export function saveToolState() {
  return {
    tools: tools,
    thinkingState: saveThinkingState(),
    todoWidgetEl: todoWidgetEl,
    todoMeta: todoMeta,
    inPlanMode: inPlanMode,
    planContent: planContent,
    currentPlanCardEl: currentPlanCardEl,
    currentToolGroup: currentToolGroup,
    toolGroupCounter: toolGroupCounter,
    toolGroups: toolGroups,
    lastCumulativeCost: _lastCumulativeCost,
    askUserState: saveAskUserState(),
  };
}

export function restoreToolState(saved) {
  tools = saved.tools;
  restoreThinkingState(saved.thinkingState);
  todoWidgetEl = saved.todoWidgetEl;
  todoMeta = saved.todoMeta || normalizeTodoMeta();
  inPlanMode = saved.inPlanMode;
  planContent = saved.planContent;
  currentPlanCardEl = saved.currentPlanCardEl || null;
  currentToolGroup = saved.currentToolGroup;
  toolGroupCounter = saved.toolGroupCounter;
  toolGroups = saved.toolGroups;
  _lastCumulativeCost = saved.lastCumulativeCost || 0;
  restoreAskUserState(saved.askUserState);
  if (todoWidgetEl) {
    setupTodoObserver();
  }
}

export function resetToolState() {
  tools = {};
  resetAskUserState();
  clearThinkingState();
  inPlanMode = false;
  planContent = null;
  currentPlanCardEl = null;
  todoItems = [];
  todoMeta = normalizeTodoMeta();
  todoWidgetEl = null;
  todoWidgetVisible = true;
  if (todoObserver) { todoObserver.disconnect(); todoObserver = null; }
  pendingPermissions = {};
  pendingElicitations = {};
  pendingUserDialogs = {};
  currentToolGroup = null;
  toolGroupCounter = 0;
  toolGroups = {};
  // NOTE: do NOT reset _lastCumulativeCost here — it must persist across
  // turns so addTurnMeta can compute per-turn deltas.  It is only cleared
  // on new conversation via resetTurnMetaCost().
  var stickyEl = document.getElementById("todo-sticky");
  if (stickyEl) { stickyEl.classList.add("hidden"); stickyEl.innerHTML = ""; }
}

export function initTools(_ctx) {
  ctx = _ctx;
}
