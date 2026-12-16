var fs = require("fs");
var hygiene = require("./claude-transcript-hygiene");

function unchanged(before, after) {
  return before.dev === after.dev && before.ino === after.ino &&
    before.size === after.size && before.mtimeMs === after.mtimeMs &&
    before.ctimeMs === after.ctimeMs;
}

// Capability probes are small. Inspect a whole, unchanged file or leave its
// classification unknown, even when its opening records look like a probe.
function inspect(file, expected) {
  var fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
    var before = fs.fstatSync(fd);
    if (!before.isFile() || !before.size || before.size >= 64 * 1024) return "unknown";
    if (expected && !unchanged(expected, before)) return "unknown";
    var bytes = Buffer.alloc(before.size);
    if (fs.readSync(fd, bytes, 0, bytes.length, 0) !== bytes.length) return "unknown";
    var after = fs.statSync(file);
    if (!unchanged(before, after)) return "unknown";

    var lines = new TextDecoder("utf-8", { fatal: true }).decode(bytes).split("\n");
    var events = [];
    for (var i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      var event = JSON.parse(lines[i]);
      if (!event || typeof event.type !== "string") return "unknown";
      if (event.type === "user" && (!event.message || event.message.role !== "user" ||
          (typeof event.message.content !== "string" && !Array.isArray(event.message.content)))) return "unknown";
      if (event.type === "custom-title" || event.type === "ai-title") return "unknown";
      events.push(event);
    }
    return hygiene.isClaudeWarmupTranscript(events) ? "warmup" : "unknown";
  } catch (error) {
    return fd === undefined && error.code === "ENOENT" ? "missing" : "unknown";
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

module.exports = { inspect: inspect };
