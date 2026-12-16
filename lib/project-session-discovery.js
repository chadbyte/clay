var fs = require('node:fs');
var path = require('node:path');
var discovery = require('./yoke/session-discovery');
var registry = require('./yoke/vendor-registry').VENDOR_REGISTRY;

function attach(ctx) {
  var sources = ctx.discovery || discovery;
  var running = new Map(), destroyed = false;
  var home = ctx.home || require('./config').REAL_HOME;
  var env = process.env;
  // macOS, for example, can report a home under /var via /private/var.
  // Canonicalise the trusted home only. Keep rejecting links beneath it.
  try {
    var resolved = fs.realpathSync(home);
    if (resolved !== home) {
      env = Object.assign({}, env);
      Object.keys(env).forEach(function (key) {
        if (env[key].startsWith(home + path.sep)) env[key] = resolved + env[key].slice(home.length);
      });
      home = resolved;
    }
  } catch (error) { home = null; }
  function scope() {
    if (!home || destroyed || ctx.isMate || ctx.osUsers || !ctx.clients.size || ctx.sm.sessionLoadUncertain()) return null;
    var owner = null;
    if (ctx.users.isMultiUser()) {
      var all = ctx.users.getAllUsers();
      if (all.length !== 1 || all[0].id !== ctx.owner() || all[0].role !== 'admin') return null;
      owner = all[0].id;
      if (ctx.canAccess && !ctx.canAccess(owner, ctx.slug)) return null;
    }
    for (var ws of ctx.clients) {
      if (ws.readyState !== 1 || ws._clayContextual || owner && (!ws._clayUser || ws._clayUser.id !== owner)) continue;
      var stat = fs.statSync(ctx.cwd);
      if (stat.isDirectory()) return { owner: owner, dev: stat.dev, ino: stat.ino };
    }
    return null;
  }
  function current() {
    try { return scope(); } catch (error) { return null; }
  }
  function start(vendor, principal) {
    var adapter = ctx.adapters[vendor];
    var controller = new AbortController(), timer, due = 0, busy = false, dirty = false;
    var base = { cache: new Map(), home: home, cwd: ctx.cwd, env: env, adapter: adapter, signal: controller.signal };
    var period = ctx.interval || (registry[vendor].sessionDiscovery === 'msp' ? 60000 : 15000);
    function valid() {
      var live = current();
      return !controller.signal.aborted && live && principal.owner === live.owner &&
        principal.dev === live.dev && principal.ino === live.ino && adapter === ctx.adapters[vendor];
    }
    function schedule(ms) {
      if (controller.signal.aborted) return;
      var next = Date.now() + ms;
      if (due && due <= next) return;
      due = next;
      clearTimeout(timer);
      timer = setTimeout(scan, ms);
      timer.unref();
    }
    async function scan() {
      due = 0;
      if (busy) { dirty = true; return; }
      if (!valid()) { stop(); return; }
      busy = true;
      var attempt = new AbortController();
      function abort() { attempt.abort(); }
      controller.signal.addEventListener('abort', abort, { once: true });
      var timeout = setTimeout(abort, 12000);
      timeout.unref();
      try {
        var options = Object.assign({}, base, ctx.sm.discoveryState(vendor), { signal: attempt.signal });
        var rows = await Promise.race([
          sources.listSessions(vendor, options),
          new Promise(function (resolve) {
            attempt.signal.addEventListener('abort', function () { resolve([]); }, { once: true });
          }),
        ]);
        if (!attempt.signal.aborted && valid() && rows.length) ctx.sm.adoptDiscovered(vendor, rows, principal.owner);
      } catch (error) {
        // A missing or offline provider must not interrupt the others.
      } finally {
        clearTimeout(timeout);
        controller.signal.removeEventListener('abort', abort);
        busy = false;
        schedule(dirty ? 350 : period);
        dirty = false;
      }
    }
    function stop() {
      if (controller.signal.aborted) return;
      controller.abort();
      clearTimeout(timer);
      running.delete(vendor);
      unwatch();
    }
    var unwatch = sources.watchSessions(vendor, base, function () { schedule(350); });
    running.set(vendor, stop);
    schedule(0);
  }
  function sync() {
    var principal = current();
    if (!principal) { running.forEach(function (stop) { stop(); }); return; }
    Object.keys(registry).forEach(function (vendor) {
      if (!running.has(vendor) && (ctx.adapters[vendor] || discovery.tracksWithoutAdapter(vendor))) {
        start(vendor, principal);
      }
    });
  }
  function destroy() { destroyed = true; sync(); }
  return { sync: sync, destroy: destroy };
}

module.exports = { attach: attach };
