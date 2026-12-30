import { store } from './store.js';
import { getWs } from './ws-ref.js';
import { refreshIcons } from './icons.js';
import { showToast } from './utils.js';
import { isDriverOperatedView } from './worker-pane-lock.js';

function requestId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") return "loop-interview-" + globalThis.crypto.randomUUID();
  return "loop-interview-" + Date.now() + "-" + Math.random().toString(36).slice(2);
}

function eligible() {
  var state = store.snap();
  var home = document.getElementById("home-hub");
  var onHome = home && !home.classList.contains("hidden");
  return !state.dmMode && !onHome && state.activeSessionMode === "gui" && !isDriverOperatedView(state);
}

function action(name, label, primary) {
  return '<button type="button" data-loop-action="' + name + '"' + (primary ? ' class="goal-primary"' : '') + '>' + label + '</button>';
}

function editor(card, proposal) {
  card.innerHTML = '<form><div class="goal-body"><strong>' + (proposal ? 'Edit goal' : 'Set a goal') + '</strong>' +
    '<label>Objective<textarea name="objective" required maxlength="20000" rows="2" placeholder="What should change, and what should stay untouched?"></textarea></label>' +
    '<label>Completion checks <small>One per line</small><textarea name="checks" required rows="2" placeholder="For example, the export test passes with an empty file"></textarea></label>' +
    '<div class="goal-limits"><label>Continuations <input name="turns" type="number" min="1" max="100" required></label>' +
    '<label>Minutes <input name="minutes" type="number" min="1" max="1440" required></label></div></div>' +
    '<div class="goal-actions">' + action("back", proposal ? "Back" : "Cancel") +
    (!proposal && !store.get("goalInterviewId") ? action("assist", "Draft with Driver") : "") + '<button class="goal-primary" type="submit">Review goal</button></div></form>';
  var fields = card.querySelector("form").elements;
  var input = document.getElementById("input");
  var saved = store.get("goalAssistInput");
  if (!proposal && saved && store.get("goalInterviewId")) proposal = saved;
  fields.objective.value = proposal ? proposal.objective : input && input.value || "";
  fields.checks.value = proposal ? proposal.successCriteria.join("\n") : "";
  fields.turns.value = proposal ? proposal.maxContinuations : 10;
  fields.minutes.value = proposal ? proposal.maxMinutes : 60;
}

function review(card, proposal) {
  card.innerHTML = '<div class="goal-body"><strong>Review goal</strong><div class="goal-objective"></div><ol></ol><div class="goal-budget"></div>' +
    '<small>' + (proposal.goal ? 'Uses the current permissions of this chat. Only the reviewed brief is sent.' : 'Legacy Loop enables Skip Permissions. Edit to convert this brief to a Goal.') +
    '</small></div><div class="goal-actions">' + action("cancel", "Discard") + action("edit", "Edit") + action("start", proposal.goal ? "Start goal" : "Start Loop", true) + '</div>';
  card.querySelector(".goal-objective").textContent = proposal.objective;
  proposal.successCriteria.forEach(function (check) {
    var item = document.createElement("li");
    item.textContent = check;
    card.querySelector("ol").appendChild(item);
  });
  card.querySelector(".goal-budget").textContent = "Up to " + proposal.maxContinuations + " automatic continuations · " + proposal.maxMinutes + " min";
}

function render() {
  var button = document.getElementById("loop-interview-btn");
  var card = document.getElementById("loop-interview-card");
  if (!button || !card) return;
  var state = store.snap();
  var proposal = state.loopInterviewBrief;
  var active = state.autonomousRun && ["armed", "running", "reviewing", "waiting-worker", "waiting-user", "paused"].includes(state.autonomousRun.state);
  var open = eligible() && state.goalOpen && !active;
  button.classList.toggle("hidden", !eligible() || !!active);
  button.setAttribute("aria-expanded", String(!!open));
  button.title = proposal ? "Review goal" : "Goal";
  card.classList.toggle("hidden", !open);
  if (!open) return;
  var drafting = !!state.goalInterviewId && !proposal && !state.loopInterviewEditing;
  card.classList.toggle("goal-drafting", drafting);
  var key = [state.activeSessionId, state.goalInterviewId, proposal && proposal.id, proposal && proposal.version, state.loopInterviewEditing].join(":");
  if (card.dataset.key !== key) {
    card.dataset.key = key;
    if (state.loopInterviewEditing || (!proposal && !state.goalInterviewId)) editor(card, proposal);
    else if (proposal) review(card, proposal);
    else {
      card.innerHTML = '<div class="goal-draft-line"><i data-lucide="target"></i><span></span>' +
        action("edit", "Write goal") + action("cancel", "Discard") + '</div>';
      refreshIcons();
    }
    card.scrollTop = 0;
  }
  if (drafting) {
    var status = card.querySelector(".goal-draft-line span");
    var label = state.processing ? "Drafting goal" : "Goal draft incomplete";
    if (status.textContent !== label) status.textContent = label;
    card.querySelectorAll("button").forEach(function (el) { el.hidden = !!state.processing; });
  }
  if (proposal && proposal.goal && !state.loopInterviewEditing) {
    var mode = state.effectivePermissionMode || state.currentMode;
    var permissions = state.skipPermsEnabled || mode === "bypassPermissions" ? "Skip Permissions is on." :
      mode === "default" ? "Ask mode stays on." : "Uses the current permissions of this chat.";
    card.querySelector("small").textContent = permissions + " Composer attachments stay in the chat.";
  }
  card.querySelectorAll("button").forEach(function (el) {
    var busy = state.processing && ["assist", "start"].includes(el.dataset.loopAction);
    el.disabled = !!(state.loopInterviewStarting || busy);
    el.title = busy ? "Wait for the current task to finish" : "";
  });
}

function sendAction(type, payload) {
  var ws = getWs();
  if (!ws || ws.readyState !== 1) return showToast("Reconnect to continue with this goal.", "error");
  var id = requestId();
  store.set({ loopInterviewStarting: true, loopInterviewRequestId: id });
  ws.send(JSON.stringify(Object.assign({ type: type, sessionId: store.get("activeSessionId"), sessionOriginId: store.get("sessionOriginId"), requestId: id }, payload)));
  render();
}

export function handleLoopInterviewMessage(msg) {
  if (!/^(loop_interview_(brief|(start|start_run|cancel|edit)_result)|goal_draft_result)$/.test(msg.type)) return false;
  var state = store.snap();
  if (Number(msg.sessionId) !== Number(state.activeSessionId) ||
      (msg.sessionOriginId && msg.sessionOriginId !== state.sessionOriginId)) return true;
  if (msg.type === "loop_interview_brief") {
    var prior = state.loopInterviewBrief;
    var next = msg.brief || null;
    if ((msg.interviewId || null) === state.goalInterviewId && (prior && prior.id) === (next && next.id) && (prior && prior.version) === (next && next.version)) return true;
    store.set({ goalAssistInput: !next && msg.interviewId ? msg.goalInput || state.goalAssistInput : null, loopInterviewBrief: next, goalInterviewId: msg.interviewId || null, goalOpen: !!(next || msg.interviewId),
      loopInterviewEditing: false, loopInterviewStarting: false });
  } else {
    if (msg.requestId !== state.loopInterviewRequestId) return true;
    store.set({ loopInterviewStarting: false });
    if (!msg.ok) {
      showToast(msg.error || "The goal could not be updated.", "error");
      requestLoopInterviewState();
    }
  }
  render();
  return true;
}

export function syncLoopInterviewForSession() {
  var card = document.getElementById("loop-interview-card");
  if (card) { card.textContent = ""; delete card.dataset.key; }
  store.set({ loopInterviewStarting: false, loopInterviewRequestId: null, goalAssistInput: null, loopInterviewBrief: null, goalInterviewId: null, goalOpen: false, loopInterviewEditing: false });
  requestLoopInterviewState();
  render();
}

export function requestLoopInterviewState() {
  var ws = getWs();
  if (ws && ws.readyState === 1 && store.get("activeSessionId")) ws.send(JSON.stringify({ type: "loop_interview_state", sessionId: store.get("activeSessionId"), sessionOriginId: store.get("sessionOriginId") }));
}

export function initLoopInterview() {
  var button = document.getElementById("loop-interview-btn");
  var card = document.getElementById("loop-interview-card");
  if (!button || !card) return;
  function toggle() {
    store.set({ goalOpen: !store.get("goalOpen") });
    render();
    var field = card.querySelector("textarea");
    if (store.get("goalOpen") && field) field.focus();
    else button.focus();
  }
  button.addEventListener("click", toggle);
  card.addEventListener("keydown", function (event) {
    if (event.key === "Escape") { event.stopPropagation(); toggle(); }
  });
  function submit(event) {
    event.preventDefault();
    var state = store.snap();
    if (state.loopInterviewStarting || !eligible()) return;
    var proposal = state.loopInterviewBrief;
    var payload = proposal ? { proposalId: proposal.id, version: proposal.version } : { interviewId: state.goalInterviewId };
    var name = event.type === "submit" ? "save" : event.target.dataset.loopAction;
    if (name === "start") sendAction("loop_interview_start_run", payload);
    if (name === "cancel") sendAction("loop_interview_cancel", payload);
    if (name === "edit") { store.set({ loopInterviewEditing: true }); render(); card.querySelector("textarea").focus(); }
    if (name === "back") {
      delete card.dataset.key;
      store.set({ loopInterviewEditing: false, goalOpen: !!(proposal || state.goalInterviewId) });
      render();
      button.focus();
    }
    if (name !== "assist" && name !== "save") return;
    var fields = card.querySelector("form").elements;
    var checks = fields.checks.value.split("\n").map(function (line) { return line.trim(); }).filter(Boolean);
    var brief = { objective: fields.objective.value.trim(), successCriteria: checks,
      maxContinuations: fields.turns.valueAsNumber, maxMinutes: fields.minutes.valueAsNumber };
    if (name === "assist") {
      if (state.goalInterviewId || state.processing) return;
      if (!fields.turns.reportValidity() || !fields.minutes.reportValidity()) return;
      store.set({ goalAssistInput: brief });
      sendAction("loop_interview_start", brief);
    } else sendAction(proposal ? "loop_interview_edit" : "goal_draft", Object.assign(payload, { brief: brief }));
  }
  card.addEventListener("click", function (event) { if (event.target.dataset.loopAction) submit(event); });
  card.addEventListener("submit", submit);
  store.subscribe(function (state, prev) {
    if (state.activeSessionId !== prev.activeSessionId || state.sessionOriginId !== prev.sessionOriginId) syncLoopInterviewForSession();
    else if (state.connected !== prev.connected) { store.set({ loopInterviewStarting: false }); requestLoopInterviewState(); }
    if (state.currentMode !== prev.currentMode || state.effectivePermissionMode !== prev.effectivePermissionMode || state.skipPermsEnabled !== prev.skipPermsEnabled || state.processing !== prev.processing || state.connected !== prev.connected || state.autonomousRun !== prev.autonomousRun || state.dmMode !== prev.dmMode || state.activeSessionMode !== prev.activeSessionMode || state.splitGroups !== prev.splitGroups || state.paneSessionId !== prev.paneSessionId) render();
  });
  var home = document.getElementById("home-hub");
  if (home) new MutationObserver(render).observe(home, { attributes: true, attributeFilter: ["class"] });
  render();
  refreshIcons();
}
