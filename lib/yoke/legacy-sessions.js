// The existing imported terminal format. Product session creation/deletion
// remains in the host; these are provider file/grammar projections only.
var fs = require("fs"), path = require("path");
var hygiene = require("./claude-transcript-hygiene");
var warmupFile = require("./claude-warmup-file");
function directory(home, cwd) { return path.join(home, ".claude", "projects", require("../utils").encodeCwd(cwd)); }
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
      var firstUserText = null;
      var createdAtIso = null;
      for (var li = 0; li < events.length; li++) {
        var ev = events[li];
        if (ev.type === "user" && ev.message && ev.message.role === "user") {
          userCount++;
          if (firstUserText == null) {
            var c = ev.message.content;
            if (typeof c === "string") {
              firstUserText = c;
            } else if (Array.isArray(c)) {
              var parts = [];
              for (var ci = 0; ci < c.length; ci++) {
                if (c[ci] && c[ci].type === "text" && typeof c[ci].text === "string") parts.push(c[ci].text);
              }
              firstUserText = parts.join("");
            }
            if (ev.timestamp && !createdAtIso) createdAtIso = ev.timestamp;
          }
        }
      }

      if (userCount === 0) return null;
      // Defensive warmup skip (daemon also cleans these)
      if (hygiene.isClaudeWarmupTranscript(events) && warmupFile.inspect(fp) === "warmup") return null;

      // Title: first user message trimmed/truncated. Fall back to a
      // neutral label so the sidebar entry is identifiable.
      var title = (firstUserText || "").trim().replace(/\s+/g, " ");
      if (title.length > 60) title = title.slice(0, 57) + "...";
      if (!title) title = "Imported CLI session";

      var createdAt = Date.now();
      if (createdAtIso) {
        var t = Date.parse(createdAtIso);
        if (!isNaN(t)) createdAt = t;
      }
      var lastActivity = createdAt;
      try { lastActivity = fs.statSync(fp).mtimeMs; } catch (e) {}

return { title: title, createdAt: createdAt, lastActivity: lastActivity };
}
function candidates(dir, known, deleted) {
  var files;
  try { files = fs.readdirSync(dir); } catch (error) { return []; }
  return files.filter(function(file) { return file.endsWith(".jsonl"); }).flatMap(function(file) {
    var id = file.slice(0, -6);
    if (known.has(id) || deleted.has(id)) return [];
    var filename = path.join(dir, file), events = readHead(filename);
    var value = events && metadata(events, filename);
    return value ? [Object.assign({ id: id, vendor: "claude" }, value)] : [];
  });
}
function obsolete(dir, session) {
  var state = warmupFile.inspect(path.join(dir, session.cliSessionId + ".jsonl"));
  return state === "warmup" || state === "missing" && (!session.history || session.history.length === 0);
}
module.exports = { candidates: candidates, obsolete: obsolete, directory: directory, readHead: readHead, metadata: metadata, isWarmup: hygiene.isClaudeWarmupTranscript };
