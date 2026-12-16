// Provider goals are observations. They never mutate Clay's Goal or wake a turn.
function event(vendor, id, goal) {
  if (typeof id !== "string" || !id.trim()) return null;
  var change = { yokeType: "native_goal", vendor: vendor, sourceSessionId: id, goal: null };
  if (goal === null) return change;
  if (!goal || typeof goal !== "object") return null;
  var objective = vendor === "claude" ? goal.condition : goal.objective;
  var status = vendor === "claude" ? "active" : goal.status;
  if (typeof objective !== "string" || !objective.trim() || typeof status !== "string" || !status.trim()) return null;
  change.goal = { objective: objective.trim(), status: status.trim() };
  return change;
}

function codex(params, id, clear) {
  if (!id || params.threadId !== id) return null;
  if (!clear && (!params.goal || params.goal.threadId !== id)) return null;
  return event("codex", id, clear ? null : params.goal);
}

var labels = new Map([
  ["active", "active"], ["paused", "paused"], ["blocked", "blocked"],
  ["usageLimited", "usage limit reached"], ["budgetLimited", "budget limit reached"],
  ["complete", "complete"], ["completed", "complete"]
]);
var previous = new WeakMap();

function observe(session, change, sendAndRecord) {
  if (!session.cliSessionId || session.cliSessionId !== change.sourceSessionId ||
      (session.vendor || "claude") !== change.vendor || session.destroying) return;
  var last = previous.get(session);
  var goal = change.goal;
  if (last && last.id === change.sourceSessionId && last.vendor === change.vendor &&
      (goal === last.goal || (goal && last.goal && goal.status === last.goal.status &&
        goal.objective === last.goal.objective))) return;
  previous.set(session, { id: change.sourceSessionId, vendor: change.vendor, goal: goal });
  var text = "Provider goal cleared.";
  if (goal) {
    var title = goal.objective.replace(/\s+/g, " ");
    text = "Provider goal " + (labels.get(goal.status) || "updated") + " · " +
      (title.length > 180 ? title.slice(0, 179) + "…" : title);
  }
  sendAndRecord(session, { type: "informational", level: "info", content: text });
}

module.exports = { event: event, codex: codex, observe: observe };
