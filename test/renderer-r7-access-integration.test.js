var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  return page;
}

test('mesh disclosure names identify objects without changing visible labels', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    (await import('/modules/answer-three.js')).render(root, JSON.stringify({title:'Meshes', objects:[
      {type:'mesh', triangles:[[0,0,0,1,0,0,0,1,0]]},
      {type:'mesh', position:[2,0,0], triangles:[[0,0,0,1,0,0,0,1,0]]}
    ]}));
  });
  await page.getByText('Scene data', {exact:true}).press('Enter');
  var labels = await page.locator('main details details summary').allTextContents();
  assert.deepEqual(labels, ['1 triangles', '1 triangles']);
  for (var index of [1, 2]) {
    var control = page.getByLabel('Object ' + index + ' · 1 triangles', {exact:true});
    await control.waitFor({timeout:3000});
    await control.press('Enter');
  }
});
