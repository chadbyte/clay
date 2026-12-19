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

test('JSON copy names identify actual paths before and after filtering', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    navigator.clipboard.writeText = async function (value) { window.copied = value; };
    await (await import('/modules/specialised-index.js')).render(root, JSON.stringify({kind:'json', value:{left:{id:1}, right:{id:2}, 'a  b':3, 'a b':4, 'a\u00a0b':5, 'a\u00a0\u00a0b':6}}));
  });
  await page.getByRole('searchbox').fill('id');
  var path = '$["right"]["id"]';
  var pathButton = page.getByRole('button', {name:'Path ' + path, exact:true});
  var valueButton = page.getByRole('button', {name:'Value ' + path, exact:true});
  assert.equal(await pathButton.count(), 1);
  await pathButton.click();
  assert.equal(await page.evaluate(function () { return window.copied; }), path);
  await valueButton.click();
  assert.equal(await page.evaluate(function () { return window.copied; }), '2');
  assert.equal(await valueButton.textContent(), 'Value');
  await page.getByRole('searchbox').fill('');
  assert.equal(await page.getByRole('button', {name:'Path $', exact:true}).count(), 1);
  var names = await page.locator('button[aria-label]').evaluateAll(function (buttons) {
    return buttons.map(function (button) { return button.getAttribute('aria-label').replace(/\s+/g, ' ').trim(); });
  });
  assert.equal(new Set(names).size, names.length);
});
