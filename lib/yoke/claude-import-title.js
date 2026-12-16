var fs = require("fs");
var hygiene = require("./claude-transcript-hygiene");

var CHUNK_BYTES = 64 * 1024;
var PROMPT_BYTES = 32 * 1024 * 1024;
var TITLE_BYTES = 256 * 1024;

function promptTitle(event) {
  if (event.type !== "user" || !event.message || event.message.role !== "user" || event.isMeta) return "";
  var value = hygiene.extractClaudeUserText(event).trim();
  if (value === "[Request interrupted by user]" || /^<local-command-(caveat|stdout|stderr)>/.test(value)) return "";
  if (!/^<command-(name|message|args)>/.test(value)) return value;
  var name = value.match(/<command-name>([^<]*)<\/command-name>/);
  var args = value.match(/<command-args>([\s\S]*?)<\/command-args>/);
  if (!name || !name[1].trim()) return "";
  return (name[1].trim() + " " + (args ? args[1] : "")).trim();
}

function savedTitle(titles, event) {
  if (event.type === "custom-title" && typeof event.customTitle === "string" && event.customTitle.trim()) {
    titles.custom = event.customTitle.trim();
  }
  if (event.type === "ai-title" && typeof event.aiTitle === "string" && event.aiTitle.trim()) {
    titles.generated = event.aiTitle.trim();
  }
}

function parseLine(line) {
  try {
    var event = JSON.parse(line);
    if (event && typeof event === "object") return event;
  } catch (error) { /* A partial or malformed line cannot supply a title. */ }
  return null;
}

function readSavedTitles(fd, size, titles) {
  // Include one byte before the window so a record exactly on its boundary
  // can be distinguished from the suffix of a record that started earlier.
  var start = Math.max(0, size - TITLE_BYTES);
  var position = Math.max(0, start - 1);
  var buffer = Buffer.allocUnsafe(size - position);
  var count = 0;
  while (count < buffer.length) {
    var read = fs.readSync(fd, buffer, count, buffer.length - count, position + count);
    if (!read) break;
    count += read;
  }
  buffer = buffer.subarray(0, count);
  var end = buffer.length;
  if (count !== size - position) {
    // The file changed while reading. Ignore the final partial record.
    end = buffer.lastIndexOf(10) + 1;
  }
  var first = start ? buffer.indexOf(10) : 0;
  if (first < 0 || first >= end) return;
  var lines = buffer.toString("utf8", start ? first + 1 : first, end).split("\n");
  for (var i = 0; i < lines.length; i++) {
    var event = parseLine(lines[i]);
    if (event) savedTitle(titles, event);
  }
}

function readFirstPrompt(fd, size) {
  var limit = Math.min(size, PROMPT_BYTES);
  var pending = [];
  for (var offset = 0; offset < limit;) {
    var buffer = Buffer.allocUnsafe(Math.min(CHUNK_BYTES, limit - offset));
    var count = fs.readSync(fd, buffer, 0, buffer.length, offset);
    if (!count) break;
    offset += count;
    buffer = buffer.subarray(0, count);
    for (var start = 0; start < count;) {
      var end = buffer.indexOf(10, start);
      if (end === -1 && offset < size) {
        pending.push(buffer.subarray(start));
        break;
      }
      if (end === -1) end = count;
      var line = buffer.subarray(start, end);
      if (pending.length) {
        pending.push(line);
        line = Buffer.concat(pending);
        pending = [];
      }
      start = end + 1;
      if (!line.length) continue;
      var event = parseLine(line.toString("utf8"));
      var prompt = event && promptTitle(event);
      if (prompt) return prompt;
    }
  }
  return "";
}

function resolveTitle(file, openingEvents) {
  var titles = { custom: "", generated: "" };
  var prompt = "";
  for (var i = 0; i < openingEvents.length; i++) {
    savedTitle(titles, openingEvents[i]);
    if (!prompt) prompt = promptTitle(openingEvents[i]);
  }

  var fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
    var stat = fs.fstatSync(fd);
    if (stat.isFile()) {
      readSavedTitles(fd, stat.size, titles);
      if (!titles.custom && !titles.generated && !prompt) prompt = readFirstPrompt(fd, stat.size);
    }
  } catch (error) { /* Use the title evidence already read during import. */ }
  finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  var title = (titles.custom || titles.generated || prompt || "Imported CLI session").replace(/\s+/g, " ");
  return title.length > 60 ? title.slice(0, 57) + "..." : title;
}

module.exports = { resolveTitle: resolveTitle };
