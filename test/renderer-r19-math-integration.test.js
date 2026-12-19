var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('approximate functions refuse materially rounded subnormal inputs', async function () {
  var evaluate = (await import('../lib/public/modules/answer-expression.js')).evaluate;
  ['1/(log(10^-323)+323*log(10))', 'sqrt(10^-323)*10^161',
    'log(10^-323)', '(10^-323)^0.5*10^161', 'sin(10^-323)*10^300'].forEach(function (source) {
    assert.throws(function () { evaluate(source); }, /Unresolved/, source);
  });
  assert.equal(evaluate('10^-323*10^300*10^23'), 1);
  assert.equal(evaluate('sqrt(10^-320)*10^160'), 1);
  assert.equal(evaluate('sqrt(0)'), 0);
  assert.equal(evaluate('exp(10^-323)'), 1);
  assert.equal(evaluate('cos(10^-323)'), 1);
  assert.ok(Math.abs(evaluate('log(10^-300)') - Math.log(1e-300)) < 1e-10);
});

test('numeric text rejects nonzero underflow but accepts zeros and representable small values', async function () {
  var numericValue = (await import('../lib/a2ui/view-contract.mjs')).numericValue;
  ['1e-325', '-1e-325', '0.1e-324', '10e-999999'].forEach(function (source) {
    assert.equal(numericValue(source), null, source);
  });
  ['0', '0e-325', '-0.000e-999999', '0e10'].forEach(function (source) {
    assert.ok(numericValue(source) === 0, source);
  });
  assert.equal(numericValue('1e-310'), 1e-310);
  assert.equal(numericValue('5e-324'), Number.MIN_VALUE);
  assert.equal(numericValue('2.5'), 2.5);
});

test('numeric TextField clears linked data on underflow and recovers on replay', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = { a: '0.0000000000000000000000001' };
  surface.components = [{ id: 'root', component: 'TextField', variant: 'number', label: 'A', value: { '@path': '/a' } }];
  doc.view = { language: 'clay-group', path: '/a', parameter: 'a', spec: { views: [
    { language: 'clay-grid', spec: { title: 'Value', columns: ['A'], rows: [[{ parameter: 'a' }]] } },
    { language: 'clay-equation', spec: { expression: 'a*10^300*10^25' } }
  ] } };
  for (var pass = 0; pass < 2; pass++) {
    await page.evaluate(function (source) { window.render(source); }, doc);
    await page.getByRole('cell', { name: '1e-25', exact: true }).waitFor();
    var input = page.frameLocator('iframe').getByRole('spinbutton');
    await input.fill('1e-325');
    await page.getByText('Enter a number between', { exact: false }).waitFor({ timeout: 5000 });
    assert.equal(await page.getByRole('cell').count(), 0);
    assert.equal(await page.locator('.answer-content output').count(), 0);
    await input.fill('0');
    await page.getByRole('cell', { name: '0', exact: true }).waitFor();
  }
});


test('subnormal equation sources survive replay beside exact results', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var pass = 0; pass < 2; pass++) {
    await page.evaluate(async function () {
      var main = document.querySelector('main');
      main.className = 'msg-assistant';
      main.replaceChildren();
      ['1/(log(10^-323)+323*log(10))', 'sqrt(10^-323)*10^161', 'sqrt(10^-320)*10^160'].forEach(function (expression) {
        var pre = document.createElement('pre');
        var code = document.createElement('code');
        code.className = 'language-clay-equation';
        code.textContent = JSON.stringify({ expression: expression });
        pre.append(code);
        main.append(pre);
      });
      (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
    });
    await page.waitForFunction(function () {
      return document.querySelectorAll('pre[data-answer="unavailable"]').length === 2 &&
        document.querySelectorAll('.answer-content output').length === 1;
    });
    assert.match(await page.locator('.answer-content output').textContent(), / = 1$/);
  }
});
