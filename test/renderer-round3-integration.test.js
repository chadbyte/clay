var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function preview(t) {
  var app = await fixture.start(0, { auth: true, mate: true });
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(async function () {
    var api = await import('/modules/answer-renderers.js');
    window.showPreview = function (language, spec) {
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      row.innerHTML = '<pre><code></code></pre>';
      var code = row.querySelector('code');
      code.className = 'language-clay-' + language;
      code.textContent = JSON.stringify(spec);
      document.querySelector('main').replaceChildren(row);
      api.renderAnswerBlocks(row);
    };
  });
  return page;
}

async function show(page, language, spec) {
  await page.evaluate(function (args) { window.showPreview(args[0], args[1]); }, [language, spec]);
  var result = page.locator('main .answer-content, main pre[data-answer=unavailable]').first();
  await result.waitFor({state:'attached'});
  return await result.getAttribute('data-answer') !== 'unavailable';
}

test('equations distinguish exact cancellations and nested turns from nearby angles', async function (t) {
  var page = await preview(t);
  var invalid = ['1/sin(pi+e-e)', '1/sin(pi*sqrt(2)/sqrt(2))', '1/sin(pi+1-1)', '1/sin(pi*cos(0))', 'tan((pi+3)/2-1.5)',
    '1/cos(pi*sin(pi/2)/2)', '1/sin(2*(pi-0.3)+0.6)', '1/sin(pi^2+pi-pi^2)',
    '1/sin(pi*cos(pi-pi))', '1/sin(pi+0.1+0.2-0.3)'];
  var valid = ['1/sin(pi+1-0.9999999999999999)', '1/sin(pi*cos(0)+0.000000000001)',
    'tan((pi+3)/2-1.500000000001)', '1/sin(pi+1-pi)', '1/cos(pi*sin(0))'];
  var failed = [];
  for (var formula of invalid.concat(valid)) {
    var rendered = await show(page, 'equation', {expression:formula});
    if (rendered !== valid.includes(formula)) failed.push(formula);
  }
  assert.deepEqual(failed, []);
});

test('linked variables preserve exact angle offsets and their signs near poles', async function () {
  var evaluate = (await import('../lib/public/modules/answer-expression.js')).evaluate;
  assert.throws(function () { evaluate('1/sin(pi+k-k)', {k:0.75}); });
  assert.ok(evaluate('sin(pi*1.0000000000000001)') < 0);
  assert.ok(evaluate('sin(pi+1-0.9999999999999999)') < 0);
  assert.ok(evaluate('sin(pi-1+0.9999999999999999)') > 0);
});
