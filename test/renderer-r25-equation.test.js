var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('a unit slider change survives beside a trillion in both equation readings', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.addScriptTag({url:'/vendor/markdown/purify.min.js'});
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a:1};
  surface.components = [{id:'root',component:'Slider',min:1,max:3,steps:2,label:'A',value:{'@path':'/a'}}];
  doc.view = {path:'/a',parameter:'a',language:'clay-group',spec:{views:[
    {language:'clay-grid',spec:{title:'Values',columns:['Value'],rows:[[{parameter:'a'}]]}},
    {language:'clay-equation',spec:{expression:'1000000000000+a'}}
  ]}};
  await page.evaluate(function (data) { window.render(data); },doc);
  for (var value of [1,2]) {
    if (value === 2) await page.frameLocator('iframe').getByRole('slider').press('ArrowRight');
    await page.getByRole('cell',{name:String(value),exact:true}).waitFor();
    var result = String(1000000000000 + value);
    assert.equal(await page.locator('.answer-content output').textContent(),'1000000000000+a = ' + result);
    var tex = await page.locator('.clay-math .katex-html').textContent();
    assert.ok(tex.endsWith('=' + result),tex);
  }
});
