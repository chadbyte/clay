// The existing imported terminal format. Product session creation/deletion
// remains in the host; these are provider file/grammar projections only.
var fs = require("fs"), path = require("path");
var hygiene = require("./claude-transcript-hygiene");
var warmupFile = require("./claude-warmup-file");
function directory(home, cwd, env) {
  // An explicit mapped account must never inherit the daemon's transcript root.
  if (!env) env = home === require("../config").REAL_HOME ? process.env : {};
  var root = path.resolve(home, env.CLAUDE_CONFIG_DIR || ".claude");
  return path.join(root, "projects", require("../utils").encodeCwd(cwd));
}
// Keep the usual one-chunk scan, extending it for large JSONL records.
// Bound synchronous startup work even for a corrupt file without newlines.
function readHead(filePath) {
  var chunkSize = 64 * 1024;
  var limit = 32 * 1024 * 1024;
  var fd;
  try {
    fd = fs.openSync(filePath, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
    var stat = fs.fstatSync(fd);
    if (!stat.isFile()) return null;
    var size = stat.size;
    var events = [];
    var parts = [];
    var foundUser = false;
    var offset = 0;
    while (offset < Math.min(size, limit) && !foundUser) {
      var chunk = Buffer.allocUnsafe(Math.min(chunkSize, size - offset, limit - offset));
      var count = fs.readSync(fd, chunk, 0, chunk.length, offset);
      if (!count) break;
      offset += count;
      chunk = chunk.subarray(0, count);
      var start = 0;
      while (start < count) {
        var end = chunk.indexOf(10, start);
        if (end === -1 && offset < size) {
          parts.push(chunk.subarray(start));
          break;
        }
        if (end === -1) end = count;
        var line = chunk.subarray(start, end);
        if (parts.length) {
          parts.push(line);
          line = Buffer.concat(parts);
          parts = [];
        }
        start = end + 1;
        if (!line.length) continue;
        try {
          var event = JSON.parse(line.toString("utf8"));
          if (!event || typeof event !== "object") continue;
          // Keep the initial window intact. Beyond it only retain records
          // used by adoption, so metadata-heavy files cannot fill the heap.
          if (offset <= chunkSize || event.type === "user" || event.type === "assistant" ||
              event.type === "custom-title" || event.type === "ai-title") events.push(event);
          if (event.type === "user" && event.message && event.message.role === "user") foundUser = true;
        } catch (error) { /* Skip malformed records and unfinished appends. */ }
      }
    }
    return events;
  } catch (error) {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function metadata(events, fp) {
      var userCount = 0;
      var createdAtIso = null;
      for (var li = 0; li < events.length; li++) {
        var ev = events[li];
        if (ev.type === "user" && ev.message && ev.message.role === "user") {
          if (userCount === 0) createdAtIso = ev.timestamp;
          userCount++;
        }
      }

      if (userCount === 0) return null;
      // Defensive warmup skip (daemon also cleans these)
      if (hygiene.isClaudeWarmupTranscript(events) && warmupFile.inspect(fp) === "warmup") return null;

      var title = require("./claude-import-title").resolveTitle(fp, events);

      var createdAt = Date.now();
      if (createdAtIso) {
        var t = Date.parse(createdAtIso);
        if (!isNaN(t)) createdAt = t;
      }
      var lastActivity = createdAt;
      try { lastActivity = fs.statSync(fp).mtimeMs; } catch (e) {}

return { title: title, createdAt: createdAt, lastActivity: lastActivity };
}
function candidates(dir, known, deleted, cwd) {
  var files;
  try { files = fs.readdirSync(dir); } catch (error) { return []; }
  return files.filter(function(file) { return file.endsWith(".jsonl"); }).flatMap(function(file) {
    var id = file.slice(0, -6);
    if (known.has(id) || deleted.has(id)) return [];
    var filename = path.join(dir, file);
    try {
      var stat = fs.lstatSync(filename);
      if (!stat.isFile() || stat.nlink !== 1 || fs.lstatSync(dir).isSymbolicLink()) return [];
    } catch (error) { return []; }
    var events = readHead(filename);
    if (!events) return [];
    var origin = cwd ? require("./discover-claude").startupOrigin(events, id, cwd) : { verified: false };
    if (!origin) return [];
    var value = events && metadata(events, filename);
    return value ? [Object.assign({ id: id, vendor: "claude", verified: origin.verified }, value)] : [];
  });
}
function obsolete(dir, session, explicitDirectory) {
  var state = warmupFile.inspect(path.join(dir, session.cliSessionId + ".jsonl"));
  // Missing files alone cannot prove a warmup. The configured root can
  // change or be temporarily unavailable between discovery and restart.
  if (state !== "missing") return state === "warmup";
  if (session.title !== "hi" || session.history && session.history.length) return false;
  try { return explicitDirectory && fs.lstatSync(dir).isDirectory(); }
  catch (error) { return false; }
}
module.exports = { candidates: candidates, obsolete: obsolete, directory: directory, readHead: readHead, metadata: metadata, isWarmup: hygiene.isClaudeWarmupTranscript };
