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

test('JSON pagination announces its actual branch path after filtering', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    var values = Array.from({length:60}, function (_, i) { return 'needle ' + i; });
    await (await import('/modules/specialised-index.js')).render(root, JSON.stringify({kind:'json', value:{left:values, right:values}}));
  });
  await page.getByRole('searchbox').fill('needle');
  var left = page.getByRole('button', {name:'Show more $["left"]', exact:true});
  var right = page.getByRole('button', {name:'Show more $["right"]', exact:true});
  assert.equal(await left.count(), 1);
  assert.equal(await right.count(), 1);
  assert.equal(await left.textContent(), 'Show more');
  await left.click();
  assert.equal(await left.count(), 0);
  assert.equal(await right.count(), 1);
  assert.equal(await page.getByRole('button', {name:'Value $["left"][59]', exact:true}).count(), 1);
  assert.equal(await page.getByRole('button', {name:'Value $["right"][59]', exact:true}).count(), 0);
});
