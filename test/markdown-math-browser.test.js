var test = require('node:test');
var assert = require('node:assert/strict');
var childProcess = require('node:child_process');
var once = require('node:events').once;
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var chromium = require('playwright').chromium;

test('chat renders streamed and replayed maths with KaTeX and preserves literal text', { timeout: 60000 }, async function (t) {
  var home = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-markdown-math-'));
  var child, browser;
  t.after(async function () {
    try {
      if (browser) await browser.close();
    } finally {
      if (child && child.pid && child.exitCode === null && child.signalCode === null) {
        var exited = once(child, 'exit');
        child.kill('SIGTERM');
        var deadline = setTimeout(function () { child.kill('SIGKILL'); }, 3000);
        try { await exited; } finally { clearTimeout(deadline); }
      }
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
  child = childProcess.fork(path.join(__dirname, 'fixtures/pane-reuse-server.cjs'), [], {
    env: Object.assign({}, process.env, {
      HOME: home, USERPROFILE: home, TMPDIR: home, TMP: home, TEMP: home,
      SUDO_USER: '', SUDO_HOME: '', CLAY_PANE_BENCH: '', CLAY_PANE_HIDE_BENCHMARK: '1',
    }),
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  var diagnostics = '';
  child.stdout.resume();
  child.stderr.setEncoding('utf8').on('data', function (text) { diagnostics = (diagnostics + text).slice(-3000); });
  var info = await new Promise(function (resolve, reject) {
    child.once('message', resolve);
    child.once('error', reject);
    child.once('exit', function (code, signal) {
      reject(new Error('Chat fixture exited before listening (' + (signal || code) + ')\n' + diagnostics));
    });
  });

  browser = await chromium.launch();
  var page = await browser.newPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  var base = 'http://127.0.0.1:' + info.port;
  var errors = [];
  var katexAssetsByFrame = new WeakMap();
  var blockKatex = false;
  var katexScript = base + '/vendor/katex/katex.min.js';
  var katexStyle = base + '/vendor/katex/katex.min.css';
  page.on('pageerror', function (error) { errors.push(error.message); });
  await page.route('**/*', function (route) {
    var request = route.request();
    var url = new URL(request.url());
    if (url.origin === base) {
      if (url.pathname === '/api/github-stars') return route.fulfill({ json: { stars: null } });
      var katexPath = url.pathname.indexOf('/vendor/katex/');
      if (katexPath >= 0) {
        var assetPath = url.pathname.slice(katexPath);
        if (assetPath === '/vendor/katex/katex.min.css' || assetPath === '/vendor/katex/katex.min.js') {
          var frame = request.frame();
          var assets = katexAssetsByFrame.get(frame) || [];
          assets.push(base + assetPath);
          katexAssetsByFrame.set(frame, assets);
          if (blockKatex && assetPath.endsWith('.js')) return route.abort();
        }
      }
      return route.continue();
    }
    if (url.origin === 'https://cdn.jsdelivr.net' && request.method() === 'GET' && !url.pathname.includes('/katex@')) return route.continue();
    return route.abort();
  });
  await require('./fixtures/source-module-runtime.cjs').install(page);
  await page.goto(base + '/fixture/login');
  var state = await page.request.get(base + '/fixture/state');
  assert.ok(state.ok());
  var id = (await state.json()).standaloneId;
  var session = page.locator('.session-item[data-session-id="' + id + '"]').first();
  var frameSelector = '#split-host iframe[data-session-id="' + id + '"]';
  var pane = page.frameLocator(frameSelector);
  var answer = pane.locator('.msg-assistant').filter({ hasText: 'Math regression' });
  var prose = answer.locator('.md-content');
  var inline = prose.locator('p').filter({ hasText: 'Math regression' });
  var display = prose.locator('.katex-display');
  async function openTranscript() {
    await session.waitFor();
    if (!await page.locator(frameSelector).isVisible()) await session.click();
    await pane.getByText('EXACT_TRANSCRIPT_' + id, { exact: false }).waitFor();
  }
  async function emit(text, kind) {
    var query = new URLSearchParams({ id: String(id), text: text, kind: kind });
    assert.ok((await page.request.post(base + '/fixture/live?' + query)).ok());
  }

  function paneAssets(frame) {
    return (katexAssetsByFrame.get(frame) || []).slice().sort();
  }

  await openTranscript();
  var marker = await pane.getByText('EXACT_TRANSCRIPT_' + id, { exact: false }).elementHandle();
  var sessionFrame = await marker.ownerFrame();
  await marker.dispose();
  assert.ok(sessionFrame && sessionFrame !== page.mainFrame(), 'the transcript belongs to the session iframe');
  assert.deepEqual(paneAssets(sessionFrame), [], 'opening the session pane does not request KaTeX');
  await emit('Math regression: $x^', 'delta');
  await prose.getByText('Math regression: $x^', { exact: true }).waitFor();
  assert.equal(await prose.locator('.katex').count(), 0, 'an unfinished inline formula stays readable');
  assert.deepEqual(paneAssets(sessionFrame), [], 'unfinished TeX does not request KaTeX in the session pane');

  await emit('2+y^2$ continues.\n\n$$\n\\frac{1}', 'delta');
  await inline.locator('.katex .katex-html').waitFor();
  assert.deepEqual(paneAssets(sessionFrame), [katexStyle, katexScript],
    'the first complete formula loads the pinned stylesheet and script once in the session pane');
  await prose.getByText(/\\frac\{1\}/).waitFor();
  assert.equal(await display.count(), 0, 'an unfinished display formula stays readable');
  await emit('{3}\n$$\n\n', 'delta');
  await display.locator('.katex .katex-html').waitFor();

  var codeInline = '$q^2$';
  var codeBlock = '$$\\frac{7}{11}$$';
  var prices = 'Prices are $12.50 and $7.25.';
  await emit(prices + '\n\nSample `' + codeInline + '`.\n\n```text\n' + codeBlock +
    '\n```\n\n```clay-equation\n{"expression":"2^(1+2)"}\n```\n\nMath turn complete.', 'turn');

  async function assertRendered() {
    await prose.getByText('Math turn complete.', { exact: true }).waitFor();
    await pane.locator('.msg-assistant[data-copy-bound="true"]').filter({ hasText: 'Math regression' }).waitFor();
    await display.locator('.katex .katex-html').waitFor();
    assert.equal(await inline.locator('.katex .katex-html').count(), 1);
    var equation = prose.locator('.answer-content');
    await equation.locator('.katex-html').waitFor();
    var rendered = equation.locator('.katex-html');
    assert.equal((await rendered.textContent()).replace(/[\s\u200b]/g, ''), '2(1+2)=8');
    assert.equal((await rendered.locator('.msupsub').textContent()).replace(/[\s\u200b]/g, ''), '(1+2)');
    assert.equal(await equation.locator('output').isVisible(), false);
    assert.equal(await prose.locator('.katex').count(), 3);
    assert.equal(await display.evaluate(function (element) { return getComputedStyle(element).display; }), 'block');
    var priceLine = prose.locator('p').filter({ hasText: 'Prices are' });
    assert.equal(await priceLine.textContent(), prices);
    assert.equal(await prose.locator('p code').textContent(), codeInline);
    assert.equal((await prose.locator('pre code').first().textContent()).trim(), codeBlock);
  }
  await assertRendered();
  assert.deepEqual(paneAssets(sessionFrame), [katexStyle, katexScript],
    'completing the turn reuses the session pane assets');
  await page.reload();
  await openTranscript();
  await assertRendered();

  await inline.evaluate(function (element) {
    var formula = document.createElement('span');
    formula.className = 'clay-math';
    formula.textContent = '$\\ce{2H2 + O2 -> 2H2O}$';
    element.appendChild(formula);
    return import('/modules/markdown-math.js').then(function (math) { math.renderChatMath(element); });
  });
  await inline.locator('.katex .katex-html').nth(1).waitFor();
  assert.equal(await pane.locator('script[src$="/contrib/mhchem.min.js"]').count(), 1);

  blockKatex = true;
  await page.reload();
  await openTranscript();
  await prose.getByText('Math turn complete.', { exact: true }).waitFor();
  var fallbackScript = pane.locator('script[src$="/vendor/katex/katex.min.js"]');
  await fallbackScript.waitFor({ state: 'attached' });
  assert.equal(await fallbackScript.evaluate(function (element) {
    return typeof element.ownerDocument.defaultView.katex;
  }), 'undefined');
  assert.equal(await prose.locator('.katex').count(), 0);
  await prose.locator('.answer-content output').waitFor();
  assert.equal(await prose.locator('.answer-content output').innerText(), '2^(1+2) = 8');
  var fallback = await prose.innerText();
  assert.ok(fallback.includes('x^2+y^2'), 'inline TeX remains readable when KaTeX fails to load');
  assert.ok(fallback.includes('\\frac{1}{3}'), 'display TeX remains readable when KaTeX fails to load');
  assert.deepEqual(errors, []);
});
