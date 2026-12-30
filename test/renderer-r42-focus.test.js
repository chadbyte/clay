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

async function show(page, value) {
  await page.evaluate(async function (value) {
    var root = document.querySelector('main');
    root.replaceChildren();
    await (await import('/modules/specialised-index.js')).render(root,JSON.stringify({kind:'json',value:value}));
  },value);
}
test('keyboard pagination reaches the new JSON controls',async function (t) {
  var page = await openPage(t);
  await show(page,Array(101).fill(1));
  for (var index of [50,100]) {
    await page.getByText('Show more').press('Enter');
    assert.equal(await page.evaluate(function () { return document.activeElement.getAttribute('aria-label'); }),'Path $['+index+']');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(function () { return document.activeElement.getAttribute('aria-label'); }),'Value $['+index+']');
  }
});
