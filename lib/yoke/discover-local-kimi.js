// Kimi Code CLI stores state.json in each session directory. Moonshot's
// SessionMeta persists clientKind, cwd and lastPrompt. Use that metadata only.
// https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/guides/sessions.md
var crypto = require("node:crypto");
var fs = require("node:fs");
var path = require("node:path");
var util = require("./discover-local-util");

var SESSION_ID = /^session_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
var MAX_SCAN_BYTES = 8 * 1024 * 1024;

// Moonshot's encodeWorkDirKey for implicit workspaces.
function bucketFor(cwd) {
  var normal = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
  var name = normal.split("/").pop().toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
  var slug = name.replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  if (!slug || slug === "." || slug === "..") slug = "workspace";
  var hash = crypto.createHash("sha256").update(normal).digest("hex").slice(0, 12);
  return "wd_" + slug + "_" + hash;
}

function readState(file, budget) {
  var stat = util.regularFile(file, Math.min(util.LIMITS.metaBytes, budget.remaining));
  if (!stat || stat.size === 0) return null;
  var fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    var opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size !== stat.size) return null;
    budget.remaining -= opened.size;
    var data = Buffer.alloc(opened.size);
    if (fs.readSync(fd, data, 0, data.length, 0) !== data.length) return null;
    var state = JSON.parse(data.toString("utf8"));
    return state && typeof state === "object" && !Array.isArray(state) ? state : null;
  } catch (error) {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function readSession(dir, id, cwd, budget) {
  var state = readState(path.join(dir, "state.json"), budget);
  if (!state || state.id !== id || state.clientKind !== "cli" || state.archived === true || state.forkedFrom != null) return null;
  if (!util.sameCwd(state.cwd, cwd)) return null;
  if (state.environmentId !== undefined && state.environmentId !== "local") return null;
  if (state.environmentCwd !== undefined && !util.sameCwd(state.environmentCwd, cwd)) return null;
  var custom = state.custom;
  if (custom && (custom.parent_session_id !== undefined || custom.child_session_kind !== undefined || custom.imported_from !== undefined)) return null;
  var prompt = util.cleanTitle(state.lastPrompt);
  var createdAt = util.epochMs(state.createdAt);
  var updatedAt = util.epochMs(state.updatedAt);
  if (!prompt || !createdAt || !updatedAt || updatedAt < createdAt) return null;
  return {
    id: id,
    title: (state.title === "New Session" ? "" : util.cleanTitle(state.title)) || prompt,
    createdAt: createdAt,
    lastActivity: updatedAt,
  };
}

async function listSessions(options) {
  options = options || {};
  util.checkAbort(options.signal);
  var cwd = util.normalCwd(options.cwd);
  var home = util.homeOf(options);
  if (!cwd || !home) return [];
  var override = util.envOf(options).KIMI_CODE_HOME;
  var root = util.normalCwd(override === undefined || override === "" ? path.join(home, ".kimi-code") : override);
  if (!root) return [];
  var anchor = path.parse(root).root;
  var parts = root.slice(anchor.length).split(path.sep).filter(Boolean);
  var bucket = util.safeDir(anchor, parts.concat(["sessions", bucketFor(cwd)]));
  if (!bucket) return [];
  var folder;
  try { folder = fs.opendirSync(bucket); } catch (error) { return []; }
  var sessions = [];
  var budget = { remaining: MAX_SCAN_BYTES };
  try {
    for (var i = 0; i < util.LIMITS.entries && budget.remaining > 0; i++) {
      util.checkAbort(options.signal);
      var entry;
      try { entry = folder.readSync(); } catch (error) { break; }
      if (!entry) break;
      var id = entry.name;
      if (!entry.isDirectory() || !SESSION_ID.test(id) || util.excluded(options, id)) continue;
      var dir = util.safeDir(bucket, [id]);
      if (!dir) continue;
      var item = readSession(dir, id, cwd, budget);
      if (item) sessions.push(item);
    }
  } finally {
    folder.closeSync();
  }
  return util.finish(sessions);
}

module.exports = { listSessions: listSessions };
