var Worker = require('node:worker_threads').Worker;
var pending = [];
var active = 0;

function drain() {
  while (active < 2 && pending.length) {
    var job = pending.shift();
    if (job.signal.aborted) job.resolve([]);
    else run(job);
  }
}

function run(job) {
  var worker;
  try {
    worker = new Worker(require.resolve('./session-scan-worker'), {
      workerData: job.data, execArgv: [], env: {}, resourceLimits: { maxOldGenerationSizeMb: 64 },
    });
  } catch (error) { job.resolve([]); return; }
  active++;
  function abort() { worker.terminate().catch(function () {}); }
  job.signal.addEventListener('abort', abort, { once: true });
  worker.once('message', job.resolve);
  worker.once('error', function () { job.resolve([]); });
  worker.once('exit', function () {
    job.signal.removeEventListener('abort', abort);
    job.resolve([]);
    active--;
    drain();
  });
}

function scan(vendor, options) {
  return new Promise(function (resolve) {
    var env = {};
    Object.keys(options.env || {}).forEach(function (name) {
      if (/^(?:XDG_DATA_HOME|ANTIGRAVITY_GEMINI_DIR|JETSKI_APP_DATA_DIR|OPENCODE_DB|GROK_HOME|KIRO_HOME|KIMI_CODE_HOME|JUNIE_HOME|QWEN_HOME|QWEN_RUNTIME_DIR)$/.test(name)) env[name] = options.env[name];
    });
    var data = { vendor: vendor, options: {
      cwd: options.cwd, home: options.home, known: options.known, deleted: options.deleted, env: env,
    } };
    pending.push({ data: data, signal: options.signal, resolve: resolve });
    drain();
  });
}

module.exports = { scan: scan };
