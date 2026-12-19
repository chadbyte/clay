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

test('sky connection equivalent distinguishes repeated names and survives panning', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    (await import('/modules/engineering-space.js')).sky(root, {
      kind:'sky', epoch:'J2000', source:'Supplied',
      objects:[{name:'Star', ra:359, dec:1, mag:2}, {name:'Star', ra:1, dec:2, mag:3}, {name:'Other', ra:30, dec:3, mag:4}],
      lines:[[0, 1], [1, 2]]
    });
  });
  var summary = page.getByText('Sky connections', {exact:true});
  assert.equal(await summary.count(), 1);
  await summary.press('Enter');
  var lines = page.locator('details').filter({has:summary}).locator('li');
  var text = await lines.allTextContents();
  assert.equal(text.length, 2);
  assert.match(text[0], /1: Star.*359.*2: Star.*1/);
  assert.match(text[1], /2: Star.*3: Other/);
  await page.getByRole('slider', {name:'Centre RA'}).press('End');
  assert.deepEqual(await lines.allTextContents(), text);
});
