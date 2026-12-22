// Only the query bridge can attach this policy. It is never read from tool arguments.
var policy = Symbol("YOLO question");
var delay = 15000;
var guidance = "In YOLO mode, use your best judgement on routine questions. When using ask_user_questions, include recommendedAnswers on each question as an array of exact option labels or one proposed free-text answer. For native questions mark each recommended option with (Recommended) at the end of its label. Clay shows your recommendation for 15 seconds for an override. If asked for a missing recommendation, supply it yourself. Never treat an agent choice as human approval, invent private information or bypass a required interview or review.";

function recommendation(question) {
  var labels = question.options.map(function (option) { return option.label; });
  var values = question.recommendedAnswers || labels.filter(function (label) { return /\(recommended\)$/i.test(label); });
  if (!values.length || (!question.multiSelect && values.length !== 1) || new Set(values).size !== values.length) return null;
  if (!labels.length && values.length !== 1) return null;
  if (values.some(function (value) {
    return typeof value !== "string" || !value.trim() || value.length > 2000 ||
      (labels.length && labels.indexOf(value) === -1);
  })) return null;
  return values;
}

function prepare(request, respond, eligible) {
  if (request.presentation !== "questions" ||
      ["mcp_fallback", "claude_ask_user_question", "codex_request_user_input", "muse"].indexOf(request.source) < 0 ||
      request.questions.some(function (q) { return q.secret || q.review; }) || !eligible()) return false;
  var choices = request.questions.map(recommendation);
  if (choices.indexOf(null) >= 0) {
    respond.cancel("YOLO needs your recommendation. Decide using your best judgement and retry with recommendedAnswers for every question, or mark native choices (Recommended). Do not ask the user in prose or claim approval.");
    return true;
  }
  request[policy] = { choices: choices, eligible: eligible };
  return false;
}

function arm(session, request, pending, record) {
  var decision = request[policy];
  if (!decision) return;
  var respond = pending.respond;
  var answers = {};
  var display = {};
  request.questions.forEach(function (question, i) {
    answers[question.id] = decision.choices[i];
    display[i] = question.multiSelect ? decision.choices[i] : decision.choices[i][0];
  });
  var deadline = Date.now() + delay;

  var timer = setTimeout(function () {
    if (!session.pendingAskUser || session.pendingAskUser[request.id] !== pending || !respond.isPending()) return;
    if (!decision.eligible()) {
      respond.cancel("YOLO question expired because the session changed. No answer was submitted.");
      return;
    }
    respond.fromAgent(answers);
  }, delay);
  respond.onSettle(function (result) {
    clearTimeout(timer);
    if (result.answeredByAgent) record(session, { type: "ask_user_answered", toolId: request.id, answers: display, answeredByAgent: true });
    else if (result.status !== "submitted") record(session, { type: "ask_user_answered", toolId: request.id, answers: {} });
  });
  return { choices: decision.choices, deadline: deadline };
}

module.exports = { prepare: prepare, arm: arm, guidance: guidance };
