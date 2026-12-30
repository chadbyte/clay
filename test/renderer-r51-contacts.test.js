var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function preview(t, spec) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(async function (data) {
    var root = document.querySelector('main');
    root.className = 'msg-assistant';
    root.innerHTML = '<pre><code class="language-clay-engineering"></code></pre>';
    root.querySelector('code').textContent = JSON.stringify(data);
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(root);
  },spec);
  return page;
}

test('sphere contact paints at either pole and disappears outside',async function (t) {
  var page = await preview(t,{kind:'cad',title:'Contact',parts:[{type:'sphere',size:[2,2,2]}]});
  await page.getByText('Horizontal section · XZ',{exact:true}).click();
  var field = page.getByLabel('Cut at (mm)');
  var svg = page.locator('main details[open] svg');
  async function cut(y) {
    await field.fill(String(y));
    await field.press('Enter');
    return svg.screenshot();
  }
  var outside = await cut(2);
  for (var y of [1,-1]) assert.ok(!outside.equals(await cut(y)));
});
