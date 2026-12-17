// Passive discovery of Qwen Code sessions (qwen-code 0.4.0+), verified against
// QwenLM/qwen-code packages/core (chatRecordingService, sessionService):
//   <base>/projects/<sanitizeCwd(cwd)>/chats/<uuid>.jsonl
// base is QWEN_RUNTIME_DIR, else QWEN_HOME, else ~/.qwen. Each line is a
// ChatRecord {uuid, sessionId, timestamp (ISO), type, subtype?, cwd,
// message: {role, parts[]}, isSidechain?, provenance?}. Titles come from
// system/custom_title records (last wins) or the <uuid>.title.json sidecar.
// The settings.advanced.runtimeOutputDir relocation and the pre-0.4.0
// tmp/<hash>/chats/*.json layout are not read.
var path = require("path");
var util = require("./discover-local-util");

var FILE = /^([0-9a-fA-F-]{32,36})\.jsonl$/;
// Daemon, scheduled and sub-session records mark sessions Qwen started itself.
var SYSTEM_SKIP = { parent_session: true, session_source: true };

function sanitizeCwd(cwd) {
  return (process.platform === "win32" ? cwd.toLowerCase() : cwd).replace(/[^a-zA-Z0-9]/g, "-");
}

function expandHome(value, home) {
  if (typeof value !== "string" || !value) return null;
  var expanded = value === "~" ? home : value.indexOf("~/") === 0 ? path.join(home, value.slice(2)) : value;
  return path.isAbsolute(expanded) ? expanded : null;
}

function baseDir(home, env) {
  if (env.QWEN_RUNTIME_DIR) return expandHome(env.QWEN_RUNTIME_DIR, home);
  if (env.QWEN_HOME) return expandHome(env.QWEN_HOME, home);
  return path.join(home, ".qwen");
}

function partsText(message, skipThoughts) {
  if (!message || !Array.isArray(message.parts)) return "";
  var text = [];
  for (var i = 0; i < message.parts.length; i++) {
    var part = message.parts[i];
    if (!part || typeof part.text !== "string") continue;
    if (skipThoughts && part.thought) continue;
    text.push(part.text);
  }
  return text.join("");
}

function titleFrom(records) {
  var title = "";
  for (var i = 0; i < records.length; i++) {
    var r = records[i];
    if (r.type === "system" && r.subtype === "custom_title" && r.systemPayload &&
        typeof r.systemPayload.customTitle === "string" && r.systemPayload.customTitle.trim()) {
      title = r.systemPayload.customTitle;
    }
  }
  return title;
}

function sidecarTitle(dir, id) {
  var value = util.readJson(path.join(dir, id + ".title.json"), 16 * 1024);
  return value && typeof value.displayName === "string" ? value.displayName : "";
}

function readSession(dir, name, id, cwd) {
  var file = path.join(dir, name);
  var head = util.readJsonLines(file);
  if (!head || !head.records.length) return null;
  var first = head.records[0];
  if (first.subtype === "managed_session_header_v1") return null;
  if (!util.sameCwd(first.cwd, cwd)) return null;
  var builder = util.previewBuilder();
  for (var i = 0; i < head.records.length; i++) {
    var r = head.records[i];
    if (r.sessionId !== undefined && r.sessionId !== id) return null;
    if (r.isSidechain === true || r.agentId) return null;
    if (r.type === "system" && SYSTEM_SKIP[r.subtype]) return null;
    if (builder.full()) continue;
    if (r.provenance !== undefined && r.provenance !== "real_user") continue;
    if (r.type === "user" && !r.subtype) {
      var display = r.systemPayload && typeof r.systemPayload.displayText === "string" ? r.systemPayload.displayText : "";
      builder.user(display || partsText(r.message, false));
    } else if (r.type === "assistant" && !r.subtype) {
      builder.assistant(partsText(r.message, true));
    }
  }
  if (!builder.firstUser()) return null;
  var createdAt = util.epochMs(first.timestamp);
  if (!createdAt) return null;
  var tail = util.readJsonTail(file) || { records: [] };
  var lastActivity = createdAt;
  var stamps = head.records.concat(tail.records);
  for (var j = 0; j < stamps.length; j++) {
    var at = util.epochMs(stamps[j].timestamp);
    if (at && at > lastActivity) lastActivity = at;
  }
  var title = titleFrom(tail.records) || titleFrom(head.records) || sidecarTitle(dir, id) || builder.firstUser();
  return { id: id, title: util.cleanTitle(title), createdAt: createdAt, lastActivity: lastActivity, history: builder.history };
}

function listSessions(options) {
  options = options || {};
  return new Promise(function (resolve, reject) {
    try {
      util.checkAbort(options.signal);
      var home = util.homeOf(options);
      var cwd = util.normalCwd(options.cwd);
      if (!home || !cwd) return resolve([]);
      var base = baseDir(home, util.envOf(options));
      if (!base) return resolve([]);
      var dir = util.safeDir(base, ["projects", sanitizeCwd(cwd), "chats"]);
      if (!dir) return resolve([]);
      var entries = util.listDir(dir);
      var sessions = [];
      for (var i = 0; i < entries.length; i++) {
        util.checkAbort(options.signal);
        var match = FILE.exec(entries[i].name);
        if (!match || !entries[i].isFile() || util.excluded(options, match[1])) continue;
        var session = readSession(dir, entries[i].name, match[1], cwd);
        if (session) sessions.push(session);
      }
      resolve(util.finish(sessions));
    } catch (error) {
      reject(error);
    }
  });
}

module.exports = { listSessions: listSessions, sanitizeCwd: sanitizeCwd };
