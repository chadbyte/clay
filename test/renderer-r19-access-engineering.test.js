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

test('decimal cuts include flat faces without admitting neighbouring exterior slices', async function (t) {
  var page = await preview(t,{kind:'cad',title:'Parts',parts:[
    {type:'box',size:[2,1,2],position:[0,0.8,0]},
    {type:'cylinder',size:[2,1,2],position:[0,-0.8,0]}
  ]});
  await page.getByText('Horizontal section · XZ',{exact:true}).click();
  var input = page.getByLabel('Cut at (mm)');
  var readings = [];
  for (var y of ['0.3','-0.3','0.29999999999999993','-0.29999999999999993','1.3','-1.3','1.3000000000000003','-1.3000000000000003']) {
    await input.fill(y);
    await input.press('Enter');
    var paths = page.locator('main details[open] svg path');
    readings.push([await paths.count(),(await page.locator('main details[open] output').innerText()).includes('No intersection')]);
    if (await paths.count()) assert.doesNotMatch(await paths.first().getAttribute('d'),/NaN|Infinity/);
  }
  var inside = [1,false], outside = [0,true];
  assert.deepEqual(readings,[inside,inside,outside,outside,inside,inside,outside,outside]);
});
