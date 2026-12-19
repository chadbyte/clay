var test = require('node:test');
var assert = require('node:assert/strict');

test('arithmetic uses exact values symmetrically without hiding invalid children', async function () {
  var api = await import('../lib/public/modules/answer-expression.js');
  var small = 'sqrt(2)^2-2+0.0000000000000001';
  [
    ['10^16+1-10^16', 1],
    ['10000000000000000+1-10000000000000000', 1],
    ['(10^16+1-10^16)/(10^16+1-10^16)', 1],
    ['(' + small + ')/0.0000000000000001', 1],
    ['(' + small + ')/(' + small + ')', 1],
    ['(10^16+1-10^16)^2', 1],
    ['sqrt(2)^2-2', 0],
    ['-(10^16+1-10^16)', -1]
  ].forEach(function (pair) {
    assert.equal(api.evaluate(pair[0], {}), pair[1], pair[0]);
  });
  var fn = api.compile('(sqrt(k)^2-k+d)/d');
  assert.equal(fn({k:2, d:1e-16}), 1);
  assert.equal(fn({k:3, d:1e-16}), 1);
  ['0*(1/0)', '(1/0)-(1/0)', 'sqrt(-1)^2', 'log(0)-log(0)', 'exp(1000)*0'].forEach(function (source) {
    assert.throws(function () { api.evaluate(source, {}); }, undefined, source);
  });
});

test('domain boundaries refuse unresolved cancellation and retain exact zeros and small values', async function () {
  var api = await import('../lib/public/modules/answer-expression.js');
  ['log(log(exp(0.1))-0.1)', 'sqrt(log(exp(0.1))-0.1)',
    '(log(exp(0.1))-0.1)^0.5', 'log(abs(exp(log(3))-3))',
    'sqrt(-(exp(log(3))-3))', '(-1)^2.0000000000000001'].forEach(function (source) {
    assert.throws(function () { api.evaluate(source, {}); }, undefined, source);
  });
  assert.equal(api.evaluate('sqrt(sqrt(2)^2-2)', {}), 0);
  assert.equal(api.evaluate('(sqrt(2)^2-2)^0.5', {}), 0);
  assert.equal(api.evaluate('sqrt(0.0000000000000001)', {}), 1e-8);
  assert.equal(api.evaluate('log(0.0000000000000001)', {}), Math.log(1e-16));
  assert.ok(Number.isFinite(api.evaluate('log(log(exp(0.1))-0.1+0.00000001)', {})));
  assert.equal(api.evaluate('sqrt(exp(log(3))-exp(log(3)))', {}), 0);
});

test('equation replay and worker curves share normalised arithmetic', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var pass = 0; pass < 2; pass++) {
    await page.evaluate(async function () {
      var main = document.querySelector('main');
      main.replaceChildren();
      main.className = 'msg-assistant';
      ['(10^16+1-10^16)/(10^16+1-10^16)', 'log(log(exp(0.1))-0.1)'].forEach(function (expression) {
        var pre = document.createElement('pre');
        var code = document.createElement('code');
        code.className = 'language-clay-equation';
        code.textContent = JSON.stringify({expression:expression});
        pre.append(code);
        main.append(pre);
      });
      (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
    });
    await page.waitForFunction(function () {
      return document.querySelectorAll('main .answer-content output').length === 1 &&
        document.querySelectorAll('main pre[data-answer="unavailable"]').length === 1;
    });
    assert.match(await page.locator('main .answer-content output').innerText(), / = 1$/);
  }
  var readings = await page.evaluate(async function () {
    var root = document.createElement('div');
    document.querySelector('main').append(root);
    await (await import('/modules/answer-plot.js')).render(root, JSON.stringify({
      kind:'function', title:'Exact curve', expression:'x+(sqrt(k)^2-k+d)/d',
      parameters:{k:2, d:0.0000000000000001}, min:0, max:1
    }));
    return Array.from(root.querySelectorAll('details tbody tr'), function (row) {
      return Array.from(row.children, function (cell) { return Number(cell.textContent); });
    });
  });
  assert.deepEqual(readings[0], [0, 1]);
  assert.deepEqual(readings[4], [0.5, 1.5]);
  assert.deepEqual(readings[8], [1, 2]);
});
