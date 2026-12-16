// Passive discovery of JetBrains Junie CLI sessions. Verified against the
// official release (npm @jetbrains/junie 3110.7.0, which installs
// github.com/JetBrains/junie release 3110.7) with javap:
// - Home: JUNIE_HOME, else <user.home>/.junie (JuniePathsKt).
// - <home>/sessions/index.jsonl holds one SessionSummary per line with
//   kotlinx serial names sessionId, createdAt, updatedAt (long epoch ms),
//   projectDir (Path.toString of the session's working directory), taskName
//   and status (SessionIndexKt, SessionSummary$$serializer).
// - <home>/sessions/<sessionId>/events.jsonl holds SessionEvent objects with
//   class discriminator "kind" (@JsonClassDiscriminator) plus a top-level
//   timestampMs. UserPromptEvent carries prompt, presentablePrompt and channel
//   (Cli, Slack, Voice or MeetChat); SessionTitleSetEvent carries name.
// - Generated ids are "<prefix>-<yyMMdd-HHmmss>-<4 base-36 chars>".
// Subagents are not indexed. Junie records no origin for ACP sessions, so
// Clay's own sessions are excluded only through options.known. No event
// carrying assistant text was verified, so previews hold user prompts only.
var path = require("path");
var util = require("./discover-local-util");

var ID = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,159}$/;
var INDEX_BYTES = 4 * 1024 * 1024;
var INDEX_LINES = 20000;

function junieHome(home, env) {
  if (env.JUNIE_HOME) return path.isAbsolute(env.JUNIE_HOME) ? path.normalize(env.JUNIE_HOME) : null;
  return path.join(home, ".junie");
}

function millis(value) {
  return typeof value === "number" && isFinite(value) && value > 0 ? Math.round(value) : null;
}

function readIndex(sessions, cwd) {
  var parsed = util.readJsonLines(path.join(sessions, "index.jsonl"), INDEX_LINES, INDEX_BYTES);
  if (!parsed) return [];
  var byId = {};
  var order = [];
  for (var i = 0; i < parsed.records.length; i++) {
    var row = parsed.records[i];
    if (typeof row.sessionId !== "string" || !ID.test(row.sessionId)) continue;
    if (!util.sameCwd(row.projectDir, cwd)) continue;
    if (!byId[row.sessionId]) order.push(row.sessionId);
    byId[row.sessionId] = row; // the latest entry wins
  }
  return order.map(function (id) { return byId[id]; });
}

function promptText(event) {
  if (typeof event.presentablePrompt === "string" && event.presentablePrompt.trim()) return event.presentablePrompt;
  return typeof event.prompt === "string" ? event.prompt : "";
}

function fromEvents(file) {
  var head = util.readJsonLines(file);
  if (!head) return null;
  var builder = util.previewBuilder();
  var title = "";
  var external = true;
  function scanTitle(records) {
    for (var i = 0; i < records.length; i++) {
      if (records[i].kind === "SessionTitleSetEvent" && typeof records[i].name === "string" && records[i].name.trim()) title = records[i].name;
    }
  }
  for (var i = 0; i < head.records.length; i++) {
    var event = head.records[i];
    if (event.kind !== "UserPromptEvent") continue;
    if (event.channel !== undefined && event.channel !== "Cli") {
      if (!builder.firstUser()) external = false; // started from Slack, voice or meetings
      continue;
    }
    builder.user(promptText(event));
  }
  scanTitle(head.records);
  var tail = util.readJsonTail(file);
  if (tail) scanTitle(tail.records);
  return { builder: builder, title: title, external: external };
}

function listSessions(options) {
  options = options || {};
  return new Promise(function (resolve, reject) {
    try {
      util.checkAbort(options.signal);
      var home = util.homeOf(options);
      var cwd = util.normalCwd(options.cwd);
      if (!home || !cwd) return resolve([]);
      var base = junieHome(home, util.envOf(options));
      var sessionsDir = base && util.safeDir(base, ["sessions"]);
      if (!sessionsDir) return resolve([]);
      var rows = readIndex(sessionsDir, cwd);
      var sessions = [];
      for (var i = 0; i < rows.length; i++) {
        util.checkAbort(options.signal);
        var row = rows[i];
        if (util.excluded(options, row.sessionId)) continue;
        var createdAt = millis(row.createdAt);
        var updatedAt = millis(row.updatedAt);
        if (!createdAt || !updatedAt) continue;
        var dir = util.safeDir(sessionsDir, [row.sessionId]);
        if (!dir) continue;
        var events = fromEvents(path.join(dir, "events.jsonl"));
        if (!events || !events.external || !events.builder.firstUser()) continue;
        var title = (typeof row.taskName === "string" && row.taskName.trim() ? row.taskName : "") || events.title || events.builder.firstUser();
        sessions.push({
          id: row.sessionId,
          title: util.cleanTitle(title),
          createdAt: createdAt,
          lastActivity: Math.max(createdAt, updatedAt),
          history: events.builder.history,
        });
      }
      resolve(util.finish(sessions));
    } catch (error) {
      reject(error);
    }
  });
}

module.exports = { listSessions: listSessions };
