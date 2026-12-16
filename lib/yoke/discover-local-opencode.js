// Passive discovery of OpenCode sessions, verified against anomalyco/opencode:
//   <XDG_DATA_HOME or ~/.local/share>/opencode/opencode.db (OPENCODE_DB overrides)
// 2.x stores sessions in session_v2 / session_message / session_part.
// 1.2 to 1.19 store them in session / message / part, which an upgraded 2.x
// database still keeps beside the V2 copies. 1.1 and earlier wrote JSON under
// storage/session/<projectID>/<sessionID>.json. Every generation records an
// absolute session directory, a parent id for child sessions and epoch-ms
// times. Non-stable release channels (opencode-<channel>.db) are not read.
var fs = require("fs");
var path = require("path");
var util = require("./discover-local-util");

var FALLBACK_TITLE = /^(New session|Child session) - \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
var ID = /^ses_[0-9A-Za-z]{10,40}$/;
var TEXT = "substr(json_extract(data, '$.text'), 1, " + util.LIMITS.previewChars + ")";

// OpenCode stores integer epoch milliseconds in every generation.
function millis(value) {
  return typeof value === "number" && isFinite(value) && value > 0 ? Math.round(value) : null;
}

function dataDir(home, env) {
  var base = env.XDG_DATA_HOME ? env.XDG_DATA_HOME : path.join(home, ".local", "share");
  return path.isAbsolute(base) ? path.join(base, "opencode") : null;
}

function dbFile(dir, env) {
  var name = env.OPENCODE_DB;
  if (name === ":memory:") return null;
  return name ? path.resolve(dir, name) : path.join(dir, "opencode.db");
}

function columns(db, table) {
  try {
    var rows = db.prepare("PRAGMA table_info(" + table + ")").all();
    var result = {};
    rows.forEach(function (row) { result[row.name] = true; });
    return rows.length ? result : null;
  } catch (error) { return null; }
}

function titleOf(value, builder) {
  var title = typeof value === "string" && !FALLBACK_TITLE.test(value) ? value : "";
  return util.cleanTitle(title || builder.firstUser());
}

function sessionRows(db, table, cols, cwd) {
  if (!cols || !cols.id || !cols.directory || !cols.time_created || !cols.time_updated) return [];
  var where = ["directory IN (?, ?)"];
  if (cols.parent_id) where.push("parent_id IS NULL");
  if (cols.time_archived) where.push("time_archived IS NULL");
  var sql = "SELECT id, title, time_created, time_updated FROM " + table + " WHERE " + where.join(" AND ") +
    " ORDER BY time_updated DESC LIMIT " + util.LIMITS.sessions * 2;
  return db.prepare(sql).all(cwd, cwd + "/");
}

function previewV2(db, id, hasParts) {
  var builder = util.previewBuilder();
  var messages = db.prepare("SELECT id, type, " + TEXT + " AS text, json_extract(data, '$.time.completed') AS done, " +
    "CASE WHEN length(data) <= 262144 THEN data END AS data FROM session_message WHERE session_id = ? " +
    "AND type IN ('user', 'assistant') ORDER BY seq LIMIT 40").all(id);
  var parts = hasParts ? db.prepare("SELECT " + TEXT + " AS text FROM session_part WHERE message_id = ? AND type = 'text' " +
    "ORDER BY ordinal LIMIT 8") : null;
  for (var i = 0; i < messages.length && !builder.full(); i++) {
    var m = messages[i];
    if (m.type === "user") { builder.user(m.text); continue; }
    if (m.done == null) continue;
    var text = parts ? parts.all(m.id).map(function (p) { return p.text || ""; }).join("") : "";
    if (!text && m.data) {
      try {
        var content = JSON.parse(m.data).content;
        if (Array.isArray(content)) text = content.filter(function (c) { return c && c.type === "text" && typeof c.text === "string"; })
          .map(function (c) { return c.text; }).join("");
      } catch (error) {}
    }
    builder.assistant(text);
  }
  return builder;
}

function previewV1(db, id) {
  var builder = util.previewBuilder();
  var messages = db.prepare("SELECT id, json_extract(data, '$.role') AS role FROM message WHERE session_id = ? " +
    "ORDER BY time_created, id LIMIT 40").all(id);
  var parts = db.prepare("SELECT " + TEXT + " AS text FROM part WHERE message_id = ? AND json_extract(data, '$.type') = 'text' " +
    "AND coalesce(json_extract(data, '$.synthetic'), 0) = 0 AND coalesce(json_extract(data, '$.ignored'), 0) = 0 ORDER BY id LIMIT 8");
  for (var i = 0; i < messages.length && !builder.full(); i++) {
    var text = parts.all(messages[i].id).map(function (p) { return p.text || ""; }).join("");
    if (messages[i].role === "user") builder.user(text);
    else if (messages[i].role === "assistant") builder.assistant(text);
  }
  return builder;
}

function fromDatabase(file, cwd, options) {
  var db = util.openSqlite(file);
  if (!db) return null;
  try {
    var sessions = [];
    var seen = {};
    var v2 = columns(db, "session_v2");
    var hasMessages = !!columns(db, "session_message");
    var hasParts = !!columns(db, "session_part");
    function add(row, builder) {
      seen[row.id] = true;
      if (!builder.firstUser()) return;
      var createdAt = millis(row.time_created);
      var updatedAt = millis(row.time_updated);
      if (!createdAt || !updatedAt) return;
      sessions.push({ id: row.id, title: titleOf(row.title, builder), createdAt: createdAt,
        lastActivity: Math.max(createdAt, updatedAt), history: builder.history });
    }
    if (v2 && hasMessages) {
      sessionRows(db, "session_v2", v2, cwd).forEach(function (row) {
        util.checkAbort(options.signal);
        if (!ID.test(row.id) || util.excluded(options, row.id)) return;
        add(row, previewV2(db, row.id, hasParts));
      });
    }
    var v1 = columns(db, "session");
    if (v1 && columns(db, "message") && columns(db, "part")) {
      sessionRows(db, "session", v1, cwd).forEach(function (row) {
        util.checkAbort(options.signal);
        // Migrated rows keep the same id in both generations; V2 is authoritative.
        if (seen[row.id] || (v2 && db.prepare("SELECT 1 FROM session_v2 WHERE id = ?").get(row.id))) return;
        if (!ID.test(row.id) || util.excluded(options, row.id)) return;
        add(row, previewV1(db, row.id));
      });
    }
    return sessions;
  } finally {
    try { db.close(); } catch (error) {}
  }
}

function jsonPreview(storage, id) {
  var builder = util.previewBuilder();
  var messageDir = util.safeDir(storage, ["message", id]);
  if (!messageDir) return builder;
  var messages = util.listDir(messageDir).filter(function (e) { return e.isFile() && /^msg_[0-9A-Za-z]+\.json$/.test(e.name); })
    .map(function (e) { return e.name; }).sort().slice(0, 40);
  for (var i = 0; i < messages.length && !builder.full(); i++) {
    var info = util.readJson(path.join(messageDir, messages[i]));
    if (!info || (info.role !== "user" && info.role !== "assistant")) continue;
    var partDir = util.safeDir(storage, ["part", messages[i].slice(0, -5)]);
    var text = "";
    if (partDir) {
      util.listDir(partDir).filter(function (e) { return e.isFile() && /^prt_[0-9A-Za-z]+\.json$/.test(e.name); })
        .map(function (e) { return e.name; }).sort().slice(0, 8).forEach(function (name) {
          var part = util.readJson(path.join(partDir, name));
          if (part && part.type === "text" && typeof part.text === "string" && !part.synthetic && !part.ignored) text += part.text;
        });
    }
    if (info.role === "user") builder.user(text); else builder.assistant(text);
  }
  return builder;
}

function fromJson(dir, cwd, options) {
  var storage = util.safeDir(dir, ["storage"]);
  var root = storage && util.safeDir(storage, ["session"]);
  if (!root) return [];
  var sessions = [];
  var projects = util.listDir(root, 200);
  for (var i = 0; i < projects.length; i++) {
    if (!projects[i].isDirectory()) continue;
    var projectDir = util.safeDir(root, [projects[i].name]);
    if (!projectDir) continue;
    var files = util.listDir(projectDir);
    for (var j = 0; j < files.length; j++) {
      util.checkAbort(options.signal);
      var match = /^(ses_[0-9A-Za-z]+)\.json$/.exec(files[j].name);
      if (!match || !files[j].isFile() || !ID.test(match[1]) || util.excluded(options, match[1])) continue;
      var info = util.readJson(path.join(projectDir, files[j].name));
      if (!info || info.id !== match[1] || info.parentID || !util.sameCwd(info.directory, cwd)) continue;
      if (!info.time || info.time.archived) continue;
      var createdAt = millis(info.time.created);
      var updatedAt = millis(info.time.updated);
      if (!createdAt || !updatedAt) continue;
      var builder = jsonPreview(storage, info.id);
      if (!builder.firstUser()) continue;
      sessions.push({ id: info.id, title: titleOf(info.title, builder), createdAt: createdAt,
        lastActivity: Math.max(createdAt, updatedAt), history: builder.history });
    }
  }
  return sessions;
}

function listSessions(options) {
  options = options || {};
  return new Promise(function (resolve, reject) {
    try {
      util.checkAbort(options.signal);
      var home = util.homeOf(options);
      var cwd = util.normalCwd(options.cwd);
      var env = util.envOf(options);
      if (!home || !cwd) return resolve([]);
      var dir = dataDir(home, env);
      if (!dir || !util.isDir(dir)) return resolve([]);
      var file = dbFile(dir, env);
      // 1.2+ migrated the JSON tree into the database, so JSON is read only
      // when no database exists at all.
      if (file && fs.existsSync(file)) {
        var rows = fromDatabase(file, cwd, options);
        return resolve(util.finish(rows || []));
      }
      resolve(util.finish(fromJson(dir, cwd, options)));
    } catch (error) {
      reject(error);
    }
  });
}

module.exports = { listSessions: listSessions };
