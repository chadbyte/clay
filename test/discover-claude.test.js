var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var EventEmitter = require("node:events").EventEmitter;
var home = fs.mkdtempSync(path.join(os.tmpdir(), "clay-claude-test-home-"));
process.env.HOME = process.env.USERPROFILE = home;
process.env.CLAY_HOME = path.join(home, ".clay");
process.env.CLAY_CONFIG = path.join(process.env.CLAY_HOME, "daemon.json");
delete process.env.SUDO_USER;
delete process.env.SUDO_HOME;
test.after(function () { fs.rmSync(home, { recursive: true, force: true }); });

var discover = require("../lib/yoke/discover-claude");

var stamp = "2026-01-05T12:00:00.000Z";
function nativeId(n) { return "00000000-0000-4000-8000-" + String(n).padStart(12, "0"); }

function fixture(t) {
  var home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "clay-discover-claude-")));
  t.after(function () { fs.rmSync(home, { recursive: true, force: true }); });
  var cwd = path.join(home, "work", "a-b");
  var dir = path.join(home, ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"));
  fs.mkdirSync(cwd, { recursive: true });
  fs.mkdirSync(dir, { recursive: true });
  function file(n) { return path.join(dir, nativeId(n) + ".jsonl"); }
  function write(n, events) { fs.writeFileSync(file(n), events.map(JSON.stringify).join("\n") + "\n"); }
  function user(n, content, extra) {
    return Object.assign({ type: "user", entrypoint: "cli", sessionId: nativeId(n), cwd: cwd,
      timestamp: stamp, isSidechain: false, userType: "external", message: { role: "user", content: content } }, extra);
  }
  return { home: home, cwd: cwd, dir: dir, file: file, write: write, user: user,
    options: { home: home, cwd: cwd, env: {}, known: new Set(), deleted: new Set(), adapter: null } };
}

test("Claude lists verified CLI sessions with large first prompts and saved title precedence", async function (t) {
  var f = fixture(t);
  f.write(1, [
    f.user(1, "<local-command-caveat>Bookkeeping</local-command-caveat>"),
    f.user(1, [{ type: "image", source: { data: "a".repeat(180000) } }, { type: "text", text: "Review café" }]),
    { type: "custom-title", customTitle: " Chosen title " },
    { type: "ai-title", aiTitle: "Generated later" },
  ]);
  f.write(2, [f.user(2, "<command-name>/plan</command-name><command-args>check the patch</command-args>")]);
  var listed = await discover.listSessions(f.options);
  assert.deepEqual(listed.map(function (row) { return row.title; }).sort(), ["Chosen title", "/plan check the patch"].sort());
  assert.deepEqual(listed.find(function (row) { return row.id === nativeId(1); }), {
    id: nativeId(1), title: "Chosen title", createdAt: Date.parse(stamp), lastActivity: Math.trunc(fs.statSync(f.file(1)).mtimeMs),
  });
  f.options.known.add(nativeId(1));
  f.options.deleted.add(nativeId(2));
  assert.deepEqual(await discover.listSessions(f.options), []);
});

test("Claude rejects ambiguous origin, wrong cwd, private and agent transcripts and malformed records", async function (t) {
  var f = fixture(t);
  f.write(1, [f.user(1, "actual prompt")]);
  f.write(2, [f.user(2, "same directory slug", { cwd: f.cwd.replace("a-b", "a/b") })]);
  f.write(3, [f.user(3, "provider SDK", { entrypoint: "sdk-ts" })]);
  f.write(4, [f.user(4, "subagent", { isSidechain: true })]);
  f.write(5, [f.user(5, "private session", { visibility: "private" })]);
  f.write(6, [f.user(1, "copied session")]);
  f.write(7, [f.user(7, "unknown source", { entrypoint: undefined })]);
  f.write(8, [f.user(8, "background", { sessionKind: "bg" })]);
  f.write(9, [f.user(9, "channel", { origin: { kind: "channel" }, isMeta: true })]);
  fs.writeFileSync(f.file(10), "{garbled}\n" + JSON.stringify(f.user(10, "later prompt")) + "\n");
  var agentDir = path.join(f.dir, nativeId(1), "subagents");
  fs.mkdirSync(agentDir, { recursive: true });
  fs.writeFileSync(path.join(agentDir, "agent-private.jsonl"), JSON.stringify(f.user(1, "Private agent transcript")) + "\n");
  var linked = path.join(f.home, "foreign.jsonl");
  fs.writeFileSync(linked, JSON.stringify(f.user(11, "linked")) + "\n");
  fs.symlinkSync(linked, f.file(11));
  assert.deepEqual((await discover.listSessions(f.options)).map(function (row) { return row.id; }), [nativeId(1)]);
});

test("Claude does not fabricate a prompt from a bounded incomplete line", async function (t) {
  var f = fixture(t);
  var header = Buffer.from('{"type":"user","message":{"role":"user","content":"');
  var fd = fs.openSync(f.file(1), "w");
  try {
    fs.writeSync(fd, header);
    var end = Buffer.from('\"}}\n' + JSON.stringify(f.user(1, "outside the opening window")) + "\n");
    fs.writeSync(fd, end, 0, end.length, 32 * 1024 * 1024);
  } finally { fs.closeSync(fd); }
  assert.deepEqual(await discover.listSessions(f.options), []);
});

test("Claude skips cached foreign files but retries incomplete and replaced files", async function (t) {
  var f = fixture(t), cache = new Map(), reads = new Map();
  var open = fs.promises.open;
  t.mock.method(fs.promises, "open", function (file) {
    reads.set(file, (reads.get(file) || 0) + 1);
    return open.apply(this, arguments);
  });
  var options = Object.assign({}, f.options, { cache: cache });
  var date = new Date(stamp);
  f.write(1, [f.user(1, "first", { cwd: f.cwd.slice(0, -1) + "c" })]);
  fs.utimesSync(f.file(1), date, date);
  var original = fs.statSync(f.file(1));
  fs.writeFileSync(f.file(2), JSON.stringify(f.user(2, "late write")));
  assert.deepEqual(await discover.listSessions(options), []);
  assert.deepEqual(await discover.listSessions(options), []);
  assert.equal(reads.get(f.file(1)), 1);
  assert.equal(reads.get(f.file(2)), 2);
  assert.equal(cache.has(f.file(2)), false);

  f.write(3, [f.user(1, "first")]);
  fs.utimesSync(f.file(3), date, date);
  fs.renameSync(f.file(3), f.file(1));
  assert.equal(fs.statSync(f.file(1)).mtimeMs, original.mtimeMs);
  assert.equal(fs.statSync(f.file(1)).size, original.size);
  fs.appendFileSync(f.file(2), "\n");
  var listed = await discover.listSessions(options);
  assert.deepEqual(listed.map(function (row) { return row.title; }).sort(), ["first", "late write"]);
  assert.equal(reads.get(f.file(1)), 2);
});

test("Claude waits for a complete first record and rejects symlinked directories and private workspaces", async function (t) {
  var f = fixture(t), record = JSON.stringify(f.user(1, "finished prompt"));
  fs.writeFileSync(f.file(1), record.slice(0, -3));
  assert.deepEqual(await discover.listSessions(f.options), []);
  fs.writeFileSync(f.file(1), record);
  assert.deepEqual(await discover.listSessions(f.options), []);
  fs.appendFileSync(f.file(1), "\n");
  assert.equal((await discover.listSessions(f.options))[0].title, "finished prompt");
  var dirLink = path.join(f.home, "linked-projects");
  fs.symlinkSync(f.dir, dirLink);
  assert.deepEqual(await discover.listSessions(Object.assign({}, f.options, { dir: dirLink })), []);
  assert.equal((await discover.listSessions(Object.assign({}, f.options, { dir: f.dir })))[0].id, nativeId(1));
  var privateCwd = path.join(f.home, ".clay", "mates", "test");
  fs.mkdirSync(privateCwd, { recursive: true });
  f.write(1, [f.user(1, "private work", { cwd: privateCwd })]);
  assert.deepEqual(await discover.listSessions(Object.assign({}, f.options, { cwd: privateCwd, dir: f.dir })), []);
  assert.deepEqual(await discover.listSessions(Object.assign({}, f.options, { signal: AbortSignal.abort() })), []);
});

test("Claude watcher debounces only transcript changes and disposes on abort", async function (t) {
  var f = fixture(t), controller = new AbortController(), notify, ready;
  var watching = new Promise(function (resolve) { ready = resolve; });
  var watcher = new EventEmitter();
  var closes = 0, changes = 0;
  watcher.close = function () { closes++; };
  t.mock.method(fs, "watch", function (dir, watchOptions, callback) {
    assert.equal(dir, f.dir);
    assert.deepEqual(watchOptions, { persistent: false });
    notify = callback;
    ready();
    return watcher;
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  var dispose = discover.watchSessions(Object.assign({}, f.options, { signal: controller.signal }), function () { changes++; });
  t.after(dispose);
  await watching;
  notify("change", "sessions-index.json");
  t.mock.timers.tick(150);
  assert.equal(changes, 0);
  notify("rename", nativeId(1) + ".jsonl");
  t.mock.timers.tick(100);
  notify("change", nativeId(1) + ".jsonl");
  t.mock.timers.tick(149);
  assert.equal(changes, 0);
  t.mock.timers.tick(1);
  assert.equal(changes, 1);
  notify("change", null);
  controller.abort();
  t.mock.timers.tick(150);
  assert.equal(changes, 1);
  assert.equal(closes, 1);
});

test("Claude continues past known entries and incomplete candidates within each scan's limits", async function (t) {
  var f = fixture(t), entriesRead = 0, opened = 0, closed = 0;
  var open = fs.promises.open;
  var options = Object.assign({}, f.options, { cache: new Map() });
  for (var i = 1; i <= 2050; i++) {
    options.known.add(nativeId(i));
    fs.writeFileSync(f.file(i), "");
  }
  for (var i = 2051; i <= 2308; i++) fs.writeFileSync(f.file(i), "{");
  f.write(2309, [f.user(2309, "New session beyond both limits")]);

  // Provide a deterministic directory order while exercising real transcript reads.
  t.mock.method(fs.promises, "opendir", async function (dir) {
    var entries = fs.readdirSync(dir, { withFileTypes: true }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    var index = 0;
    return {
      read: async function () { if (index < entries.length) entriesRead++; return entries[index++] || null; },
      close: async function () { closed++; },
    };
  });
  t.mock.method(fs.promises, "open", function () { opened++; return open.apply(this, arguments); });
  assert.deepEqual(await discover.listSessions(options), []);
  assert.equal(entriesRead, 2048);
  assert.equal(opened, 0);
  options.cache = structuredClone(options.cache);

  assert.deepEqual(await discover.listSessions(options), []);
  assert.equal(entriesRead, 2048 + 2 + 256);
  assert.equal(opened, 256);
  options.cache = structuredClone(options.cache);

  assert.deepEqual((await discover.listSessions(options)).map(function (row) { return row.id; }), [nativeId(2309)]);
  assert.equal(entriesRead, 2309);
  assert.equal(closed, 1, "the scan closes its cursor at the end");
  options.known.add(nativeId(2309));
  f.write(2051, [f.user(2051, "Previously incomplete")]);
  assert.deepEqual(await discover.listSessions(options), []);
  assert.deepEqual((await discover.listSessions(options)).map(function (row) { return row.id; }), [nativeId(2051)]);
  await discover.listSessions(options);
});

test("Claude prioritises cached watch filenames after worker thread transport", async function (t) {
  var Worker = require("node:worker_threads").Worker;
  var f = fixture(t), options = Object.assign({}, f.options, { cache: new Map() });
  var notify;
  var watcher = new EventEmitter();
  watcher.close = function () {};
  var ready = new Promise(function (resolve) {
    t.mock.method(fs, "watch", function (dir, settings, callback) {
      notify = callback;
      resolve();
      return watcher;
    });
  });
  var dispose = discover.watchSessions(options, function () {});
  t.after(dispose);
  await ready;
  f.write(2, [f.user(2, "Watched transcript")]);
  notify("change", nativeId(2) + ".jsonl");
  // A fresh worker receives only the cloned cache. Observe which file it
  // opens first even if directory enumeration would never reach that name.
  var worker = new Worker(`
    var threads = require("node:worker_threads"), fs = require("node:fs");
    var provider = require(threads.workerData.modulePath), open = fs.promises.open;
    var opened = [];
    fs.promises.open = function (file) { opened.push(file); return open.apply(this, arguments); };
    fs.promises.opendir = async function () {
      var read = 0;
      return {
        read: async function () { return read++ < 2048 ? { name: "unrelated", isFile: function () { return true; } } : null; },
        close: async function () {},
      };
    };
    provider.listSessions(threads.workerData.options).then(function (rows) {
      threads.parentPort.postMessage({ rows: rows, opened: opened, cache: threads.workerData.options.cache });
    });
  `, { eval: true, workerData: { modulePath: require.resolve("../lib/yoke/discover-claude"), options: options } });
  t.after(function () { return worker.terminate(); });
  var result = await new Promise(function (resolve, reject) {
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", function (code) { reject(new Error("Discovery worker exited: " + code)); });
  });
  assert.deepEqual(result.rows.map(function (row) { return row.id; }), [nativeId(2)]);
  assert.deepEqual(result.opened, [f.file(2)]);
  assert.ok(result.cache instanceof Map);
  assert.equal(JSON.stringify(Array.from(result.cache)).includes(nativeId(2)), false, "the consumed hint is removed from the returned cache");
});
