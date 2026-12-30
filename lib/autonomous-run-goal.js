var crypto = require("crypto");

// These are Driver assessments, not independently verified tool results.
function assess(run, outcome) {
  var expected = run.successCriteria || [];
  if (!expected.length || outcome.criteria.length !== expected.length || !expected.every(function (criterion) {
    return outcome.criteria.filter(function (item) { return item.criterion === criterion && item.evidence; }).length === 1;
  })) return false;
  var fingerprint = crypto.createHash("sha256").update(JSON.stringify(outcome.criteria.slice().sort(function (a, b) {
    return a.criterion.localeCompare(b.criterion);
  }))).digest("hex");
  run.noProgressCount = fingerprint === run.progressFingerprint ? (run.noProgressCount || 0) + 1 : 0;
  run.progressFingerprint = fingerprint;
  return true;
}
function missingReport(run) { run.missingReports = (run.missingReports || 0) + 1; return run.missingReports >= 2; }
function prompt(run) {
  return run.goal ? "For this Goal, report exactly one assessment for every approved criterion using its exact approved wording, without paraphrasing or duplicates. Supply real observed evidence for each check: the action or test, actual result, and supporting output reference. Do not invent evidence or treat plans or unsupported Worker claims as verification. Mark untested or failed checks unmet and explain the evidence gap. Approved criteria: " + JSON.stringify(run.successCriteria) + "\n" : "";
}
function validAssessment(run, args) {
  var expected = run.successCriteria || [];
  if (!Array.isArray(args.evidence) || args.evidence.length > 20 || !args.evidence.every(function (item) { return typeof item === "string" && item.trim().length > 0 && item.length <= 2000; })) return false;
  if (!Array.isArray(args.criteria) || args.criteria.length !== expected.length || !expected.length) return false;
  if (!args.criteria.every(function (item) {
    return item && !Array.isArray(item) && typeof item === "object" &&
      Object.keys(item).every(function (key) { return ["criterion", "met", "evidence"].indexOf(key) !== -1; }) &&
      typeof item.met === "boolean" && typeof item.criterion === "string" &&
      typeof item.evidence === "string" && item.evidence.trim().length > 0 && item.evidence.length <= 2000 &&
      expected.indexOf(item.criterion) !== -1;
  })) return false;
  return expected.every(function (criterion) { return args.criteria.filter(function (item) { return item.criterion === criterion; }).length === 1; });
}
function claimQuery(session, run) {
  if (run.goal && Number.isInteger(session._queryGeneration)) session._goalQueryOwner = { run: run, generation: session._queryGeneration };
}
function ownsQuery(session, run) {
  var owner = session._goalQueryOwner;
  return !!owner && owner.run === run && owner.generation === session._queryGeneration;
}
function resetAssessment(run) {
  if (run.goal) { run.completionRequested = false; run.outcome = null; run.goalReported = false; }
}
function observeDelivery(started, failed) {
  Promise.resolve(started).then(function (accepted) {
    if (accepted === false) return failed(new Error("The agent did not accept delivery."));
  }, failed).catch(function () {});
}
module.exports = { observeDelivery: observeDelivery, validAssessment: validAssessment, claimQuery: claimQuery, ownsQuery: ownsQuery, resetAssessment: resetAssessment, assess: assess, missingReport: missingReport, prompt: prompt };
