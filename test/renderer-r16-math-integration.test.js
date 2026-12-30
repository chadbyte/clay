var test = require('node:test');
var assert = require('node:assert/strict');

test('large powers retain integer parity or refuse unresolved precision', async function () {
  var evaluate = (await import('../lib/public/modules/answer-expression.js')).evaluate;
  assert.throws(function () { evaluate('1/(1+(-1)^(10^16+1))'); });
  assert.equal(evaluate('(-1)^(10^16+1)'), -1);
  assert.equal(evaluate('(-1)^(-10^16-1)'), -1);
  assert.equal(evaluate('(-1)^abs(10^16+1)'), -1);
  assert.equal(evaluate('(-1)^sqrt((10^16+1)^2)'), -1);
  assert.throws(function () { evaluate('(-1)^(10^16+1/2)'); });
  assert.equal(evaluate('(-1)^(10^16+2)'), 1);
  assert.equal(evaluate('1/(1+(-1)^(10^16+2))'), 0.5);
  assert.equal(evaluate('cos(pi*10^16)'), 1);
});

test('powers and logarithms refuse amplified lost offsets including nested and variable cases', async function () {
  var api = await import('../lib/public/modules/answer-expression.js');
  ['(1+1/10^16)^(10^16)', '10^16*log(1+1/10^16)',
    '(1-1/10^16)^(10^16)', '(1+1/10^15)^(10^15)',
    '10^16*log(abs(1+1/10^16))', '10^16*log(exp(1/10^16))',
    '0*log(1+1/10^16)', '10^100*log(1+1/10^100)',
    '(1+1/10^100)^(10^100)', '(1+sin(1/10^16))^(10^16)'].forEach(function (source) {
    assert.throws(function () { api.evaluate(source); }, undefined, source);
  });
  assert.throws(function () { api.compile('(1+a)^b')({a:1e-16,b:1e16}); });
  assert.throws(function () { api.compile('b*log(1+a)')({a:1e-16,b:1e16}); });
  ['(1+1/1000)^1000','log(1+1/1000)','log(0.0000000000000001)','sqrt(0.0000000000000001)',
    '2^10','(-2)^3','log(1)','log(exp(0))','(1+0.0000000000000001)^2'].forEach(function (source) {
    assert.ok(Number.isFinite(api.evaluate(source)), source);
  });
});

test('unsafe equation histories keep their original sources', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var pass = 0; pass < 2; pass++) {
    await page.evaluate(async function () {
      var main = document.querySelector('main');
      main.className = 'msg-assistant';
      main.replaceChildren();
      ['1/(1+(-1)^(10^16+1))','(1+1/10^16)^(10^16)','10^16*log(1+1/10^16)'].forEach(function (expression) {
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
      return document.querySelectorAll('pre[data-answer="unavailable"]').length === 3;
    }, null, {timeout:5000});
    assert.equal(await page.locator('main svg').count(), 0);
  }
});
