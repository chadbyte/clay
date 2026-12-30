var test = require('node:test');
var assert = require('node:assert/strict');
test('hidden translated Gaussian peaks are refused while smooth plots remain usable', async function () {
  var compile = (await import('../lib/public/modules/answer-expression.js')).compile;
  var sample = (await import('../lib/public/modules/answer-sampling.js')).sampleCurve;
  for (var expression of [
    'exp(-1000000000000*(x-0.123456)^2)',
    '5+exp(-1000000000000*(x+0.234567)^2)',
    'sin(x)+exp(-1000000000000*(x-0.123456)^2)',
    '1000000+0.000001*exp(-1000000000000*(x-0.123456)^2)',
    '-2*exp(-1000000000000*(x+0.234567)^2)+cos(x)'
  ]) {
    var fn = compile(expression);
    assert.throws(function () {
      sample(function (x) {
        return fn({
          x: x
        });
      }, -1, 1, function (a, b) {
        return fn.bounds?.({
          x: [a, b]
        });
      });
    });
  }
  for (var expression of [
    'x^2',
    'exp(-x^2)',
    'sin(x)',
    'exp(x)',
    '1000*(x-x)',
    'exp(x-x)',
    'sin(x)+exp(-x^2)',
    '1000000+0.000001*exp(-x^2)',
    'cos(x)-2*exp(-x^2)'
  ]) {
    var fn = compile(expression);
    assert.ok(sample(function (x) {
      return fn({
        x: x
      });
    }, -1, 1, function (a, b) {
      return fn.bounds?.({
        x: [a, b]
      });
    }).length >= 201);
  }
});
test('production plot falls back for hidden peaks and renders a smooth Gaussian', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () {
    app.server.close();
  });
  var browser = await require('playwright').chromium.launch();
  t.after(function () {
    return browser.close();
  });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var expression of [
    'exp(-1000000000000*(x-0.123456)^2)',
    'sin(x)+exp(-1000000000000*(x-0.123456)^2)',
    '1000000+0.000001*exp(-1000000000000*(x-0.123456)^2)',
    'exp(-x^2)'
  ]) {
    await page.evaluate(async function (expression) {
      var api = await import('/modules/answer-renderers.js');
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-clay-plot';
      code.textContent = JSON.stringify({
        title: 'Gaussian',
        kind: 'function',
        expression: expression,
        min: -1,
        max: 1
      });
      pre.append(code);
      row.append(pre);
      document.querySelector('main').replaceChildren(row);
      api.renderAnswerBlocks(row);
    }, expression);
    await page.locator(expression === 'exp(-x^2)' ? 'main svg .role-mark path' : 'main pre[data-answer="unavailable"]').waitFor({
      state: 'attached'
    });
  }
});
