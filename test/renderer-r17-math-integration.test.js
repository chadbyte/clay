var test = require('node:test');
var assert = require('node:assert/strict');

var unresolved = [
  '10^16*(exp(1/10^16)-1)',
  '10^16*(sqrt(1+1/10^16)-1)',
  '10^16*((1+1/10^16)^33-1)',
  'exp(1/10^16)-1',
  '(sqrt(1+1/10^16)-1)/(1/10^16)',
  'abs(exp(1/10^16)-1)',
  'sin(exp(1/10^16)-1)',
  'exp(1/10^16)-1+0.0000000000000001',
  '10^16*(1-exp(-1/10^16))',
  'cos(exp(1/10^16)-1)-1',
  'log(exp(1/10^16)+1)-log(2)'
];

test('unresolved cancellation refuses misleading arithmetic results structurally', async function () {
  var api = await import('../lib/public/modules/answer-expression.js');
  unresolved.forEach(function (source) {
    assert.throws(function () { api.evaluate(source); }, /Unresolved/, source);
  });
  var expression = api.compile('b*(exp(a)-1)');
  assert.throws(function () { expression({ a: 1e-16, b: 1e16 }); }, /Unresolved/);
  assert.ok(Math.abs(expression({ a: 0.01, b: 100 }) - 100 * Math.expm1(0.01)) < 1e-10);
});

test('exact cancellations, ordinary curves and resolvable neighbours remain usable', async function () {
  var evaluate = (await import('../lib/public/modules/answer-expression.js')).evaluate;
  var controls = [
    ['10^16*sin(1/10^16)', 1],
    ['exp(0)-1', 0],
    ['sqrt(2)-sqrt(2)', 0],
    ['exp(0.1)-exp(0.1)', 0],
    ['(10^16+1-10^16)/(10^16+1-10^16)', 1],
    ['sqrt(2)^2-2+0.0000000000000001', 1e-16],
    ['100*(exp(0.01)-1)', 100 * Math.expm1(0.01)],
    ['100*(sqrt(1.01)-1)', 1 / (Math.sqrt(1.01) + 1)],
    ['100*((1.01)^33-1)', 100 * Math.expm1(33 * Math.log1p(0.01))],
    ['sin(x)+cos(x)', Math.sin(0.3) + Math.cos(0.3)],
    ['cos(pi*10^16)', 1],
    ['(sqrt(2)^2-2)^0.5', 0],
    ['(exp(0.00000001)-1)/0.00000001', Math.expm1(1e-8) / 1e-8],
    ['(sqrt(1.00000001)-1)/0.00000001', 1 / (Math.sqrt(1.00000001) + 1)]
  ];
  controls.forEach(function (entry) {
    var value = evaluate(entry[0], { x: 0.3 });
    assert.ok(Math.abs(value - entry[1]) <= Math.max(1e-30, Math.abs(entry[1]) * (entry[0].includes('00000001') ? 1e-7 : 1e-10)), entry[0]);
  });
});

test('equation replay retains source for unresolved cancellation', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var pass = 0; pass < 2; pass++) {
    await page.evaluate(async function (sources) {
      var main = document.querySelector('main');
      main.className = 'msg-assistant';
      main.replaceChildren();
      sources.forEach(function (expression) {
        var pre = document.createElement('pre');
        var code = document.createElement('code');
        code.className = 'language-clay-equation';
        code.textContent = JSON.stringify({ expression: expression });
        pre.append(code);
        main.append(pre);
      });
      (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
    }, unresolved.slice(0, 3));
    await page.waitForFunction(function () {
      return document.querySelectorAll('pre[data-answer="unavailable"]').length === 3;
    }, null, { timeout: 5000 });
    assert.equal(await page.locator('main svg').count(), 0);
    assert.match(await page.locator('main').textContent(), /exp/);
  }
});


test('sampled curves refuse lost residuals and preserve ordinary parameterised data', async function () {
  var api = await import('../lib/public/modules/answer-expression.js');
  var sampleCurve = (await import('../lib/public/modules/answer-sampling.js')).sampleCurve;
  var unsafe = api.compile('b*(exp(x*a)-1)');
  assert.throws(function () {
    sampleCurve(function (x) { return unsafe({ x: x, a: 1e-16, b: 1e16 }); }, 1, 2);
  }, /Unresolved/);
  var smooth = api.compile('b*(exp(x*a)-1)');
  var rows = sampleCurve(function (x) { return smooth({ x: x, a: 0.01, b: 100 }); }, 0, 1);
  rows.forEach(function (row) {
    assert.ok(Math.abs(row.y - 100 * Math.expm1(row.x * 0.01)) < 1e-10);
  });
  assert.equal(rows[0].y, 0);
  assert.equal(rows[rows.length - 1].x, 1);
});
