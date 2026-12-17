var fs = require("node:fs");
var randomUUID = require("node:crypto").randomUUID;
var path = require("node:path");
var legacy = require("./legacy-sessions");
var extractText = require("./claude-transcript-hygiene").extractClaudeUserText;

var uuidFile = /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.jsonl$/i;
var chunkBytes = 64 * 1024;
var maxOpeningBytes = 32 * 1024 * 1024;
var maxTitleBytes = 256 * 1024;
var maxScanBytes = 64 * 1024 * 1024;
var maxCacheEntries = 1024;
var scanKey = "\0claude-scan";
var maxCursors = 128;
var cursorIdleMs = 60000;
var maxHints = 128;
var maxHintBytes = 8 * 1024 * 1024;
var cursors = new Map();
var foreign = Symbol("foreign Claude metadata");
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
  if (cache.size > maxCacheEntries) {
    for (var name of cache.keys()) {
      if (name === scanKey) continue;
      cache.delete(name);
      break;
    }
  }
}

async function location(options) {
  if (aborted(options) || !path.isAbsolute(options.cwd || "") || !path.isAbsolute(options.home || "")) return null;
  var cwd = path.resolve(options.cwd);
  var env = options.env || {};
  var privateRoot = env.CLAY_HOME || (env.CLAY_CONFIG && path.dirname(env.CLAY_CONFIG));
  if (cwd.split(path.sep).some(function (part) { return /^(\.clay|\.clay-dev|\.claude-relay)$/i.test(part); }) ||
      (privateRoot && inside(path.resolve(options.home, privateRoot), cwd))) return null;
  try {
    if (await fs.promises.realpath(cwd) !== cwd || !(await fs.promises.lstat(cwd)).isDirectory()) return null;
    if (privateRoot && inside(await fs.promises.realpath(path.resolve(options.home, privateRoot)).catch(function () {
      return path.resolve(options.home, privateRoot);
    }), cwd)) return null;
    var dir = legacy.directory(options.home, cwd, env);
    if (options.dir != null) {
      if (!path.isAbsolute(options.dir)) return null;
      dir = path.resolve(options.dir);
    }
    if (await fs.promises.realpath(dir) !== dir) return null;
    var stat = await fs.promises.lstat(dir);
    if (!stat.isDirectory()) return null;
    return { cwd: cwd, dir: dir, identity: JSON.stringify([cwd, dir, stat.dev, stat.ino]) };
  } catch (error) { return null; }
}

function readRecord(bytes) {
  var line = decoder.decode(bytes);
  if (!line.trim()) return null;
  var event = JSON.parse(line);
  if (!event || typeof event.type !== "string") throw new Error("Invalid Claude transcript record");
  return event;
}

function prompt(event) {
  if (event.isMeta || event.origin || !event.message || event.message.role !== "user") return "";
  var text = extractText(event).trim();
  if (text === "[Request interrupted by user]" || /^<(?:local-command-(?:caveat|stdout|stderr)|system-reminder|channel)(?:\s|>)/.test(text)) return "";
  if (!/^<command-(name|message|args)>/.test(text)) return text;
  var name = /<command-name>([^<]+)<\/command-name>/.exec(text);
  var args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text);
  return name ? (name[1].trim() + (args ? " " + args[1].trim() : "")).trim() : "";
}

function inspectRecord(event, state) {
  if (!event || event.isSidechain || event.isSubagent) return;
  if (event.private || event.isPrivate || event.visibility === "private" || event.source === "clay" ||
      (typeof event.sessionKind === "string" && event.sessionKind && event.sessionKind !== "interactive") ||
      (typeof event.sessionId === "string" && event.sessionId && event.sessionId !== state.id) ||
      (typeof event.cwd === "string" && event.cwd && event.cwd !== state.cwd) ||
      (typeof event.entrypoint === "string" && event.entrypoint && event.entrypoint !== "cli")) throw foreign;
  if (event.type === "custom-title" && typeof event.customTitle === "string" && event.customTitle.trim()) state.custom = event.customTitle;
  if (event.type === "ai-title" && typeof event.aiTitle === "string" && event.aiTitle.trim()) state.generated = event.aiTitle;
  if (state.prompt || event.type !== "user") return;
  var text = prompt(event);
  if (!text) return;
  var createdAt = typeof event.timestamp === "string" ? Date.parse(event.timestamp) : NaN;
  if (event.entrypoint !== "cli" || event.cwd !== state.cwd || event.sessionId !== state.id ||
      (event.userType && event.userType !== "external") || !Number.isFinite(createdAt)) throw new Error("Unverified Claude CLI prompt");
  state.prompt = text;
  state.createdAt = createdAt;
}

async function opening(handle, size, state, budget, options) {
  var limit = Math.min(size, maxOpeningBytes, budget.bytes);
  var parts = [];
  var offset = 0;
  while (offset < limit && !state.prompt && !aborted(options)) {
    var chunk = Buffer.allocUnsafe(Math.min(chunkBytes, limit - offset));
    var read = (await handle.read(chunk, 0, chunk.length, offset)).bytesRead;
    if (!read) break;
    offset += read;
    budget.bytes -= read;
    chunk = chunk.subarray(0, read);
    var start = 0;
    while (start < read) {
      var end = chunk.indexOf(10, start);
      if (end < 0) { parts.push(chunk.subarray(start)); break; }
      var line = chunk.subarray(start, end);
      if (parts.length) { parts.push(line); line = Buffer.concat(parts); parts = []; }
      inspectRecord(readRecord(line), state);
      start = end + 1;
    }
  }
  return offset;
}

async function ending(handle, size, offset, state, budget) {
  var length = Math.min(size - offset + 1, maxTitleBytes + 1, budget.bytes);
  if (length <= 1) return;
  var bytes = Buffer.allocUnsafe(length);
  var count = (await handle.read(bytes, 0, length, size - length)).bytesRead;
  budget.bytes -= count;
  if (count !== length) return;
  // Start after the first newline since the window may begin mid-record.
  var start = bytes.indexOf(10) + 1;
  if (!start) return;
  for (var end = bytes.indexOf(10, start); end !== -1; end = bytes.indexOf(10, start)) {
    inspectRecord(readRecord(bytes.subarray(start, end)), state);
    start = end + 1;
  }
}

async function readSession(file, id, cwd, key, budget, options) {
  var handle;
  try {
    if (await fs.promises.realpath(file) !== file) return null;
    handle = await fs.promises.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    var before = await handle.stat();
    if (!before.isFile() || before.nlink !== 1 || revision(before, cwd) !== key) return null;
    var state = { id: id, cwd: cwd };
    var rejected = false;
    try {
      var offset = await opening(handle, before.size, state, budget, options);
      if (!state.prompt || aborted(options)) return null;
      await ending(handle, before.size, offset, state, budget);
    } catch (error) {
      if (error !== foreign) return null;
      rejected = true;
    }
    var after = await fs.promises.lstat(file);
    if (!after.isFile() || after.nlink !== 1 || revision(after, cwd) !== key ||
        await fs.promises.realpath(file) !== file || aborted(options)) return null;
    if (rejected) {
      rememberRejection(options.cache, file, key);
      return null;
    }
    var title = (state.custom || state.generated || state.prompt).trim().replace(/\s+/g, " ");
    if (title.length > 60) title = title.slice(0, 57) + "...";
    return { id: id, title: title, createdAt: state.createdAt, lastActivity: Math.max(state.createdAt, Math.trunc(before.mtimeMs)) };
  } catch (error) { return null; }
  finally { if (handle) await handle.close(); }
}

function scanState(cache, source) {
  var state = cache && cache.get(scanKey);
  if (state && state.identity === source.identity) return state;
  if (state) retireCursor(cursors.get(state.token));
  state = { identity: source.identity, token: randomUUID(), hints: [] };
  if (cache) cache.set(scanKey, state);
  return state;
}

function retireCursor(cursor) {
  if (!cursor) return;
  clearTimeout(cursor.timer);
  cursor.retired = true;
  if (cursor.busy) return;
  cursors.delete(cursor.token);
  cursor.directory.close().catch(function () {});
}

async function acquireCursor(state, source, reusable) {
  var cursor = cursors.get(state.token);
  if (cursor) {
    if (cursor.busy) return null;
  } else {
    // A Dir is local to its owning thread. The cache carries only its token,
    // watched names and rejection metadata across structured-clone boundaries.
    if (reusable && cursors.size >= maxCursors) return null;
    cursor = { token: state.token, busy: true, directory: null };
    // Reserve the slot before awaiting the open so concurrent scans cannot
    // exceed the descriptor cap or acquire the same token.
    if (reusable) cursors.set(state.token, cursor);
    try {
      cursor.directory = await fs.promises.opendir(source.dir);
    } catch (error) {
      cursors.delete(state.token);
      throw error;
    }
  }
  clearTimeout(cursor.timer);
  cursor.busy = true;
  if (reusable && !cursor.retired) cursors.set(state.token, cursor);
  return cursor;
}

async function releaseCursor(cursor, keep) {
  cursor.busy = false;
  if (!keep || cursor.retired) {
    if (cursors.get(cursor.token) === cursor) cursors.delete(cursor.token);
    await cursor.directory.close().catch(function () {});
  } else {
    cursor.timer = setTimeout(function () { retireCursor(cursor); }, cursorIdleMs);
    cursor.timer.unref();
  }
}

async function listSessions(options) {
  options = options || {};
  var source = await location(options);
  if (!source || aborted(options)) return [];
  var cache = options.cache;
  var state = scanState(cache, source);
  var known = options.known || new Set(), deleted = options.deleted || new Set();
  var budget = { bytes: maxScanBytes }, results = [], entries = 0, candidates = 0;
  var attempted = new Set();

  async function inspect(name, readBudget) {
    var match = uuidFile.exec(name);
    if (!match || known.has(match[1]) || deleted.has(match[1]) || attempted.has(name)) return;
    attempted.add(name);
    var file = path.join(source.dir, name);
    var stat = await fs.promises.lstat(file).catch(function () { return null; });
    if (!stat || !stat.isFile() || stat.nlink !== 1) return;
    var key = revision(stat, source.cwd);
    if (cache && cache.get(file) === key) return;
    candidates++;
    var result = await readSession(file, match[1], source.cwd, key, readBudget, options);
    if (result && !known.has(result.id) && !deleted.has(result.id)) results.push(result);
  }

  function scanning() { return !aborted(options) && entries < 2048 && candidates < 256 && budget.bytes > 0; }

  // Prioritise recent writes while leaving work for directory reconciliation.
  var hintBudget = { bytes: maxHintBytes };
  while (state.hints.length && entries < 32 && hintBudget.bytes > 0 && scanning()) {
    entries++;
    await inspect(state.hints.shift(), hintBudget);
  }
  budget.bytes -= maxHintBytes - hintBudget.bytes;
  var cursor, keep = false;
  try {
    if (scanning()) cursor = await acquireCursor(state, source, !!cache);
    if (cursor && !cursor.retired) {
      while (scanning() && !cursor.retired) {
        var entry = await cursor.directory.read();
        if (!entry) break;
        entries++;
        if (entry.isFile()) await inspect(entry.name, budget);
      }
      keep = !!cache && !scanning();
    }
  } catch (error) { /* The directory can disappear between scans. */ }
  finally { if (cursor) await releaseCursor(cursor, keep); }
  return aborted(options) ? [] : results.sort(function (a, b) { return b.lastActivity - a.lastActivity || a.id.localeCompare(b.id); });
}

function watchSessions(options, onChange) {
  var watcher, timer, source, stopped = false;
  options = options || {};
  function dispose() {
    if (stopped) return;
    stopped = true;
    if (timer) clearTimeout(timer);
    if (watcher) watcher.close();
    var state = options.cache && options.cache.get(scanKey);
    if (source && state && state.identity === source.identity) retireCursor(cursors.get(state.token));
    if (options.signal) options.signal.removeEventListener("abort", dispose);
  }
  if (options.signal) options.signal.addEventListener("abort", dispose, { once: true });
  location(options).then(function (found) {
    source = found;
    if (!source || stopped || aborted(options)) { dispose(); return; }
    try {
      watcher = fs.watch(source.dir, { persistent: false }, function (event, filename) {
        if (stopped || (filename && !uuidFile.test(filename))) return;
        if (filename && options.cache) {
          var progress = options.cache.get(scanKey) || scanState(options.cache, source);
          if (progress.identity !== source.identity) return;
          var hints = progress.hints;
          var previous = hints.indexOf(filename);
          if (previous !== -1) hints.splice(previous, 1);
          hints.push(filename);
          if (hints.length > maxHints) hints.shift();
        }
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () { if (!stopped) onChange(); }, 150);
        timer.unref();
      });
      watcher.on("error", dispose);
    } catch (error) { dispose(); }
  });
  return dispose;
}

// Legacy records may predate CLI provenance. Retain those privately, but
// never adopt a transcript with a conflicting identity or private marker.
function startupOrigin(events, id, cwd) {
  var state = { id: id, cwd: cwd };
  var uncertain = false;
  for (var event of events) {
    if (event.isSidechain || event.isSubagent) return null;
    try { inspectRecord(event, state); }
    catch (error) {
      if (error === foreign) return null;
      uncertain = true;
    }
  }
  return { verified: !uncertain && !!state.prompt && uuidFile.test(id + ".jsonl") };
}

module.exports = { startupOrigin: startupOrigin, listSessions: listSessions, watchSessions: watchSessions };
