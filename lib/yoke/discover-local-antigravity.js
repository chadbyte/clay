// Passive discovery of Antigravity CLI (agy) conversations from its local
// summary index ~/.gemini/antigravity-cli/conversation_summaries.db, table
// conversation_summaries. Column names are taken from that table's schema:
// conversation_id, title, preview, last_modified_time, workspace_uris,
// parent_conversation_id, nesting_depth, battle_id, app_data_dir,
// last_user_input_time. Conversation content is protobuf and is not read.
// Limits, stated plainly:
// - The table has no creation time. createdAt is the earlier of the last user
//   input and last modification times, so it can be later than the true start.
// - The serialisation of workspace_uris and the datetime columns was not
//   observed in a populated database. Only unambiguous forms are accepted:
//   a JSON array or a single value of absolute paths or file:// URIs, and
//   ISO-like or Go "YYYY-MM-DD HH:MM:SS[.fff][Z|±HH:MM]" times or epoch numbers.
// - The preview column is not attributed to a role, so no history is returned.
// - Relocation through ANTIGRAVITY_GEMINI_DIR or JETSKI_APP_DATA_DIR is not read.
var path = require("path");
var url = require("url");
var util = require("./discover-local-util");

var ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var REQUIRED = ["conversation_id", "title", "last_modified_time", "workspace_uris", "parent_conversation_id", "nesting_depth"];
var SCAN = 1000;

function toPath(value) {
  if (typeof value !== "string" || !value) return null;
  if (value.indexOf("file://") === 0) {
    try { return util.normalCwd(url.fileURLToPath(value)); } catch (error) { return null; }
  }
  return util.normalCwd(value);
}

// Returns the single workspace path, or null when absent, ambiguous or multi-root.
function workspaceOf(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  var values;
  var text = raw.trim();
  if (text.charAt(0) === "[") {
    try { values = JSON.parse(text); } catch (error) { return null; }
    if (!Array.isArray(values)) return null;
  } else {
    values = [text];
  }
  if (values.length !== 1) return null;
  return toPath(values[0]);
}

function timeOf(value) {
  if (typeof value === "number") return util.epochMs(value);
  if (typeof value !== "string") return null;
  var text = value.trim();
  if (/^\d+(\.\d+)?$/.test(text)) return util.epochMs(Number(text));
  var match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/.exec(text);
  if (!match) return null;
  var fraction = match[3] ? match[3].slice(0, 4) : "";
  var zone = match[4] || "Z";
  if (/^[+-]\d{4}$/.test(zone)) zone = zone.slice(0, 3) + ":" + zone.slice(3);
  var parsed = Date.parse(match[1] + "T" + match[2] + fraction + zone);
  return isFinite(parsed) && parsed > 0 ? parsed : null;
}

function readRows(file, appDir) {
  var db = util.openSqlite(file);
  if (!db) return [];
  try {
    var info = db.prepare("PRAGMA table_info(conversation_summaries)").all();
    var cols = {};
    info.forEach(function (row) { cols[row.name] = true; });
    for (var i = 0; i < REQUIRED.length; i++) if (!cols[REQUIRED[i]]) return [];
    var select = ["conversation_id", "title", "last_modified_time", "workspace_uris"];
    select.push(cols.preview ? "substr(preview, 1, 200) AS preview" : "NULL AS preview");
    select.push(cols.last_user_input_time ? "last_user_input_time" : "NULL AS last_user_input_time");
    var where = ["parent_conversation_id = ''", "nesting_depth = 0"];
    if (cols.battle_id) where.push("battle_id = ''");
    if (cols.app_data_dir) where.push("(app_data_dir = '' OR app_data_dir = ?)");
    var sql = "SELECT " + select.join(", ") + " FROM conversation_summaries WHERE " + where.join(" AND ") +
      " ORDER BY last_modified_time DESC LIMIT " + SCAN;
    var statement = db.prepare(sql);
    return cols.app_data_dir ? statement.all(appDir) : statement.all();
  } catch (error) {
    return [];
  } finally {
    try { db.close(); } catch (error) {}
  }
}

function listSessions(options) {
  options = options || {};
  return new Promise(function (resolve, reject) {
    try {
      util.checkAbort(options.signal);
      var home = util.homeOf(options);
      var cwd = util.normalCwd(options.cwd);
      var env = util.envOf(options);
      if (!home || !cwd || env.ANTIGRAVITY_GEMINI_DIR || env.JETSKI_APP_DATA_DIR) return resolve([]);
      var appDir = util.safeDir(home, [".gemini", "antigravity-cli"]);
      if (!appDir) return resolve([]);
      var rows = readRows(path.join(appDir, "conversation_summaries.db"), appDir);
      var sessions = [];
      for (var i = 0; i < rows.length; i++) {
        util.checkAbort(options.signal);
        var row = rows[i];
        var id = row.conversation_id;
        if (typeof id !== "string" || !ID.test(id) || util.excluded(options, id)) continue;
        if (workspaceOf(row.workspace_uris) !== cwd) continue;
        var modified = timeOf(row.last_modified_time);
        if (!modified) continue;
        var input = timeOf(row.last_user_input_time);
        var title = util.cleanTitle(row.title) || util.cleanTitle(row.preview);
        if (!title) continue;
        sessions.push({
          id: id,
          title: title,
          createdAt: input ? Math.min(input, modified) : modified,
          lastActivity: input ? Math.max(input, modified) : modified,
        });
      }
      resolve(util.finish(sessions));
    } catch (error) {
      reject(error);
    }
  });
}

module.exports = { listSessions: listSessions, workspaceOf: workspaceOf, timeOf: timeOf };
