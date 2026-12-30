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

test('grid columns retain distinct accessible controls after whitespace collapse', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    (await import('/modules/answer-grid.js')).render(root, JSON.stringify({title:'Columns', columns:['A', ' A ', 'Column 1: A'], rows:[[2, 1, 0], [1, 2, 3]]}));
  });
  assert.equal(await page.getByRole('button', {name:'Column 1: A', exact:true}).count(), 1);
  await page.getByRole('button', {name:'Column 1: A', exact:true}).click();
  assert.equal(await page.locator('tbody tr').first().textContent(), '123');
  await page.locator('details').evaluate(function (el) { el.open = true; });
  assert.equal(await page.getByRole('checkbox', {name:'Column 2: A', exact:true}).count(), 1);
});

test('long ABC rests never expose engraver error artwork', async function (t) {
  var page = await openPage(t);
  var result = await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    try {
      (await import('/modules/answer-abc.js')).render(root, 'X:1\nL:1/16\nK:C\nz32 |');
    } catch (error) {
      return {refused:true, content:root.textContent, svg:!!root.querySelector('svg')};
    }
    return {refused:false, content:root.textContent, svg:!!root.querySelector('svg')};
  });
  assert.doesNotMatch(result.content, /undefined|error/i);
  assert.equal(result.svg, !result.refused);
});
