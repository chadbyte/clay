// Shared helpers for passive discovery of sessions that a vendor CLI saved on
// disk. Every reader is read-only, bounded and refuses symbolic links. Nothing
// here spawns a provider, opens a network connection or reads live state.
var fs = require("fs");
var path = require("path");

var LIMITS = {
  sessions: 200,        // sessions returned per vendor
  entries: 2000,        // directory entries inspected per directory
  metaBytes: 256 * 1024, // largest metadata file parsed
  scanBytes: 1024 * 1024, // bytes read from one transcript for a preview
  scanLines: 400,       // transcript lines parsed for a preview
  previewEntries: 6,    // history entries returned per session
  previewChars: 2000,   // characters kept per history entry
  titleChars: 120,
};

function aborted(signal) {
  return !!(signal && signal.aborted);
}

function abortError() {
  var error = new Error("Local session discovery was cancelled.");
  error.name = "AbortError";
  return error;
}

function checkAbort(signal) {
  if (aborted(signal)) throw abortError();
}

// Absolute, normalised path without a trailing separator. Returns null for
// anything that is not an absolute path string.
function normalCwd(value) {
  if (typeof value !== "string" || !value || value.indexOf("\0") !== -1) return null;
  if (!path.isAbsolute(value)) return null;
  var normal = path.normalize(value);
  if (normal.length > 1) normal = normal.replace(/[\\/]+$/, "");
  return normal || null;
}

function sameCwd(a, b) {
  var left = normalCwd(a);
  return !!left && left === normalCwd(b);
}

function homeOf(options) {
  var home = options && options.home;
  return typeof home === "string" && path.isAbsolute(home) ? home : null;
}

function envOf(options) {
  return options && options.env && typeof options.env === "object" ? options.env : {};
}

// lstat that never follows a link. Returns null when missing or unreadable.
function lstat(file) {
  try { return fs.lstatSync(file); } catch (error) { return null; }
}

function isDir(file) {
  var stat = lstat(file);
  return !!stat && stat.isDirectory() && !stat.isSymbolicLink();
}

function regularFile(file, maxBytes) {
  var stat = lstat(file);
  if (!stat || stat.isSymbolicLink() || !stat.isFile()) return null;
  // A second hard link can expose a file from outside the vendor store.
  if (stat.nlink !== 1) return null;
  if (maxBytes != null && stat.size > maxBytes) return null;
  return stat;
}

// Every path segment below root must be a real directory, not a link.
function safeDir(root, parts) {
  if (!isDir(root)) return null;
  var current = root;
  for (var i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]);
    if (!isDir(current)) return null;
  }
  return current;
}

// Bounded directory listing of real entries only. At most `limit` entries
// are inspected (links included), so a huge directory is never loaded whole.
function listDir(dir, limit) {
  var max = limit || LIMITS.entries;
  var result = [];
  var handle;
  try {
    handle = fs.opendirSync(dir);
    for (var inspected = 0; inspected < max; inspected++) {
      var entry = handle.readSync();
      if (!entry) break;
      if (!entry.isSymbolicLink()) result.push(entry);
    }
  } catch (error) {
    return [];
  } finally {
    if (handle) try { handle.closeSync(); } catch (error) {}
  }
  return result;
}

function readJson(file, maxBytes) {
  if (!regularFile(file, maxBytes || LIMITS.metaBytes)) return null;
  try {
    var value = JSON.parse(fs.readFileSync(file, "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch (error) { return null; }
}

// Reads the beginning of a JSONL file. Only complete lines are parsed.
function readJsonLines(file, maxLines, maxBytes) {
  var stat = regularFile(file);
  if (!stat) return null;
  var limit = Math.min(stat.size, maxBytes || LIMITS.scanBytes);
  var text = "";
  if (limit > 0) {
    var fd;
    try {
      fd = fs.openSync(file, "r");
      var buffer = Buffer.alloc(limit);
      var read = fs.readSync(fd, buffer, 0, limit, 0);
      text = buffer.toString("utf8", 0, read);
    } catch (error) {
      return null;
    } finally {
      if (fd !== undefined) try { fs.closeSync(fd); } catch (error) {}
    }
  }
  var lines = text.split("\n");
  if (limit < stat.size) lines.pop(); // the last line may be cut off
  var records = [];
  var max = maxLines || LIMITS.scanLines;
  for (var i = 0; i < lines.length && records.length < max; i++) {
    var line = lines[i].trim();
    if (!line) continue;
    try {
      var value = JSON.parse(line);
      if (value && typeof value === "object") records.push(value);
    } catch (error) { /* skip malformed lines */ }
  }
  return { records: records, size: stat.size, mtimeMs: stat.mtimeMs };
}

// Reads complete JSONL records from the last maxBytes of a file.
function readJsonTail(file, maxBytes) {
  var stat = regularFile(file);
  if (!stat || stat.size === 0) return null;
  var limit = Math.min(stat.size, maxBytes || 64 * 1024);
  var fd;
  var text;
  try {
    fd = fs.openSync(file, "r");
    var buffer = Buffer.alloc(limit);
    var read = fs.readSync(fd, buffer, 0, limit, stat.size - limit);
    text = buffer.toString("utf8", 0, read);
  } catch (error) {
    return null;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch (error) {}
  }
  var lines = text.split("\n");
  if (limit < stat.size) lines.shift(); // the first line may be cut off
  var records = [];
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    if (!line) continue;
    try {
      var value = JSON.parse(line);
      if (value && typeof value === "object") records.push(value);
    } catch (error) { /* skip malformed lines */ }
  }
  return { records: records, size: stat.size, mtimeMs: stat.mtimeMs };
}

// Epoch milliseconds from a number (ms or seconds) or a date string.
function epochMs(value) {
  if (typeof value === "number" && isFinite(value) && value > 0) {
    return value < 1e11 ? Math.round(value * 1000) : Math.round(value);
  }
  if (typeof value === "string" && value) {
    if (/^\d+(\.\d+)?$/.test(value)) return epochMs(Number(value));
    var parsed = Date.parse(value);
    if (isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function cleanText(value, max) {
  if (typeof value !== "string") return "";
  var text = value.replace(/\r\n?/g, "\n").trim();
  if (max && text.length > max) text = text.slice(0, max);
  return text;
}

function cleanTitle(value) {
  var text = cleanText(value).replace(/\s+/g, " ");
  if (text.length > LIMITS.titleChars) text = text.slice(0, LIMITS.titleChars - 1).trim() + "…";
  return text;
}

// Small persisted-history preview in Clay's format.
function previewBuilder() {
  var history = [];
  return {
    history: history,
    full: function () { return history.length >= LIMITS.previewEntries; },
    user: function (text) {
      text = cleanText(text, LIMITS.previewChars);
      if (text && history.length < LIMITS.previewEntries) history.push({ type: "user_message", text: text });
    },
    assistant: function (text) {
      text = cleanText(text, LIMITS.previewChars);
      if (text && history.length < LIMITS.previewEntries) history.push({ type: "delta", text: text });
    },
    firstUser: function () {
      for (var i = 0; i < history.length; i++) if (history[i].type === "user_message") return history[i].text;
      return "";
    },
  };
}

function excluded(options, id) {
  var known = options && options.known;
  var deleted = options && options.deleted;
  if (known && typeof known.has === "function" && known.has(id)) return true;
  if (deleted && typeof deleted.has === "function" && deleted.has(id)) return true;
  return false;
}

// Final shape, ordering and bound shared by every provider.
function finish(sessions) {
  var seen = {};
  var result = [];
  for (var i = 0; i < sessions.length; i++) {
    var s = sessions[i];
    if (!s || typeof s.id !== "string" || !s.id || seen[s.id]) continue;
    if (typeof s.createdAt !== "number" || typeof s.lastActivity !== "number") continue;
    seen[s.id] = true;
    var item = { id: s.id, title: s.title || "", createdAt: s.createdAt, lastActivity: s.lastActivity };
    if (Array.isArray(s.history) && s.history.length) item.history = s.history;
    result.push(item);
  }
  result.sort(function (a, b) { return b.lastActivity - a.lastActivity; });
  return result.slice(0, LIMITS.sessions);
}

// node:sqlite ignores the readOnly option before Node 22.12 and 23.1, which
// would open the database writable.
function sqliteReadOnlySupported(version) {
  var match = /^v?(\d+)\.(\d+)\./.exec(version || "");
  if (!match) return false;
  var major = Number(match[1]);
  var minor = Number(match[2]);
  if (major === 22) return minor >= 12;
  if (major === 23) return minor >= 1;
  return major >= 24;
}

// Optional node:sqlite. Returns null when unavailable or not read-only safe.
function openSqlite(file) {
  if (!sqliteReadOnlySupported(process.versions.node)) return null;
  if (!regularFile(file)) return null;
  var sqlite;
  try { sqlite = require("node:sqlite"); } catch (error) { return null; }
  if (!sqlite || typeof sqlite.DatabaseSync !== "function") return null;
  try {
    var db = new sqlite.DatabaseSync(file, { readOnly: true });
    try { db.exec("PRAGMA query_only = 1"); } catch (error) {}
    return db;
  } catch (error) { return null; }
}

module.exports = {
  LIMITS: LIMITS,
  aborted: aborted,
  abortError: abortError,
  checkAbort: checkAbort,
  normalCwd: normalCwd,
  sameCwd: sameCwd,
  homeOf: homeOf,
  envOf: envOf,
  lstat: lstat,
  isDir: isDir,
  regularFile: regularFile,
  safeDir: safeDir,
  listDir: listDir,
  readJson: readJson,
  readJsonLines: readJsonLines,
  readJsonTail: readJsonTail,
  epochMs: epochMs,
  cleanText: cleanText,
  cleanTitle: cleanTitle,
  previewBuilder: previewBuilder,
  excluded: excluded,
  finish: finish,
  openSqlite: openSqlite,
  sqliteReadOnlySupported: sqliteReadOnlySupported,
};
