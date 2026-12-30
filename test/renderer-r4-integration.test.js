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

test('surface, contour and 3D point data remain readable without interpreting pixels', async function (t) {
  var page = await openPage(t);
  for (var kind of ['surface', 'contour', 'scatter3d']) {
    await page.evaluate(async function (kind) {
      var root = document.querySelector('main');
      root.replaceChildren();
      var values = kind === 'scatter3d' ? [[1, -2, 3], [1, -2, -3]] : [[0, -2, 4], [5, 0, -6]];
      await (await import('/modules/answer-plot.js')).render(root, JSON.stringify({kind:kind, title:'Samples', values:values}));
    }, kind);
    var summary = page.locator('main details summary');
    assert.equal(await summary.count(), 1, kind);
    await summary.press('Enter');
    var table = page.getByRole('table');
    assert.equal(await table.count(), 1, kind);
    var rows = await table.locator('tbody tr').evaluateAll(function (rows) {
      return rows.map(function (row) { return Array.from(row.children).map(function (cell) { return cell.textContent; }); });
    });
    assert.deepEqual(rows, kind === 'scatter3d' ? [['1', '1', '-2', '3'], ['2', '1', '-2', '-3']] :
      [[kind === 'surface' ? 'Z 0' : 'Row 0', '0', '-2', '4'], [kind === 'surface' ? 'Z 1' : 'Row 1', '5', '0', '-6']]);
  }
});

test('equations cancel repeated functions without erasing small offsets', async function (t) {
  var page = await openPage(t);
  var result = await page.evaluate(async function () {
    var api = await import('/modules/answer-renderers.js');
    var main = document.querySelector('main');
    main.className = 'msg-assistant';
    main.innerHTML = '<pre><code class="language-clay-equation"></code></pre>';
    main.querySelector('code').textContent = JSON.stringify({expression:'1/sin(pi+exp(4)-exp(4))'});
    api.renderAnswerBlocks(main);
    var evaluate = (await import('/modules/answer-expression.js')).evaluate;
    return [evaluate('sin(pi*10^16+1-pi*10^16)'), evaluate('sin(pi*10^16+2)'),
      evaluate('sin(pi+exp(k)-exp(k))',{k:4}), evaluate('sin(pi+exp(4)-exp(4)+0.000000000000001)')];
  });
  var preview = page.locator('main .answer-content, main pre[data-answer=unavailable]').first();
  await preview.waitFor({state:'attached',timeout:5000});
  assert.equal(await preview.getAttribute('data-answer'), 'unavailable');
  assert.deepEqual(result.slice(0,3), [Math.sin(1),Math.sin(2),0]);
  assert.ok(result[3] < 0);
});

test('unrepresentable function values still reject invalid domains and retain distinct terms', async function () {
  var evaluate = (await import('../lib/public/modules/answer-expression.js')).evaluate;
  for (var term of ['sqrt(10003)', 'log(10^25)', '50*e', '100*sin(2)', 'abs(exp(5))']) {
    assert.throws(function () { evaluate('1/sin(pi+' + term + '-' + term + ')'); },term);
  }
  assert.throws(function () { evaluate('sin(pi+log(0)-log(0))'); });
  assert.ok(Number.isFinite(evaluate('1/sin(pi+exp(4)-exp(3))')));
  assert.equal(evaluate('sin(pi+exp(40)+sqrt(2)-exp(40))'), -Math.sin(Math.sqrt(2)));
  assert.equal(evaluate('sin(exp(40)+1-exp(40))'), Math.sin(1));
  assert.equal(evaluate('sin(exp(40)+sqrt(2)-exp(40)+pi-pi)'), Math.sin(Math.sqrt(2)));
});

test('maximum grid equivalents stay within the production preview budget', async function (t) {
  var page = await openPage(t);
  for (var kind of ['surface', 'contour']) {
    await page.evaluate(async function (kind) {
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-clay-plot';
      code.textContent = JSON.stringify({kind:kind, title:'Maximum samples', values:Array.from({length:30}, function (_, z) {
        return Array.from({length:30}, function (_, x) { return x - z; });
      })});
      pre.appendChild(code);
      row.appendChild(pre);
      document.querySelector('main').replaceChildren(row);
      (await import('/modules/answer-renderers.js')).renderAnswerBlocks(row);
    }, kind);
    await page.locator('main table tbody tr').last().waitFor({state:'attached'});
    assert.equal(await page.locator('main table tbody tr').count(), 30);
    assert.equal(await page.locator('main table tbody td').count(), 900);
    assert.equal(await page.locator('pre[data-answer="unavailable"]').count(), 0);
  }
});
