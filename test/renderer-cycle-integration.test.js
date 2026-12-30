var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function preview(t) {
  var app = await fixture.start(0, { auth: true, mate: true });
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(async function () {
    var api = await import('/modules/answer-renderers.js');
    window.showPreview = function (language, spec) {
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      row.innerHTML = '<pre><code></code></pre>';
      var code = row.querySelector('code');
      code.className = 'language-clay-' + language;
      code.textContent = JSON.stringify(spec);
      document.querySelector('main').replaceChildren(row);
      api.renderAnswerBlocks(row);
    };
  });
  return page;
}

test('equal interval bounds paint a dot alongside an ordinary range', async function (t) {
  var page = await preview(t);
  await page.evaluate(function () {
    window.showPreview('plot', { title: 'Ranges', kind: 'interval', values: [['A', 2, 2], ['B', 1, 4]] });
  });
  var lines = page.locator('main .role-mark > line');
  await lines.first().waitFor({ state: 'attached' });
  var marks = await lines.evaluateAll(function (items) {
    return items.map(function (line) {
      var style = getComputedStyle(line);
      return [line.getTotalLength(), style.strokeLinecap, parseFloat(style.strokeWidth), style.stroke];
    });
  });
  assert.equal(marks.length, 2);
  assert.equal(marks[0][0], 0);
  assert.equal(marks[0][1], 'round');
  assert.ok(marks[0][2] >= 4);
  assert.notEqual(marks[0][3], 'none');
  assert.ok(marks[1][0] > 0);
});

test('KaTeX uses powers of ten for small and large equation results', async function (t) {
  var page = await preview(t);
  await page.addScriptTag({ url: '/vendor/markdown/purify.min.js' });
  for (var entry of [['1/10000000', '1e-7', '1×10−7'], ['-2*10^22', '-2e+22', '−2×1022'], ['3/2', '1.5', '1.5']]) {
    await page.evaluate(function (expression) { window.showPreview('equation', { expression: expression }); }, entry[0]);
    var formula = page.locator('main .clay-math .katex');
    await formula.waitFor({ state: 'attached' });
    assert.equal(await page.locator('main output').textContent(), entry[0] + ' = ' + entry[1]);
    var html = formula.locator('.katex-html');
    var result = (await html.textContent()).split('=')[1].replace(/[\s\u200b]/g, '');
    assert.equal(result, entry[2]);
    if (entry[1].includes('e')) {
      var exponent = await html.locator('.msupsub').last().textContent();
      assert.equal(exponent.replace(/[\s\u200b]/g, ''), entry[1].split('e')[1].replace('-', '−').replace('+', ''));
    }
  }
});
