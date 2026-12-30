var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function preview(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

test('ABC retains source when a note, chord or rest would show a different duration', async function (t) {
  var page = await preview(t);
  for (var token of ['C17','[CE]17','C5','z5','C64','C/3']) {
    var source = 'X:1\nL:1/16\nK:C\n' + token + ' |';
    await page.evaluate(async function (source) {
      var main = document.querySelector('main');
      main.innerHTML = '<div class="msg-assistant"><pre><code class="language-abc"></code></pre></div>';
      main.querySelector('code').textContent = source;
      (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
    },source);
    await page.locator('main pre:is([data-answer="unavailable"],[data-answer="done"])').waitFor({state:'attached'});
    assert.equal(await page.locator('main pre').first().getAttribute('data-answer'),'unavailable',token);
    assert.equal(await page.locator('main code').textContent(),source);
    assert.equal(await page.locator('main svg').count(),0);
  }
});

test('ABC preserves exact dotted values, fractional lengths and explicit ties', async function (t) {
  var page = await preview(t);
  var marks = await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    (await import('/modules/answer-abc.js')).render(root,'X:1\nL:1/16\nK:C\nC24 | D16-D E/2 F/4 | [CE]7 z6 |');
    return ['dots.dot','tie','note'].map(function (name) {
      return root.querySelectorAll('[data-name="' + name + '"]').length;
    });
  });
  assert.deepEqual(marks,[6,1,6]);
});
