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

test('scene equivalents expose original transforms within the scene limit', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    (await import('/modules/answer-three.js')).render(root, JSON.stringify({title:'Assembly', objects:[
      {type:'sphere', position:[2,0,0]},
      {type:'box', size:[1,3,2], rotation:[0,0,1]}
    ]}));
  });
  var summary = page.getByText('Scene data', {exact:true});
  await summary.waitFor({timeout:3000});
  await summary.press('Enter');
  var text = await page.locator('main details').textContent();
  assert.match(text, /Object 1 · sphere/);
  assert.match(text, /Position: 2, 0, 0/);
  assert.match(text, /Size: 1, 3, 2/);
  assert.match(text, /Rotation \(radians\): 0, 0, 1/);
  await page.getByRole('button', {name:'Reset view', exact:true}).click();
  assert.equal(await page.locator('main details').textContent(), text);
  var bounded = await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    var objects = Array.from({length:24}, function (_, index) { return {type:'box', position:[index * 2,0,0]}; });
    (await import('/modules/answer-three.js')).render(root, JSON.stringify({title:'Boxes', objects:objects}));
    var details = root.querySelector('details');
    return {nodes:root.querySelectorAll('*').length, detailNodes:details.querySelectorAll('*').length, text:details.textContent};
  });
  assert.ok(bounded.nodes < 50000);
  assert.ok(bounded.detailNodes < 150);
  assert.match(bounded.text, /Object 24 · box/);
});
