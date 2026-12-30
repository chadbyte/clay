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

async function score(page, token) {
  var source = 'X:1\nL:1/4\nK:C\n' + token + ' |';
  await page.evaluate(async function (source) {
    var main = document.querySelector('main');
    main.innerHTML = '<div class="msg-assistant"><pre><code class="language-abc"></code></pre></div>';
    main.querySelector('code').textContent = source;
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
  },source);
  var pre = page.locator('main pre:is([data-answer="unavailable"],[data-answer="done"])');
  await pre.waitFor({state:'attached'});
  assert.equal(await page.locator('main code').textContent(),source);
  return pre.getAttribute('data-answer');
}

test('unequal ABC chord members keep the original source without an inaccurate score', async function (t) {
  var page = await preview(t);
  for (var token of ['[CE2]', '[CE5]', '[CE/2]', '[C2E]', '[C/E]', '[CE2G]2', '[CE] [^F,2A,3]']) {
    assert.equal(await score(page, token),'unavailable',token);
    assert.equal(await page.locator('main svg').count(),0);
  }
});

test('equivalent ABC member lengths and a shared chord multiplier retain score readings', async function (t) {
  var page = await preview(t);
  assert.equal(await score(page,'[CE] [D2F2]'),'done');
  assert.deepEqual(await page.locator('main details li').allTextContents(),[
    'Chord: C natural4, E natural4 · 0.25 whole notes',
    'Chord: D natural4, F natural4 · 0.5 whole notes'
  ]);
  for (var [token, duration] of [['[CE]2',0.5],['[C2E2]',0.5],['[CE1G2/2]',0.25],
    ['[C/E1/2G2/4]',0.125],['[^F,//A,/4]',0.0625],['[C3/2E3/]',0.375]]) {
    assert.equal(await score(page,token),'done',token);
    assert.ok((await page.locator('main details li').textContent()).endsWith(duration + ' whole notes'),token);
  }
});
