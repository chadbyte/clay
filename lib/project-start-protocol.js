// Shared reply helpers for the project-start dialog (browse_dir and add/create/clone results).
// A string requestId on the request is echoed on its reply so the client can drop stale answers.

var path = require("path");

function requestIdOf(msg) {
  return msg && typeof msg.requestId === "string" && msg.requestId.length <= 64 ? msg.requestId : undefined;
}

// The daemon's home is outside the mapped user's allowed directory tree.
function expandHome(value, ws, osUsers, users) {
  if (typeof value !== "string") return null;
  if (value.charAt(0) !== "~") return value;
  if (!osUsers) return require("./config").REAL_HOME + value.slice(1);
  try {
    var user = ws._clayUser && users.findUserById(ws._clayUser.id);
    if (!user || !user.linuxUser) return null;
    var home = require("./os-users").resolveOsUserInfo(user.linuxUser).home;
    return home && path.isAbsolute(home) ? home + value.slice(1) : null;
  } catch (error) {
    return null;
  }
}

// Canonical listing metadata. `dir` is the directory whose children are listed, `prefix` is
// non-empty when the requested path did not exist or was not a directory, and `parent` is set
// only when the caller may list the parent as well.
function browseMeta(msg, dir, prefix, canList) {
  var parent = path.dirname(dir);
  return {
    requestId: requestIdOf(msg),
    dir: dir,
    prefix: prefix || "",
    parent: parent !== dir && (!canList || canList(parent)) ? parent : null,
  };
}

function withRequestId(msg, payload) {
  var id = requestIdOf(msg);
  if (id !== undefined) payload.requestId = id;
  return payload;
}

module.exports = { expandHome: expandHome, requestIdOf: requestIdOf, browseMeta: browseMeta, withRequestId: withRequestId };
