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

test('identity operations retain symbolic angle offsets', async function (t) {
  var page = await openPage(t);
  var values = await page.evaluate(async function () {
    var evaluate = (await import('/modules/answer-expression.js')).evaluate;
    return [
      'cos(pi*10^16+1)',
      'cos(abs(pi*10^16+1))',
      'cos((pi*10^16+1)^1)',
      'cos(abs(-pi*10^16-1))',
      'sin((pi*10^16+1)^1)',
      'cos(abs(-1))'
    ].map(function (expression) { return evaluate(expression, {}); });
  });
  [0, 1, 2, 3, 5].forEach(function (index) {
    assert.ok(Math.abs(values[index] - Math.cos(1)) < 1e-12, 'case ' + index + ': ' + values[index]);
  });
  assert.ok(Math.abs(values[4] - Math.sin(1)) < 1e-12);
});

test('box and Sankey reject indistinguishable category spellings', async function (t) {
  var page = await openPage(t);
  var results = await page.evaluate(async function () {
    var render = (await import('/modules/answer-plot.js')).render;
    var specs = [
      { kind: 'box', values: [['A', 1], [' A ', 2]] },
      { kind: 'box', values: [['Site A', 1], ['Site  A', 2]] },
      { kind: 'sankey', values: [['A', ' A ', 1]] },
      { kind: 'sankey', values: [['Site A', 'Site  A', 1]] },
      { kind: 'box', values: [['A', 1], ['A', 2], ['B', 3]] },
      { kind: 'sankey', values: [['A', 'B', 1], ['A', 'C', 2]] }
    ];
    var results = [];
    for (var spec of specs) {
      var root = document.createElement('div');
      document.querySelector('main').append(root);
      try {
        await render(root, JSON.stringify(Object.assign({ title: 'Categories' }, spec)));
        results.push('rendered');
      } catch (error) {
        results.push('rejected');
      }
      root.remove();
    }
    return results;
  });
  assert.deepEqual(results, ['rejected', 'rejected', 'rejected', 'rejected', 'rendered', 'rendered']);
});

test('Sankey stroke widths remain proportional for small links', async function (t) {
  var page = await openPage(t);
  var widths = await page.evaluate(async function () {
    var root = document.querySelector('main');
    await (await import('/modules/answer-plot.js')).render(root, JSON.stringify({
      kind: 'sankey', title: 'Weights', values: [['A', 'B', 1], ['A', 'C', 2], ['A', 'D', 1000]]
    }));
    return Array.from(root.querySelectorAll('svg path[stroke-width]'), function (path) {
      return Number(path.getAttribute('stroke-width'));
    });
  });
  assert.equal(widths.length, 3);
  assert.ok(widths[0] > 0);
  assert.ok(Math.abs(widths[1] / widths[0] - 2) < 1e-12);
  assert.ok(Math.abs(widths[2] / widths[0] - 1000) < 1e-9);
});

test('opaque large angles refuse lost offsets rather than returning a rounded cosine', async function (t) {
  var page = await openPage(t);
  var result = await page.evaluate(async function () {
    var evaluate = (await import('/modules/answer-expression.js')).evaluate;
    try {
      evaluate('cos(abs(pi*10^16-1))', {});
      return 'rendered';
    } catch (error) {
      return error.message;
    }
  });
  assert.equal(result, 'Unresolved symbolic angle');
});

test('equation preview keeps both reported identity wrappers accurate', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var main = document.querySelector('main');
    main.className = 'msg-assistant';
    main.replaceChildren();
    ['cos(abs(pi*10^16+1))', 'cos((pi*10^16+1)^1)'].forEach(function (expression) {
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-clay-equation';
      code.textContent = JSON.stringify({ expression: expression });
      pre.append(code);
      main.append(pre);
    });
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
  });
  var output = page.locator('main .answer-content output');
  await output.nth(1).waitFor({ state: 'attached', timeout: 5000 });
  assert.deepEqual(await output.allTextContents(), [
    'cos(abs(pi*10^16+1)) = 0.5403023058681398',
    'cos((pi*10^16+1)^1) = 0.5403023058681398'
  ]);
});
