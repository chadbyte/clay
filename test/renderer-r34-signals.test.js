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

async function timing(page, signals) {
  await page.evaluate(async function (signals) {
    var main = document.querySelector('main');
    main.innerHTML = '<div class="msg-assistant"><pre><code class="language-clay-engineering"></code></pre></div>';
    main.querySelector('code').textContent = JSON.stringify({kind:'timing',signals});
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
  },signals);
  await page.locator('main output').waitFor();
}

test('bus punctuation preserves sample boundaries', async function (t) {
  var page = await preview(t);
  await timing(page,[{name:'A',bus:['B, C D','B']},{name:'C',bus:['E','D, C E']}]);
  var out = page.locator('main output');
  assert.equal(await out.innerText(),'1 · A "B, C D", C E');
  await page.getByRole('slider',{name:'Sample'}).press('End');
  assert.equal(await out.innerText(),'2 · A B, C "D, C E"');
});
