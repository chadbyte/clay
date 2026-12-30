var test = require('node:test');
var assert = require('node:assert/strict');

test('derivative validates structural constant zeros before simplification', async function () {
  var calculate = (await import('../lib/public/modules/academic-calculation.js')).calculate;
  [
    '1/(tan(pi/4)-1)', '1/(sqrt(2)^2-2)', '1/sin(sin(pi/6)-0.5)',
    'x/(sqrt(2)*sqrt(2)-2)', 'x/((2*sqrt(2))^2-8)',
    'x/(cos(pi/3)-0.5)', 'x/(tan(-pi/4)+1)',
    'x/(sin(5*pi/6)-0.5)', 'x/(sqrt(2)^2+3-5)',
    'x/(sqrt(2)/sqrt(2)-1)', '0*(1/(sqrt(2)^2-2))',
    'x/(sqrt(2)^4-4)', 'x/(sqrt(2)^-2-0.5)',
    'x/((sqrt(2)+1+sqrt(2)-1)^2-8)',
    '(sqrt(2)^2-2)^-1', 'x/sqrt(sqrt(2)^2-2)', 'log(sqrt(2)^2-2)',
    'x/(sqrt(2)*sqrt(8)-4)', 'x/(sqrt(8)/sqrt(2)-2)',
    'x/(sin(pi/4)^2-0.5)', 'x/(cos(pi/6)^2-0.75)', 'x/(tan(pi/3)^2-3)',
    'x/(sin(pi/3)^2-0.75)', 'x/(cos(pi/4)-sin(pi/4))'
  ].forEach(function (expression) {
    assert.throws(function () { calculate({ derivative: expression }); }, undefined, expression);
  });
});

test('derivative accepts genuine small denominators and nearby angles', async function () {
  var calculate = (await import('../lib/public/modules/academic-calculation.js')).calculate;
  [
    'x/(sqrt(2)^2-2+0.0000000000000001)',
    'x/(tan(pi/4)-1+0.0000000000000001)',
    'x/(sin(pi/6)-0.5+0.0000000000000001)',
    'x/(tan(pi/4+0.00000001)-1)',
    'x/sin(sin(pi/6)-0.5+0.0000000000000001)',
    'x/(sqrt(2.0000000000000001)^2-2)',
    'x/0.0000000000000001', 'x/(sqrt(2)^2-1)',
    'x/(sqrt(2)^2-sqrt(2)^2+1)'
  ].forEach(function (expression) {
    assert.doesNotThrow(function () { calculate({ derivative: expression }); }, expression);
  });
});

test('derivative worker preserves singular source and replays valid histories', async function (t) {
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
        'x/(sqrt(2)^2-2+0.0000000000000001)', 'x^2+1/2'].forEach(function (expression) {
        var pre = document.createElement('pre');
        var code = document.createElement('code');
        code.className = 'language-clay-academic';
        code.textContent = JSON.stringify({ kind: 'math', derivative: expression });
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
    assert.ok(readings.every(function (value) { return value.length > 1; }));
  }
});

test('derivative refuses unresolved subtractive cancellation without a magnitude cutoff', async function () {
  var calculate = (await import('../lib/public/modules/academic-calculation.js')).calculate;
  [
    'x/(sin(0.1)^2+cos(0.1)^2-1)',
    'x/(exp(log(3))-3)',
    'x/(log(exp(0.1))-0.1)',
    'x/(sqrt(2)+sqrt(3)-sqrt(5+2*sqrt(6)))',
    'x/(2*(exp(log(3))-3))',
    '(exp(log(3))-3)^-1',
    'x/(sqrt(2)^2.0000000000000001-2)'
  ].forEach(function (expression) {
    assert.throws(function () { calculate({ derivative: expression }); }, undefined, expression);
  });
  assert.doesNotThrow(function () { calculate({ derivative: 'x/(sin(0.1)^2+cos(0.1)^2-1+0.00000001)' }); });
  assert.doesNotThrow(function () { calculate({ derivative: 'x/(exp(log(3))-exp(log(3))+0.0000000000000001)' }); });
});
