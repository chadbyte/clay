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
test('literal JSON search preserves quotes, backslashes and repeated spaces',async function (t) {
  var page = await openPage(t);
  await show(page,{'a b':'a"b','a  b':'C:\\docs',other:'x  y'});
  for (var text of ['a"b','C:\\docs','x  y']) {
    await page.getByRole('searchbox').fill(text);
    assert.equal(await page.getByText('No matches').count(),0);
  }
  await page.getByRole('searchbox').fill('');
  var visible = await page.locator('main').innerText();
  assert.ok(visible.includes('a  b') && visible.includes('x  y'));
});
test('filtered JSON pages have a next match before offering more',async function (t) {
  var page = await openPage(t);
  var values = {};
  for (var i=0;i<50;i++) values['match'+i] = i;
  values.other = false;
  await show(page,values);
  await page.getByRole('searchbox').fill('match');
  assert.equal(await page.getByText('Show more').count(),0);
  values.match50 = true;
  await show(page,values);
  await page.getByRole('searchbox').fill('match');
  await page.getByText('Show more').click();
  assert.equal(await page.getByText('Show more').count(),0);
  assert.equal(await page.getByText('match50: true').count(),1);
});
