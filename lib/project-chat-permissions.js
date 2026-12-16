// Personal defaults apply only to new interactive project chats. Bind them
// to the directory too, so reusing a slug cannot transfer a YOLO preference.
var fs = require("fs");
var path = require("path");
var crypto = require("crypto");

function attach(ctx, canAccess) {
  function target(ws, slug) {
    if (!slug || typeof slug !== "string" || slug.length > 256 || /^mate-/.test(slug)) return null;
    var current = slug === ctx.slug;
    if (current && ctx.isMate) return null;
    var users = ctx.usersModule;
    var multi = users.isMultiUser();
    var id = multi ? ws && ws._clayUser && ws._clayUser.id : "default";
    if (!id || (multi && !users.findUserById(id))) return null;
    var access = current ? ctx.getProjectAccess && ctx.getProjectAccess() :
      ctx.opts.onGetProjectAccess && ctx.opts.onGetProjectAccess(slug);
    if (!current && (!access || !canAccess(ws, slug))) return null;
    if (access && (access.error || access.isMate || access.lifecycleExecutionPaused || access.ownershipRecovery)) return null;
    if (multi && (!access || !users.canAccessProject(id, access))) return null;
    var cwd = current ? ctx.cwd : ctx.opts.chatProjectDirectory && ctx.opts.chatProjectDirectory(slug);
    if (!cwd) return null;
    var key = crypto.createHash("sha256").update(JSON.stringify([multi, id, slug, cwd, access && access.ownerId || null])).digest("hex");
    return path.join(require("./config").CONFIG_DIR, "chat-permissions", key + ".json");
  }

  function valid(value) {
    return value && ["inherit", "default", "bypassPermissions"].indexOf(value.mode) !== -1 &&
      typeof value.ask === "boolean";
  }

  function read(file) {
    if (!file) throw new Error("Project unavailable");
    try {
      var value = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!valid(value)) throw new Error("Invalid chat permissions");
      return { mode: value.mode, ask: value.ask, revision: value.revision || "initial" };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      return { mode: "inherit", ask: true, revision: "initial" };
    }
  }

  function validChange(change) {
    if (!change || typeof change !== "object" || Array.isArray(change)) return false;
    if (change.mode === undefined && change.ask === undefined) return false;
    if (Object.keys(change).some(function (key) { return key !== "mode" && key !== "ask"; })) return false;
    return valid(Object.assign({ mode: "inherit", ask: true }, change));
  }

  function save(file, change, expected) {
    if (!file || !validChange(change)) throw new Error("Invalid chat permissions");
    var value = read(file);
    if (value.revision !== expected) throw new Error("Chat permissions changed");
    Object.assign(value, change, { revision: crypto.randomUUID() });
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    var temp = file + "." + crypto.randomUUID();
    try {
      fs.writeFileSync(temp, JSON.stringify(value), { flag: "wx", mode: 0o600 });
      fs.renameSync(temp, file);
    } finally {
      try { fs.unlinkSync(temp); } catch (error) {}
    }
  }

  function handle(ws, msg) {
    var reply = { type: "chat_permissions_result", slug: msg.slug, requestId: msg.requestId, ok: false };
    try {
      var file = target(ws, msg.slug);
      if (msg.type === "set_chat_permissions") save(file, msg.preference, msg.revision);
      var value = read(file);
      reply.preference = { mode: value.mode, ask: value.ask };
      reply.revision = value.revision;
      reply.ok = true;
    } catch (error) {
      reply.error = "Could not confirm your chat permissions. Reopen settings and try again.";
    }
    ctx.sendTo(ws, reply);
  }

  function newMode(ws) {
    if (ctx.isMate || ctx.dangerouslySkipPermissions) return null;
    try {
      var mode = read(target(ws, ctx.slug)).mode;
      return mode === "inherit" ? null : mode;
    } catch (error) { return null; }
  }

  return { handle: handle, newMode: newMode, target: target, save: save, valid: validChange };
}

module.exports = { attach: attach };
