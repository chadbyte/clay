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

test('unresolved opaque angles survive compound arithmetic and nesting', async function () {
  var evaluate = (await import('../lib/public/modules/answer-expression.js')).evaluate;
  var opaque = 'abs(pi*10^16-1)';
  var expressions = [
    'cos(' + opaque + '+1)',
    'cos(1+' + opaque + ')',
    'sin(' + opaque + '+pi/4)',
    'tan(' + opaque + '-pi*10^16)',
    'cos((' + opaque + '+1)*2)',
    'cos((' + opaque + '+1)/2)',
    'cos((' + opaque + '+1)^1)',
    'cos(sqrt(' + opaque + ')+1)',
    'cos(log(' + opaque + ')+1)',
    'cos(abs(' + opaque + '-pi*10^16)+1)',
    'cos(' + opaque + '/10^16+1)',
    'cos((' + opaque + '+1)^2)'
  ];
  expressions.forEach(function (expression) {
    assert.throws(function () { evaluate(expression, {}); }, /Unresolved symbolic angle/, expression);
  });
  var compiled = (await import('../lib/public/modules/answer-expression.js')).compile('cos(abs(pi*n-1)+x)');
  assert.throws(function () { compiled({ n: 1e16, x: 1 }); }, /Unresolved symbolic angle/);
  assert.ok(Math.abs(compiled({ n: 2, x: 1 }) - 1) < 1e-12);
});

test('exact cancellation and ordinary compound functions remain usable', async function () {
  var evaluate = (await import('../lib/public/modules/answer-expression.js')).evaluate;
  var opaque = 'abs(pi*10^16-1)';
  var cases = [
    ['cos(' + opaque + '-' + opaque + '+1)', Math.cos(1)],
    ['cos(0*' + opaque + '+1)', Math.cos(1)],
    ['cos(abs(pi*10^16+1))', Math.cos(1)],
    ['cos((pi*10^16+1)^1)', Math.cos(1)],
    ['cos(sqrt(2)+log(3))', Math.cos(Math.sqrt(2) + Math.log(3))],
    ['sin(cos(pi*10^16+1)+1)', Math.sin(Math.cos(1) + 1)]
  ];
  cases.forEach(function (pair) {
    assert.ok(Math.abs(evaluate(pair[0], {}) - pair[1]) < 1e-12, pair[0]);
  });
});

test('function plots expose expression, parameter values and bounded curve readings', async function (t) {
  var page = await openPage(t);
  var results = await page.evaluate(async function () {
    var render = (await import('/modules/answer-plot.js')).render;
    var cases = [
      { expression: 'x', parameters: {}, min: 0, max: 1 },
      { expression: 'x^2', parameters: {}, min: 0, max: 1 },
      { expression: 'a*x^2+b', parameters: { a: 2, b: -1 }, min: -1, max: 1 }
    ];
    var results = [];
    for (var spec of cases) {
      var root = document.createElement('div');
      document.querySelector('main').append(root);
      await render(root, JSON.stringify(Object.assign({ title: 'Graph', kind: 'function' }, spec)));
      results.push({
        label: root.querySelector('svg').getAttribute('aria-label'),
        curve: root.querySelector('svg .role-mark path').getAttribute('d'),
        description: root.querySelector('svg').getAttribute('aria-description'),
        rows: Array.from(root.querySelectorAll('details tbody tr'), function (row) {
          return Array.from(row.children, function (cell) { return Number(cell.textContent); });
        }),
        details: root.querySelectorAll('details').length,
        elements: root.querySelectorAll('*').length
      });
    }
    return results;
  });
  results.forEach(function (result) {
    assert.equal(result.label, 'Graph');
    assert.equal(result.details, 1);
    assert.equal(result.rows.length, 9);
    assert.ok(result.elements < 1000);
  });
  assert.notEqual(results[0].description, results[1].description);
  assert.notEqual(results[0].curve, results[1].curve);
  assert.match(results[1].description, /x\^2/);
  assert.match(results[2].description, /a = 2/);
  assert.match(results[2].description, /b = -1/);
  assert.deepEqual(results[0].rows[4], [0.5, 0.5]);
  assert.deepEqual(results[1].rows[4], [0.5, 0.25]);
  assert.deepEqual(results[2].rows[0], [-1, 1]);
  assert.deepEqual(results[2].rows[4], [0, -1]);
  assert.deepEqual(results[2].rows[8], [1, 1]);
  var summary = page.locator('main details summary').nth(1);
  await summary.press('Enter');
  assert.equal(await page.getByRole('table').count(), 1);
  assert.match(await page.locator('main').ariaSnapshot(), /x\^2/);
});

test('production previews retain unsafe source and keep a parameterised sibling curve', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var main = document.querySelector('main');
    main.className = 'msg-assistant';
    main.replaceChildren();
    var specs = [
      ['clay-equation', { expression: 'cos(abs(pi*10^16-1)+1)' }],
      ['clay-equation', { expression: 'sin(10^16+1)' }],
      ['clay-plot', { title: 'Unsafe', kind: 'function', expression: 'cos(abs(pi*10^16-1)+a*x)', parameters: { a: 1 }, min: 0, max: 1 }],
      ['clay-plot', { title: 'Safe', kind: 'function', expression: 'a*x^2+b', parameters: { a: 3, b: 2 }, min: 0, max: 1 }]
    ];
    specs.forEach(function (spec) {
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-' + spec[0];
      code.textContent = JSON.stringify(spec[1]);
      pre.append(code);
      main.append(pre);
    });
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
  });
  await page.waitForFunction(function () {
    return document.querySelectorAll('main pre[data-answer="unavailable"]').length === 3 &&
      document.querySelectorAll('main details table').length === 1;
  }, null, { timeout: 10000 });
  assert.equal(await page.locator('main code').filter({ hasText: 'cos(abs(pi*10^16-1)+1)' }).count(), 1);
  assert.equal(await page.locator('main pre[data-answer="unavailable"] code').filter({ hasText: 'sin(10^16+1)' }).count(), 1);
  assert.match(await page.locator('main svg').getAttribute('aria-description'), /a = 3; b = 2/);
  assert.deepEqual(await page.locator('main details table tbody tr').last().locator('th,td').allTextContents(), ['1', '5']);
});

test('large rational residuals refuse lost offsets while exact quarter turns remain valid', async function () {
  var api = await import('../lib/public/modules/answer-expression.js');
  [
    'sin(10^16+1)',
    'sin(10000000000000001)',
    'cos(10^16+0.5)',
    'sin(pi*10^16+10^16+1)',
    'sin((10^16+1)/2)',
    'sin(abs(10^16+1))',
    'sin(5*10^15+pi/4)',
    'sin(pi*10^16+5*10^15+pi/4)',
    'sin(sqrt((10^16+1)/2)+1)',
    'sin(log((10^16+1)/2)+1)'
  ].forEach(function (expression) {
    assert.throws(function () { api.evaluate(expression, {}); }, /Unresolved symbolic angle/, expression);
  });
  var angle = api.compile('sin(n+1)');
  assert.throws(function () { angle({ n: 1e16 }); }, /Unresolved symbolic angle/);
  assert.ok(Math.abs(angle({ n: 2 }) - Math.sin(3)) < 1e-12);
  assert.equal(api.evaluate('sin(pi*10^16+pi/2)', {}), 1);
  assert.equal(api.evaluate('cos(pi*10^16)', {}), 1);
  assert.ok(Math.abs(api.evaluate('sin(pi*10^16+1)', {}) - Math.sin(1)) < 1e-12);
  assert.ok(Math.abs(api.evaluate('sin(10^16-10^16+1)', {}) - Math.sin(1)) < 1e-12);
});
