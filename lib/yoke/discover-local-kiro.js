// Passive discovery of Kiro CLI sessions saved by the Kiro agent server
// (kiro-cli 2.29+). Layout, verified against the shipped agent server:
//   ~/.kiro/sessions/<sha256(cwd) first 16 hex>/sess_<uuid>/session.json
//   ~/.kiro/sessions/<bucket>/sess_<uuid>/messages.jsonl
// session.json holds id, title ("New Session" until named), workspacePaths,
// createdAt and lastModifiedAt (ISO strings), parentSessionId and
// createdReason (human | rewind | subagent | tangent). messages.jsonl holds
// {id, timestamp, payload} records whose payload.type is user or assistant
// (plus tool and system records that are not previewed).
// The legacy SQLite conversations_v2 table and sessions/cli/*.json files from
// older engines are not read.
var crypto = require("crypto");
var path = require("path");
var util = require("./discover-local-util");

var DEFAULT_TITLE = "New Session";
var ID = /^sess_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function bucketFor(cwd) {
  return crypto.createHash("sha256").update(cwd).digest("hex").substring(0, 16);
}

function preview(file) {
  var parsed = util.readJsonLines(file);
  if (!parsed) return null;
  var builder = util.previewBuilder();
  for (var i = 0; i < parsed.records.length && !builder.full(); i++) {
    var payload = parsed.records[i].payload;
    if (!payload || typeof payload.content !== "string") continue;
    if (payload.subExecutionId) continue;
    if (payload.type === "user" && (payload.source === undefined || payload.source === "chat") && !payload.kind) {
      builder.user(payload.content);
    } else if (payload.type === "assistant" && (payload.operationType === undefined || payload.operationType === "Say")) {
      builder.assistant(payload.content);
    }
  }
  return { builder: builder, mtimeMs: parsed.mtimeMs };
}

function readSession(dir, id, cwd) {
  var meta = util.readJson(path.join(dir, "session.json"));
  if (!meta || meta.id !== id || typeof meta.title !== "string") return null;
  if (!Array.isArray(meta.workspacePaths) || meta.workspacePaths.length !== 1) return null;
  if (!util.sameCwd(meta.workspacePaths[0], cwd)) return null;
  if (meta.parentSessionId || meta.parentExecutionId || meta.forkedAtMessageId) return null;
  if (meta.createdReason !== undefined && meta.createdReason !== "human") return null;
  if (meta.executionTarget && meta.executionTarget.kind !== "local") return null;
  if (meta.workflowLaunch) return null;
  var createdAt = util.epochMs(meta.createdAt);
  var updatedAt = util.epochMs(meta.lastModifiedAt);
  if (!createdAt || !updatedAt) return null;
  var shown = preview(path.join(dir, "messages.jsonl"));
  if (!shown || !shown.builder.firstUser()) return null;
  var title = meta.title === DEFAULT_TITLE ? "" : util.cleanTitle(meta.title);
  return {
    id: id,
    title: title || util.cleanTitle(shown.builder.firstUser()),
    createdAt: createdAt,
    lastActivity: Math.max(updatedAt, createdAt),
    history: shown.builder.history,
  };
}

function listSessions(options) {
  options = options || {};
  return new Promise(function (resolve, reject) {
    try {
      util.checkAbort(options.signal);
      var env = util.envOf(options);
      var home = util.homeOf(options);
      var cwd = util.normalCwd(options.cwd);
      // KIRO_HOME relocation has validation rules this reader cannot confirm.
      if (!home || !cwd || env.KIRO_HOME) return resolve([]);
      var bucket = util.safeDir(home, [".kiro", "sessions", bucketFor(cwd)]);
      if (!bucket) return resolve([]);
      var entries = util.listDir(bucket);
      var sessions = [];
      for (var i = 0; i < entries.length; i++) {
        util.checkAbort(options.signal);
        var id = entries[i].name;
        if (!entries[i].isDirectory() || !ID.test(id) || util.excluded(options, id)) continue;
        var dir = util.safeDir(bucket, [id]);
        if (!dir) continue;
        var session = readSession(dir, id, cwd);
        if (session) sessions.push(session);
      }
      resolve(util.finish(sessions));
    } catch (error) {
      reject(error);
    }
  });
}

module.exports = { listSessions: listSessions, bucketFor: bucketFor };
