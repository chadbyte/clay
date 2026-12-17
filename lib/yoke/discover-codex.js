var fs = require("node:fs");
var path = require("node:path");

var rolloutFile = /^rollout-(\d{4}-\d{2}-\d{2})T\d{2}-\d{2}-\d{2}-([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.jsonl$/i;
var maxFileBytes = 2 * 1024 * 1024;
var maxScanBytes = 32 * 1024 * 1024;
var maxHistoryText = 16 * 1024;
var maxCacheEntries = 1024;
var foreign = Symbol("foreign Codex metadata");
var dayMs = 24 * 60 * 60 * 1000;
var decoder = new TextDecoder("utf-8", { fatal: true });

function aborted(options) { return options.signal && options.signal.aborted; }

function inside(root, file) {
  var relative = path.relative(root, file);
  return relative === "" || (relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative));
}

function revision(stat, cwd) {
  return JSON.stringify([cwd, stat.dev, stat.ino, stat.mtimeMs, stat.size, stat.ctimeMs]);
}

function rememberRejection(cache, file, key) {
  if (!cache) return;
  cache.set(file, key);
  while (cache.size > maxCacheEntries) cache.delete(cache.keys().next().value);
}

async function realDirectory(dir) {
  try { return await fs.promises.realpath(dir) === dir && (await fs.promises.lstat(dir)).isDirectory(); }
  catch (error) { return false; }
}

async function location(options) {
  if (aborted(options) || !path.isAbsolute(options.cwd || "") || !path.isAbsolute(options.home || "")) return null;
  var cwd = path.resolve(options.cwd), env = options.env || {};
  var privateRoot = env.CLAY_HOME || (env.CLAY_CONFIG && path.dirname(env.CLAY_CONFIG));
  if (cwd.split(path.sep).some(function (part) { return /^(\.clay|\.clay-dev|\.claude-relay)$/i.test(part); })) return null;
  if (privateRoot) {
    var configured = path.resolve(options.home, privateRoot);
    var real = await fs.promises.realpath(configured).catch(function () { return configured; });
    if (inside(configured, cwd) || inside(real, cwd)) return null;
  }
  var root = path.join(path.resolve(options.home, env.CODEX_HOME || ".codex"), "sessions");
  return await realDirectory(cwd) && await realDirectory(root) ? { cwd: cwd, root: root } : null;
}

function completedItem(event, id) {
  if (event.thread_id !== id || !event.item || !Array.isArray(event.item.content)) return null;
  var item = event.item;
  if (item.hidden || item.private || (item.moderation && item.moderation.moderated) ||
      (item.type !== "UserMessage" && item.type !== "AgentMessage")) return null;
  if (item.type === "AgentMessage" && item.phase && item.phase !== "final_answer") return null;
  var parts = item.content.filter(function (part) {
    return part && (part.type === "text" || part.type === "Text") && typeof part.text === "string";
  });
  return { user: item.type === "UserMessage", text: parts.map(function (part) { return part.text; }).join("") };
}

function eventText(event, state) {
  if (state.mode !== "legacy" && event.type === "item_completed") {
    var message = completedItem(event, state.id);
    if (message) message.mode = "paginated";
    return message;
  }
  if (state.mode === "paginated" || (event.thread_id && event.thread_id !== state.id) ||
      typeof event.message !== "string") return null;
  if (event.type === "user_message") return { user: true, text: event.message, mode: "legacy" };
  if (event.type === "agent_message" && (!event.phase || event.phase === "final_answer")) {
    return { user: false, text: event.message, mode: "legacy" };
  }
  return null;
}

function parsePrefix(lines, id, cwd, mtime) {
  var state;
  for (var i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    var record = JSON.parse(lines[i]);
    if (!record || typeof record.type !== "string" || !record.payload || typeof record.payload !== "object" ||
        Array.isArray(record.payload)) return null;
    var event = record.payload;
    if (event.private === true || event.is_private === true || event.visibility === "private") return foreign;
    if (!state) {
      if (record.type !== "session_meta" || typeof event.id !== "string" || typeof event.cwd !== "string" ||
          typeof event.originator !== "string" || !event.source) return null;
      if (event.id !== id || event.cwd !== cwd || event.source !== "cli" ||
          (event.originator !== "codex_cli_rs" && event.originator !== "codex-tui") ||
          (event.session_id != null && event.session_id !== id) || event.account_scoped ||
          event.forked_from_id || event.parent_thread_id || event.attached_thread || event.history_base ||
          event.agent_path || event.agent_nickname || event.agent_role || event.subagent_history_start_ordinal != null) return foreign;
      var timestamp = event.timestamp || record.timestamp;
      var createdAt = typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
      if (!Number.isFinite(createdAt) || (event.history_mode && event.history_mode !== "legacy" &&
          event.history_mode !== "paginated")) return null;
      state = { id: id, createdAt: createdAt, mode: event.history_mode, prompt: "", answers: [], historySize: 0, finished: false };
      continue;
    }
    if (record.type === "session_meta" || record.type === "compacted") return null;
    if (record.type === "turn_context" && typeof event.cwd === "string" && event.cwd && event.cwd !== cwd) return foreign;
    if (record.type !== "event_msg") continue;
    if (event.type === "thread_rolled_back") return null;
    if (state.finished) continue;
    if (state.prompt && event.type === "task_complete") { state.finished = true; continue; }
    var message = eventText(event, state);
    if (!message || !message.text.trim()) continue;
    if (message.user) {
      if (state.prompt) { state.finished = true; continue; }
      state.mode = message.mode;
      state.prompt = message.text;
      state.historySize = message.text.length;
    } else if (state.prompt && state.historySize + message.text.length <= maxHistoryText) {
      state.answers.push({ type: "delta", text: message.text });
      state.historySize += message.text.length;
    }
  }
  if (!state || !state.prompt) return null;
  var title = state.prompt.trim().replace(/\s+/g, " ");
  if (title.length > 60) title = title.slice(0, 57) + "...";
  var result = { id: id, title: title, createdAt: state.createdAt, lastActivity: Math.max(state.createdAt, Math.trunc(mtime)) };
  if (state.prompt.length <= maxHistoryText) {
    result.history = [{ type: "user_message", text: state.prompt }].concat(state.answers);
  }
  return result;
}

async function readSession(entry, cwd, budget, options) {
  var file = entry.file;
  var handle;
  try {
    if (await fs.promises.realpath(file) !== file) return null;
    handle = await fs.promises.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    var before = await handle.stat();
    if (!before.isFile() || before.nlink !== 1 || revision(before, cwd) !== entry.key) return null;
    var bytes = Buffer.allocUnsafe(Math.min(before.size, maxFileBytes, budget.bytes));
    var offset = 0;
    while (offset < bytes.length && !aborted(options)) {
      var count = (await handle.read(bytes, offset, Math.min(64 * 1024, bytes.length - offset), offset)).bytesRead;
      if (!count) break;
      budget.bytes -= count;
      offset += count;
    }
    if (aborted(options)) return null;
    var end = bytes.subarray(0, offset).lastIndexOf(10);
    if (end < 0) return null;
    var result = parsePrefix(decoder.decode(bytes.subarray(0, end)).split("\n"), entry.id, cwd, before.mtimeMs);
    if (!result) return null;
    var after = await fs.promises.lstat(file);
    if (!after.isFile() || after.nlink !== 1 || revision(after, cwd) !== entry.key ||
        await fs.promises.realpath(file) !== file || aborted(options)) return null;
    if (result === foreign) {
      rememberRejection(options.cache, file, entry.key);
      return null;
    }
    return result;
  } catch (error) { return null; }
  finally { if (handle) await handle.close(); }
}

async function dateCandidates(folder, date, cwd, known, deleted, options) {
  var pending = [], entries = 0;
  var directory = await fs.promises.opendir(folder);
  for await (var entry of directory) {
    if (++entries > 1024 || aborted(options)) break;
    var match = rolloutFile.exec(entry.name);
    if (!match || match[1] !== date || !entry.isFile() || known.has(match[2]) || deleted.has(match[2])) continue;
    var file = path.join(folder, entry.name);
    var stat = await fs.promises.lstat(file).catch(function () { return null; });
    if (!stat || !stat.isFile() || stat.nlink !== 1) continue;
    var key = revision(stat, cwd);
    if (options.cache && options.cache.get(file) === key) continue;
    pending.push({ file: file, id: match[2], key: key, recent: Math.max(stat.mtimeMs, stat.birthtimeMs) });
  }
  // Directory order is filesystem-dependent. Spend the open/read budget on
  // newly created or updated rollouts first within the enumerated window.
  return pending.sort(function (a, b) { return b.recent - a.recent || b.file.localeCompare(a.file); });
}

async function listSessions(options) {
  options = options || {};
  var source = await location(options);
  if (!source || aborted(options)) return [];
  var known = options.known || new Set(), deleted = options.deleted || new Set();
  var budget = { bytes: maxScanBytes }, results = new Map(), candidates = 0;
  var now = Date.now();
  // The writer uses local dates. Allow one extra UTC day across the date line.
  for (var day = -1; day <= 30 && budget.bytes > 0 && candidates < 256 && !aborted(options); day++) {
    var date = new Date(now - day * dayMs).toISOString().slice(0, 10);
    var folder = path.join(source.root, date.split("-").join(path.sep));
    if (!await realDirectory(folder)) continue;
    try {
      var pending = await dateCandidates(folder, date, source.cwd, known, deleted, options);
      for (var entry of pending) {
        if (candidates >= 256 || budget.bytes <= 0 || aborted(options)) break;
        if (known.has(entry.id) || deleted.has(entry.id)) continue;
        candidates++;
        var result = await readSession(entry, source.cwd, budget, options);
        var previous = results.get(entry.id);
        if (result && !known.has(result.id) && !deleted.has(result.id) &&
            (!previous || result.lastActivity > previous.lastActivity)) results.set(result.id, result);
      }
    } catch (error) { /* Date buckets can disappear between scans. */ }
  }
  return aborted(options) ? [] : Array.from(results.values()).sort(function (a, b) {
    return b.lastActivity - a.lastActivity || a.id.localeCompare(b.id);
  });
}

module.exports = { listSessions: listSessions };
