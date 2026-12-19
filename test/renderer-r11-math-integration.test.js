var test = require('node:test');
var assert = require('node:assert/strict');

test('structural singularities reject equivalent and nested denominators', async function () {
  var api = await import('../lib/public/modules/answer-expression.js');
  [
    '1/(tan(pi/4)-1)', '1/(sqrt(2)^2-2)', '1/sin(sin(pi/6)-0.5)',
    '1/(sqrt(2)*sqrt(2)-2)', '1/((2*sqrt(2))^2-8)',
    '1/(cos(pi/3)-0.5)', '1/(tan(-pi/4)+1)',
    '1/(sin(5*pi/6)-0.5)', '1/(sqrt(2)^2+3-5)',
    '1/(sqrt(2)^2-sqrt(2)*sqrt(2))', '1/(sqrt(2)/sqrt(2)-1)',
    '0*(1/(sqrt(2)^2-2))',
    '1/(sqrt(2)^4-4)', '1/(sqrt(2)^-2-0.5)',
    '1/((sqrt(2)+1+sqrt(2)-1)^2-8)',
    '(sqrt(2)^2-2)^-1', '1/sqrt(sqrt(2)^2-2)', 'log(sqrt(2)^2-2)',
    '1/(sqrt(2)*sqrt(8)-4)', '1/(sqrt(8)/sqrt(2)-2)',
    '1/(sin(pi/4)^2-0.5)', '1/(cos(pi/6)^2-0.75)', '1/(tan(pi/3)^2-3)',
    '1/(sin(pi/3)^2-0.75)', '1/(cos(pi/4)-sin(pi/4))'
  ].forEach(function (expression) {
    assert.throws(function () { api.evaluate(expression, {}); }, undefined, expression);
  });
  var fn = api.compile('x/(sqrt(k)^2-k)');
  assert.throws(function () { fn({ x: 1, k: 2 }); });
});

test('small nonzero offsets and exact identities remain usable', async function () {
  var evaluate = (await import('../lib/public/modules/answer-expression.js')).evaluate;
  [
    ['1/(sqrt(2)^2-2+0.0000000000000001)', 1e16],
    ['1/(tan(pi/4)-1+0.0000000000000001)', 1e16],
    ['1/(sin(pi/6)-0.5+0.0000000000000001)', 1e16],
    ['1/(sqrt(2)^2-2-0.0000000000000001)', -1e16],
    ['1/0.0000000000000001', 1e16],
    ['1/sin(sin(pi/6)-0.5+0.0000000000000001)', 1e16],
    ['1/(sqrt(2.0000000000000001)^2-2)', 1e16],
    ['(sqrt(2)^2-2+0.0000000000000001)^-1', 1e16],
    ['sqrt(2)^2', 2], ['1/(sqrt(2)^2-1)', 1],
    ['1/(sqrt(2)^2-sqrt(2)^2+1)', 1]
  ].forEach(function (pair) {
    assert.ok(Math.abs(evaluate(pair[0], {}) / pair[1] - 1) < 1e-12, pair[0]);
  });
  assert.ok(Number.isFinite(evaluate('1/(tan(pi/4+0.00000001)-1)', {})));
});

test('equation production previews retain singular sources and replay valid histories', async function (t) {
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
      ['1/(tan(pi/4)-1)', '1/(sqrt(2)^2-2)', '1/sin(sin(pi/6)-0.5)', '1/(exp(log(3))-3)',
        '1/(sqrt(2)^2-2+0.0000000000000001)', 'sin(pi*10^16+pi/2)'].forEach(function (expression) {
        var pre = document.createElement('pre');
        var code = document.createElement('code');
        code.className = 'language-clay-equation';
        code.textContent = JSON.stringify({ expression: expression });
        pre.append(code);
        main.append(pre);
      });
      (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
    });
    await page.waitForFunction(function () {
      return document.querySelectorAll('main pre[data-answer="unavailable"]').length === 4 &&
        document.querySelectorAll('main .answer-content output').length === 2;
    });
    assert.equal(await page.locator('main pre[data-answer="unavailable"] code').count(), 4);
    var readings = await page.locator('main .answer-content output').allTextContents();
    assert.equal(Number(readings[0].split(' = ')[1]), 1e16);
    assert.ok(readings[1].endsWith(' = 1'));
  }
});

test('unresolved subtractive cancellation carries structural uncertainty', async function () {
  var api = await import('../lib/public/modules/answer-expression.js');
  [
    '1/(sin(0.1)^2+cos(0.1)^2-1)',
    '1/(exp(log(3))-3)',
    '1/(log(exp(0.1))-0.1)',
    '1/(sqrt(2)+sqrt(3)-sqrt(5+2*sqrt(6)))',
    '1/(2*(exp(log(3))-3))',
    '(exp(log(3))-3)^-1',
    '1/(sqrt(2)^2.0000000000000001-2)'
  ].forEach(function (expression) {
    assert.throws(function () { api.evaluate(expression, {}); }, undefined, expression);
  });
  assert.ok(Number.isFinite(api.evaluate('1/(sin(0.1)^2+cos(0.1)^2-1+0.00000001)', {})));
  assert.equal(api.evaluate('1/(exp(log(3))-exp(log(3))+0.0000000000000001)', {}), 1e16);
  var exact = await import('../lib/public/modules/answer-exact-domain.js');
  var root = exact.operation('sqrt', exact.literal(2));
  var power = exact.operation('^', root, exact.literal('2.0000000000000001'));
  assert.equal(exact.exactNumber(power), undefined);
});
