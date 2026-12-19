var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

async function preview(page, language, spec) {
  await page.evaluate(async function (args) {
    var api = await import('/modules/answer-view.js');
    var catalog = await import('/modules/answer-registry/catalog.js');
    var entry = catalog.languages.get(args.language);
    document.querySelector('main').replaceChildren(await api.buildAnswerView(entry, JSON.stringify(args.spec), true));
  }, {language, spec});
}

test('curve readings interpolate decimal endpoints before evaluating the expression', async function (t) {
  var page = await openPage(t);
  async function readings(min, max, expression) {
    await preview(page, 'clay-plot', {title:'Scale', kind:'function', expression, min, max});
    await page.getByText('Curve readings (nine evenly spaced samples)').click();
    return page.locator('main tbody tr').evaluateAll(function (rows) {
      return rows.map(function (row) {
        return Array.from(row.cells, function (cell) { return Number(cell.textContent); });
      });
    });
  }
  var rows = await readings(-0.1, 0.7, '1000000000*x');
  assert.deepEqual(rows.map(function (row) { return row[0]; }), [-0.1,0,0.1,0.2,0.3,0.4,0.5,0.6,0.7]);
  assert.deepEqual(rows[1], [0,0]);
  assert.deepEqual((await readings(0.1, 0.9, '1000000000*(x-0.3)'))[2], [0.3,0]);
  assert.deepEqual((await readings(-1e-7, 7.000000000000001e-7, 'x'))[1], [1.25e-23,1.25e-23]);
});

test('an interval with fewer than nine distinct sample positions keeps its source', async function (t) {
  var page = await openPage(t);
  var source = JSON.stringify({title:'Close', kind:'function', expression:'x', min:1, max:1.0000000000000002});
  await page.evaluate(async function (source) {
    var main = document.querySelector('main');
    main.innerHTML = '<div class="msg-assistant"><pre><code class="language-clay-plot"></code></pre></div>';
    main.querySelector('code').textContent = source;
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
  }, source);
  var pre = page.locator('main pre[data-answer="done"], main pre[data-answer="unavailable"]');
  await pre.waitFor({state:'attached'});
  assert.equal(await pre.getAttribute('data-answer'), 'unavailable');
  assert.equal(await pre.textContent(), source);
  assert.equal(await page.locator('main svg').count(), 0);
});
