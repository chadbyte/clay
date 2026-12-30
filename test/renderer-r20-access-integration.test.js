var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('contour legend describes the increasing blue fill in either theme', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  var spec = { title: 'Height', kind: 'contour', values: [
    [0,0,0,0], [0,0,1,1], [0,0,1,1], [0,0,1,1]
  ] };
  await page.evaluate(async function (data) {
    var row = document.querySelector('main');
    row.className = 'msg-assistant';
    var pre = document.createElement('pre');
    var code = document.createElement('code');
    code.className = 'language-clay-plot';
    code.textContent = JSON.stringify(data);
    pre.append(code);
    row.replaceChildren(pre);
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(row);
  }, spec);
  var legend = page.locator('main small').filter({ hasText: 'Levels:' });
  await legend.waitFor();
  for (var theme of ['light', 'dark']) {
    if (theme === 'dark') await page.locator('#theme').click();
    assert.match(await legend.innerText(), /Stronger blue indicates higher values\. Levels: 0, /);
    assert.ok(await page.locator('main path[fill="#548bdd"][fill-opacity="0.15"]').count() > 1);
  }
});
