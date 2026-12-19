var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('grid and timeline selection names remain unique after whitespace collapse and filtering', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var kind of ['grid', 'timeline']) {
    await page.evaluate(async function (kind) {
      var root = document.querySelector('main');
      root.replaceChildren();
      root.selectItem = function (index) { window.selected = index; };
      var names = ['Same', ' Same\t', 'Same, row 1, x'];
      var spec = kind === 'grid' ? {title:'Grid', columns:['Name', 'Place'], rows:names.map(function (name, i) { return [name, i === 1 ? 'y' : 'x']; })} :
        {title:'Timeline', events:['Same', ' Same\t', 'Same 2025-01-01, event 1'].map(function (label, i) { return {label:label, start:i === 2 ? '2025-01-01' : '2025-01-02'}; })};
      (await import('/modules/answer-' + kind + '.js')).render(root, JSON.stringify(spec));
    }, kind);
    var buttons = page.locator('main [data-answer-index]');
    var labels = await buttons.evaluateAll(function (buttons) {
      return buttons.map(function (button) { return button.getAttribute('aria-label').trim().replace(/\s+/g, ' '); });
    });
    assert.equal(new Set(labels).size, 3);
    var selected = page.locator('main [data-answer-index="1"]');
    var selectedName = await selected.getAttribute('aria-label');
    await selected.press('Enter');
    assert.equal(await page.evaluate(function () { return window.selected; }), 1);
    if (kind === 'grid') {
      await page.getByRole('button', {name:'Place', exact:true}).click();
      await page.getByRole('searchbox').fill('y');
      assert.equal(await buttons.count(), 1);
      assert.equal(await buttons.first().getAttribute('aria-label'), selectedName);
      assert.equal(await buttons.first().getAttribute('data-answer-index'), '1');
    } else {
      await page.getByLabel('Start date', {exact:true}).fill('2025-01-02');
      assert.equal(await buttons.count(), 2);
      assert.equal(await selected.getAttribute('aria-label'), selectedName);
      await selected.press('Enter');
      assert.equal(await page.evaluate(function () { return window.selected; }), 1);
    }
  }
});

test('shared selection names skip unlinked work and reserve literal suffix collisions', async function () {
  var labels = (await import('../lib/public/modules/answer-selection.js')).uniqueSelectionLabels;
  var names = ['Same', ' Same\t', 'Same, row 1', 'Same, row 1, row 3'];
  assert.deepEqual(labels({}, names, function () {
    throw Error('Unlinked labels must not be read');
  }, 'row'), []);
  var result = labels({selectItem:function () {}}, names, function (name) { return name; }, 'row');
  assert.equal(new Set(result).size, names.length);
  assert.equal(result[0], 'Same, row 1');
  assert.equal(result[1], 'Same, row 2');
  assert.equal(result[3], 'Same, row 1, row 3');
});
