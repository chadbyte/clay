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

test('sphere poles include exact decimal cuts and exclude exterior neighbours', async function (t) {
  var page = await preview(t,{kind:'cad',title:'Poles',parts:[
    {type:'sphere',size:[1,1,1],position:[0,0.8,0]},
    {type:'sphere',size:[1,1,1],position:[0,-0.8,0]}
  ]});
  await page.getByText('Horizontal section · XZ',{exact:true}).click();
  var exact = page.getByLabel('Cut at (mm)');
  var paths = page.locator('main details[open] svg path');
  var output = page.locator('main details[open] output');
  for (var sign of [1,-1]) {
    for (var cut of [0.3,0.29999999999999993,0.30000000000000004,0.8,1.3,1.3000000000000003]) {
      await exact.fill(String(sign * cut));
      await exact.press('Enter');
      var hit = cut >= 0.3 && cut <= 1.3;
      assert.equal(await paths.count(),hit ? 1 : 0,String(sign * cut));
      assert.equal((await output.innerText()).includes('No intersection'),!hit);
      if (hit) assert.doesNotMatch(await paths.getAttribute('d'),/NaN|Infinity/);
    }
  }
});
