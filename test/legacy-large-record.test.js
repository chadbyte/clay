var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var legacy = require("../lib/yoke/legacy-sessions");

test("adoption reads complete large records without scanning the entire conversation", function (t) {
  var dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "clay-large-"));
  t.after(function () { fs.rmSync(dir, { recursive: true, force: true }); });
  var file = path.join(dir, "large.jsonl");
  var content = [{ type: "image", source: { data: "A".repeat(180000) } }, { type: "text", text: "Review café" }];
  var prompt = JSON.stringify({ type: "user", message: { role: "user", content: content } });
  fs.writeFileSync(file, prompt);
  assert.equal(legacy.candidates(dir, new Set(), new Set())[0].title, "Review café");
  assert.equal(legacy.candidates(dir, new Set(["large"]), new Set()).length, 0);
  assert.equal(legacy.candidates(dir, new Set(), new Set(["large"])).length, 0);
  var prefix = JSON.stringify({ type: "summary", text: "x".repeat(90000) });
  fs.writeFileSync(file, prefix + "\ninvalid\n" + prompt + "\n" + prefix + "\n");
  assert.deepEqual(legacy.readHead(file).map(function (event) { return event.type; }), ["user"]);
  fs.writeFileSync(file, prompt.slice(0, -2));
  assert.deepEqual(legacy.candidates(dir, new Set(), new Set()), []);
  fs.writeFileSync(file, '{"type":"user","message":{"role":"user","content":"hi"}}\n');
  assert.deepEqual(legacy.candidates(dir, new Set(), new Set()), []);
});
