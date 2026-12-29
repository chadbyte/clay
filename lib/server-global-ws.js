// --- Global WebSocket handler (no project context) ---
//
// Lets a logged-in user with no projects yet (or no accessible projects)
// load the regular app shell and create / add / clone their first project,
// instead of being trapped on a static "no projects" page.
//
// Bound to the slug-less `/ws` endpoint by lib/server.js. Only handles the
// small set of messages needed to bootstrap into a project context:
//   - ping            -> pong keep-alive
//   - Home and Mate    -> the same user-scoped handlers as project sockets
//   - browse_dir      -> directory picker for the add-project modal
//   - add_project     -> register an existing directory
//   - create_project  -> make a new empty project
//   - clone_project   -> clone a git repo into a new project
//
// All four mirror the same handlers in lib/project-sessions.js, but with
// the per-project `ctx` dropped since none of them need it.

var fs = require("fs");
var path = require("path");
var startProtocol = require("./project-start-protocol");
var startReply = startProtocol.withRequestId;
var browseMeta = startProtocol.browseMeta;

// Mirrored from lib/project.js — keep in sync if entries change there.
var IGNORED_DIRS = new Set([
  "node_modules", ".git", ".next", "__pycache__",
  ".cache", "dist", "build", ".clay", ".claude-relay",
]);

function sendTo(ws, msg) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(msg)); } catch (e) {}
  }
}

function attachGlobalWs(opts) {
  var osUsers = opts.osUsers || false;
  var usersModule = opts.usersModule;
  var onAddProject = opts.onAddProject;
  var onCreateProject = opts.onCreateProject;
  var onCloneProject = opts.onCloneProject;
  var onHomePreferenceMessage = opts.onHomePreferenceMessage;
  var onAppMessage = opts.onAppMessage;
  var onConnection = opts.onConnection;
  var clients = new Set();

  function handleMessage(ws, msg) {
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "ping") {
      sendTo(ws, { type: "pong" });
      return;
    }

    // Provider sign-in uses a project terminal. Home has no project handler.
    if (msg.type === "vendor_login_catalog_request") {
      sendTo(ws, {
        type: "vendor_login_catalog",
        requestId: msg.requestId,
        error: "Open or create a project to check provider installations and sign in.",
      });
      return;
    }

    // A user does not need an ordinary project before Home becomes useful.
    // Route Mate discovery, Home chat/debates, and tools through the same
    // handlers used by project sockets. This also lets mate_list repair an
    // existing account whose built-ins were missing from its final storage.
    if (typeof onAppMessage === "function" && onAppMessage(ws, msg)) return;

    if (typeof onHomePreferenceMessage === "function" && onHomePreferenceMessage(ws, msg)) return;

    // --- Directory picker for the add-project modal ---
    if (msg.type === "browse_dir") {
      var rawPath = startProtocol.expandHome(msg.path || "", ws, osUsers, usersModule);
      if (rawPath === null) {
        sendTo(ws, startReply(msg, { type: "browse_dir_result", path: msg.path, entries: [], error: "Directory access is not permitted" }));
        return;
      }
      var absTarget = path.resolve(rawPath);
      var parentDir, prefix;
      try {
        var stat = fs.statSync(absTarget);
        if (stat.isDirectory()) {
          // Existing directory -- list its children.
          parentDir = absTarget;
          prefix = "";
        } else {
          parentDir = path.dirname(absTarget);
          prefix = path.basename(absTarget).toLowerCase();
        }
      } catch (e) {
        // Doesn't exist -- list parent and filter by typed prefix.
        parentDir = path.dirname(absTarget);
        prefix = path.basename(absTarget).toLowerCase();
      }
      var canList = function (candidate) { return !opts.canUsePath || opts.canUsePath(ws._clayUser && ws._clayUser.id, candidate); };
      if (!canList(parentDir)) {
        sendTo(ws, startReply(msg, { type: "browse_dir_result", path: msg.path, entries: [], error: "Directory access is not permitted" }));
        return;
      }
      try {
        var dirItems = fs.readdirSync(parentDir, { withFileTypes: true });
        var dirEntries = [];
        for (var di = 0; di < dirItems.length; di++) {
          var d = dirItems[di];
          if (!d.isDirectory()) continue;
          if (opts.canUsePath && !opts.canUsePath(ws._clayUser && ws._clayUser.id, path.join(parentDir, d.name))) continue;
          if (d.name.charAt(0) === ".") continue;
          if (IGNORED_DIRS.has(d.name)) continue;
          if (prefix && !d.name.toLowerCase().startsWith(prefix)) continue;
          dirEntries.push({ name: d.name, path: path.join(parentDir, d.name) });
        }
        dirEntries.sort(function (a, b) { return a.name.localeCompare(b.name); });
        sendTo(ws, Object.assign(browseMeta(msg, parentDir, prefix, canList), { type: "browse_dir_result", path: msg.path, entries: dirEntries }));
      } catch (e) {
        sendTo(ws, startReply(msg, { type: "browse_dir_result", path: msg.path, entries: [], error: e.message }));
      }
      return;
    }

    // --- Register an existing directory as a project ---
    if (msg.type === "add_project") {
      var addPath = startProtocol.expandHome(msg.path || "", ws, osUsers, usersModule);
      if (addPath === null) {
        sendTo(ws, startReply(msg, { type: "add_project_result", ok: false, error: "Directory access is not permitted" }));
        return;
      }
      var addAbs = path.resolve(addPath);
      if (opts.canUsePath && !opts.canUsePath(ws._clayUser && ws._clayUser.id, addAbs)) {
        sendTo(ws, startReply(msg, { type: "add_project_result", ok: false, error: "Directory access is not permitted" }));
        return;
      }
      try {
        var addStat = fs.statSync(addAbs);
        if (!addStat.isDirectory()) {
          sendTo(ws, startReply(msg, { type: "add_project_result", ok: false, error: "Not a directory" }));
          return;
        }
      } catch (e) {
        sendTo(ws, startReply(msg, { type: "add_project_result", ok: false, error: "Directory not found" }));
        return;
      }
      if (typeof onAddProject === "function") {
        var result = onAddProject(addAbs, ws._clayUser);
        sendTo(ws, startReply(msg, Object.assign({}, result, { type: "add_project_result" })));
      } else {
        sendTo(ws, startReply(msg, { type: "add_project_result", ok: false, error: "Not supported" }));
      }
      return;
    }

    // Permission gate shared by create_project and clone_project.
    if (msg.type === "create_project" || msg.type === "clone_project") {
      if (ws._clayUser && usersModule) {
        var cpPerms = usersModule.getEffectivePermissions(ws._clayUser, osUsers);
        if (!cpPerms.createProject) {
          sendTo(ws, startReply(msg, { type: "add_project_result", ok: false, error: "You do not have permission to create projects" }));
          return;
        }
      }
    }

    if (msg.type === "create_project") {
      var createName = (msg.name || "").trim();
      if (!createName || !/^[a-zA-Z0-9_-]+$/.test(createName)) {
        sendTo(ws, startReply(msg, { type: "add_project_result", ok: false, error: "Invalid name. Use only letters, numbers, dashes, and underscores." }));
        return;
      }
      if (typeof onCreateProject === "function") {
        var createResult = onCreateProject(createName, ws._clayUser);
        sendTo(ws, startReply(msg, Object.assign({}, createResult, { type: "add_project_result" })));
      } else {
        sendTo(ws, startReply(msg, { type: "add_project_result", ok: false, error: "Not supported" }));
      }
      return;
    }

    if (msg.type === "clone_project") {
      var cloneUrl = (msg.url || "").trim();
      if (!cloneUrl || (!/^https?:\/\//.test(cloneUrl) && !/^git@/.test(cloneUrl))) {
        sendTo(ws, startReply(msg, { type: "add_project_result", ok: false, error: "Invalid URL. Use https:// or git@ format." }));
        return;
      }
      sendTo(ws, startReply(msg, { type: "clone_project_progress", status: "cloning" }));
      if (typeof onCloneProject === "function") {
        onCloneProject(cloneUrl, ws._clayUser, function (cloneResult) {
          sendTo(ws, startReply(msg, { type: "add_project_result", ok: cloneResult.ok, slug: cloneResult.slug, error: cloneResult.error }));
        });
      } else {
        sendTo(ws, startReply(msg, { type: "add_project_result", ok: false, error: "Not supported" }));
      }
      return;
    }
  }

  function handleConnection(ws, wsUser) {
    ws._clayUser = wsUser || null;
    clients.add(ws);
    ws.on("close", function () { clients.delete(ws); });
    ws.on("message", function (data) {
      var msg;
      try { msg = JSON.parse(data); } catch (e) { return; }
      handleMessage(ws, msg);
    });
    if (typeof onConnection === "function") onConnection(ws);
  }

  function forEachClient(visitor) {
    clients.forEach(function (ws) { visitor(ws); });
  }

  return {
    handleConnection: handleConnection,
    handleMessage: handleMessage,
    forEachClient: forEachClient,
  };
}

module.exports = { attachGlobalWs: attachGlobalWs };
