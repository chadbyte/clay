var test = require('node:test');
var assert = require('node:assert/strict');

test('derivatives validate unresolved domain boundaries before simplification', async function () {
  var calculate = (await import('../lib/public/modules/academic-calculation.js')).calculate;
  ['log(log(exp(0.1))-0.1)', 'sqrt(log(exp(0.1))-0.1)',
    '(log(exp(0.1))-0.1)^0.5', 'log(abs(exp(log(3))-3))',
    'sqrt(-(exp(log(3))-3))', '(-1)^2.0000000000000001',
    '0*log(log(exp(0.1))-0.1)', 'x+log(log(exp(0.1))-0.1)'].forEach(function (source) {
    assert.throws(function () { calculate({derivative:source}); }, undefined, source);
  });
  ['sqrt(sqrt(2)^2-2)', 'sqrt(0.0000000000000001)', 'log(0.0000000000000001)',
    'x/(10^16+1-10^16)', 'log(log(exp(0.1))-0.1+0.00000001)',
    'sqrt(exp(log(3))-exp(log(3)))'].forEach(function (source) {
    assert.doesNotThrow(function () { calculate({derivative:source}); }, source);
  });
});

test('derivative worker retains unsafe source and replays valid exact boundaries', async function (t) {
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
      ['log(log(exp(0.1))-0.1)', 'sqrt(log(exp(0.1))-0.1)', 'x/(10^16+1-10^16)',
        'sqrt(sqrt(2)^2-2)'].forEach(function (derivative) {
        var pre = document.createElement('pre');
        var code = document.createElement('code');
        code.className = 'language-clay-academic';
        code.textContent = JSON.stringify({kind:'math', derivative:derivative});
        pre.append(code);
        main.append(pre);
      });
      (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
    });
    await page.waitForFunction(function () {
      return document.querySelectorAll('main pre[data-answer="unavailable"]').length === 2 &&
        document.querySelectorAll('main .answer-content output').length === 2;
    });
    assert.equal(await page.locator('main pre[data-answer="unavailable"] code').count(), 2);
  }
});
