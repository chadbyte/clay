// The existing imported terminal format. Product session creation/deletion
// remains in the host; these are provider file/grammar projections only.
var fs = require("fs"), path = require("path");
var hygiene = require("./claude-transcript-hygiene");
function directory(home, cwd) { return path.join(home, ".claude", "projects", require("../utils").encodeCwd(cwd)); }
  function readHead(filePath) {
    var MAX_READ = 64 * 1024;
    try {
      var stat = fs.statSync(filePath);
      var fd = fs.openSync(filePath, "r");
      var bytesToRead = Math.min(stat.size, MAX_READ);
      var buf = Buffer.alloc(bytesToRead);
      fs.readSync(fd, buf, 0, bytesToRead, 0);
      fs.closeSync(fd);
      var lines = buf.toString("utf8").split("\n");
      var events = [];
      for (var i = 0; i < lines.length; i++) {
        if (!lines[i]) continue;
        try {
          var event = JSON.parse(lines[i]);
          if (event && typeof event === "object") events.push(event);
        } catch (e) {}
      }
      return events;
    } catch (e) {
      return null;
    }
  }

function metadata(events, fp) {
  var seenUser = false;
  var firstPrompt = "";
  var createdAtIso = null;
  var custom = "";
  var generated = "";
  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    if (ev.type === "custom-title" && typeof ev.customTitle === "string") custom = ev.customTitle.trim();
    if (ev.type === "ai-title" && typeof ev.aiTitle === "string") generated = ev.aiTitle.trim();
    if (ev.type !== "user" || !ev.message || ev.message.role !== "user") continue;
    if (!seenUser) createdAtIso = ev.timestamp;
    seenUser = true;
    if (!firstPrompt && !ev.isMeta) firstPrompt = promptTitle(hygiene.extractClaudeUserText(ev));
  }
  if (!seenUser || hygiene.isClaudeWarmupTranscript(events)) return null;

  var title = (custom || generated || firstPrompt || "Imported CLI session").replace(/\s+/g, " ");
  if (title.length > 60) title = title.slice(0, 57) + "...";

  var createdAt = Date.now();
  if (createdAtIso) {
    var timestamp = Date.parse(createdAtIso);
    if (!isNaN(timestamp)) createdAt = timestamp;
  }
  var lastActivity = createdAt;
  try { lastActivity = fs.statSync(fp).mtimeMs; } catch (e) {}
  return { title: title, createdAt: createdAt, lastActivity: lastActivity };
}

function promptTitle(text) {
  var value = text.trim();
  if (/^<local-command-(caveat|stdout|stderr)>/.test(value)) return "";
  if (!/^<command-(name|message|args)>/.test(value)) return value;
  var name = value.match(/<command-name>([^<]*)<\/command-name>/);
  var args = value.match(/<command-args>([\s\S]*?)<\/command-args>/);
  if (!name || !name[1].trim()) return "";
  return (name[1].trim() + " " + (args ? args[1] : "")).trim();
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
  var filename = path.join(dir, session.cliSessionId + ".jsonl"), events = readHead(filename);
  return !fs.existsSync(filename) && (!session.history || session.history.length === 0) || events && hygiene.isClaudeWarmupTranscript(events);
}
module.exports = { candidates: candidates, obsolete: obsolete, directory: directory, readHead: readHead, metadata: metadata, isWarmup: hygiene.isClaudeWarmupTranscript };
