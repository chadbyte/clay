// Passive discovery of xAI Grok Build CLI sessions. Verified against the
// documentation embedded in the official binary (npm @xai-official/grok
// 1.0.112, darwin-arm64 build), "Session Management" and "Session Storage
// Details":
// - <GROK_HOME or ~/.grok>/sessions/<encoded-cwd>/<session-id>/
//   The group name is the URL-encoded working directory; names longer than
//   255 bytes use a slug plus hash with the original path in <group>/.cwd.
// - summary.json: info (the session ID and working directory),
//   generated_title, title_is_manual, created_at, updated_at,
//   parent_session_id (fork or restore source), agent_name, session_kind,
//   hidden and last_active_at (serde field names in the binary).
// - updates.jsonl: {timestamp, timestamp_us, method, params} lines where
//   session/update params carry ACP user_message_chunk and
//   agent_message_chunk updates.
// Gaps kept conservative: the names inside info and the timestamp encoding
// are undocumented, so a session must list both its id and cwd as info values
// and use ISO or epoch times. Subagent children share the tree; sessions with
// a parent, a subagent session_kind, hidden set, or a childSessionId named in
// a sibling's subagents/<id>/meta.json are skipped, which also skips forks.
var path = require("path");
var util = require("./discover-local-util");

var ID = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,159}$/;
var GROUPS = 2000;
var SUBAGENTS = 50;

function grokHome(home, env) {
  if (env.GROK_HOME) return path.isAbsolute(env.GROK_HOME) ? path.normalize(env.GROK_HOME) : null;
  return path.join(home, ".grok");
}

function decodeName(name) {
  try { return decodeURIComponent(name); } catch (error) { return null; }
}

function readSmallText(file) {
  if (!util.regularFile(file, 8 * 1024)) return null;
  try { return require("fs").readFileSync(file, "utf8").trim(); } catch (error) { return null; }
}

// Group directories whose encoded name or .cwd file is exactly cwd.
function groupsFor(sessions, cwd) {
  var result = [];
  var entries = util.listDir(sessions, GROUPS);
  for (var i = 0; i < entries.length; i++) {
    if (!entries[i].isDirectory()) continue;
    var dir = util.safeDir(sessions, [entries[i].name]);
    if (!dir) continue;
    var named = decodeName(entries[i].name);
    if (named === cwd || named === cwd + "/") { result.push(dir); continue; }
    var recorded = readSmallText(path.join(dir, ".cwd"));
    if (recorded && util.sameCwd(recorded, cwd)) result.push(dir);
  }
  return result;
}

function infoMatches(info, id, cwd) {
  if (!info || typeof info !== "object" || Array.isArray(info)) return false;
  var values = Object.keys(info).map(function (key) { return info[key]; });
  var hasId = values.indexOf(id) !== -1;
  var hasCwd = values.some(function (value) { return typeof value === "string" && util.sameCwd(value, cwd); });
  return hasId && hasCwd;
}

function childIds(sessionDir) {
  var ids = [];
  var dir = util.safeDir(sessionDir, ["subagents"]);
  if (!dir) return ids;
  var entries = util.listDir(dir, SUBAGENTS);
  for (var i = 0; i < entries.length; i++) {
    if (!entries[i].isDirectory()) continue;
    var meta = util.readJson(path.join(dir, entries[i].name, "meta.json"), 64 * 1024);
    if (meta && typeof meta.childSessionId === "string") ids.push(meta.childSessionId);
  }
  return ids;
}

function chunkText(update) {
  var content = update && update.content;
  return content && content.type === "text" && typeof content.text === "string" ? content.text : "";
}

function preview(file, id) {
  var parsed = util.readJsonLines(file);
  var builder = util.previewBuilder();
  if (!parsed) return builder;
  var role = null;
  var text = "";
  function flush() {
    if (role === "user") builder.user(text); else if (role === "agent") builder.assistant(text);
    role = null;
    text = "";
  }
  for (var i = 0; i < parsed.records.length && !builder.full(); i++) {
    var line = parsed.records[i];
    if (line.method !== "session/update" || !line.params || !line.params.update) continue;
    if (line.params.sessionId !== undefined && line.params.sessionId !== id) continue;
    var kind = line.params.update.sessionUpdate;
    var next = kind === "user_message_chunk" ? "user" : kind === "agent_message_chunk" ? "agent" : null;
    if (!next) { if (kind !== "agent_thought_chunk") flush(); continue; }
    if (next !== role) flush();
    role = next;
    text += chunkText(line.params.update);
  }
  flush();
  return builder;
}

function readSession(sessionDir, id, cwd) {
  var summary = util.readJson(path.join(sessionDir, "summary.json"));
  if (!summary || !infoMatches(summary.info, id, cwd)) return null;
  if (summary.parent_session_id || summary.hidden === true) return null;
  if (typeof summary.session_kind === "string" && /subagent/i.test(summary.session_kind)) return null;
  var createdAt = util.epochMs(summary.created_at);
  var updatedAt = util.epochMs(summary.updated_at);
  if (!createdAt || !updatedAt) return null;
  var active = util.epochMs(summary.last_active_at);
  var builder = preview(path.join(sessionDir, "updates.jsonl"), id);
  var title = typeof summary.generated_title === "string" && summary.generated_title.trim() ? summary.generated_title : builder.firstUser();
  title = util.cleanTitle(title);
  if (!title) return null;
  return {
    id: id,
    title: title,
    createdAt: createdAt,
    lastActivity: Math.max(createdAt, updatedAt, active || 0),
    history: builder.history,
  };
}

function listSessions(options) {
  options = options || {};
  return new Promise(function (resolve, reject) {
    try {
      util.checkAbort(options.signal);
      var home = util.homeOf(options);
      var cwd = util.normalCwd(options.cwd);
      if (!home || !cwd) return resolve([]);
      var base = grokHome(home, util.envOf(options));
      var sessionsDir = base && util.safeDir(base, ["sessions"]);
      if (!sessionsDir) return resolve([]);
      var found = [];
      var children = {};
      groupsFor(sessionsDir, cwd).forEach(function (group) {
        util.listDir(group).forEach(function (entry) {
          util.checkAbort(options.signal);
          var id = entry.name;
          if (!entry.isDirectory() || !ID.test(id) || util.excluded(options, id)) return;
          var dir = util.safeDir(group, [id]);
          if (!dir) return;
          childIds(dir).forEach(function (child) { children[child] = true; });
          var session = readSession(dir, id, cwd);
          if (session) found.push(session);
        });
      });
      resolve(util.finish(found.filter(function (session) { return !children[session.id]; })));
    } catch (error) {
      reject(error);
    }
  });
}

module.exports = { listSessions: listSessions };
