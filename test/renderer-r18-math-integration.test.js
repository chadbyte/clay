var test = require('node:test');
var assert = require('node:assert/strict');
var unsafe = [
  '10^-325*10^300*10^25',
  'exp(-750)*exp(700)*exp(50)',
  '(10^-300/10^25)*10^300*10^25',
  '(10^-200*10^-200)*10^200*10^200',
  'exp(-750)',
  '0*exp(-750)',
  'exp(-750)-exp(-750)',
  'exp(-744)*exp(700)*exp(44)',
  'exp(-740)'
];

test('underflow never becomes a confident zero or hides behind later arithmetic', async function () {
  var api = await import('../lib/public/modules/answer-expression.js');
  unsafe.forEach(function (source) {
    assert.throws(function () { api.evaluate(source); }, undefined, source);
  });
  assert.throws(function () { api.compile('a/b')({ a: 1e-300, b: 1e25 }); });
  assert.throws(function () { api.compile('a*b')({ a: 1e-200, b: 1e-200 }); });
  var domain = await import('../lib/public/modules/answer-exact-domain.js');
  assert.throws(function () { domain.exactNumber(domain.literal('1e-325')); });
});

test('representable subnormal values and genuine zeros survive', async function () {
  var api = await import('../lib/public/modules/answer-expression.js');
  var domain = await import('../lib/public/modules/answer-exact-domain.js');
  [1e-308, 1e-310, 1e-320, Number.MIN_VALUE].forEach(function (value) {
    assert.equal(api.evaluate('a', { a: value }), value);
    assert.equal(domain.exactNumber(domain.literal(value)), value);
  });
  assert.equal(api.evaluate('10^-310'), 1e-310);
  assert.equal(api.evaluate('10^-300/10^10'), 1e-310);
  assert.equal(api.evaluate('a/a', { a: 1e-310 }), 1);
  assert.equal(api.evaluate('exp(-700)'), Math.exp(-700));
  assert.equal(api.evaluate('10^-323*10^300*10^23'), 1);
  assert.equal(api.evaluate('10^-320*10^300*10^20'), 1);
  ['0', '0/10^300', '0*10^-300', 'exp(0)-1', 'a-a', '0^3'].forEach(function (source) {
    assert.equal(api.evaluate(source, { a: Number.MIN_VALUE }), 0, source);
  });
});

test('underflow equation histories retain sources beside a valid sibling', async function (t) {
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
      sources.concat(['0']).forEach(function (expression) {
        var pre = document.createElement('pre');
        var code = document.createElement('code');
        code.className = 'language-clay-equation';
        code.textContent = JSON.stringify({ expression: expression });
        pre.append(code);
        main.append(pre);
      });
      (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
    }, unsafe.slice(0, 3));
    await page.waitForFunction(function () {
      return document.querySelectorAll('pre[data-answer="unavailable"]').length === 3 &&
        document.querySelectorAll('.answer-content output').length === 1;
    }, null, { timeout: 5000 });
    assert.match(await page.locator('.answer-content output').textContent(), / = 0$/);
  }
});
