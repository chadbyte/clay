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

async function show(page, language, spec) {
  await page.evaluate(function (args) { window.showPreview(args[0], args[1]); }, [language, spec]);
  var result = page.locator('main .answer-content, main pre[data-answer=unavailable]').first();
  await result.waitFor({state:'attached'});
  return await result.getAttribute('data-answer') !== 'unavailable';
}

test('equations recognise exact trig singularities without snapping nearby values', async function (t) {
  var page = await preview(t);
  for (var expression of ['1/sin(pi)', 'tan(-pi/2)', '1/cos(pi*sqrt(0.25))', '1/sin(pi*2^2)', '1/sin(k*pi)']) {
    assert.equal(await show(page,'equation',{expression:expression, variables:{k:3}}), false, expression);
  }
  var evaluate = (await import('../lib/public/modules/answer-expression.js')).evaluate;
  assert.equal(evaluate('cos(pi/2)'), 0);
  assert.equal(evaluate('sin(0*pi+1)'), Math.sin(1));
  assert.equal(evaluate('sin(pi-pi+1)'), Math.sin(1));
  assert.equal(evaluate('sin(3.141592653589793)'), Math.sin(Math.PI));
  for (var valid of ['1/sin(pi+0.000000000001)', 'tan(pi/2-0.0000001)', '1/sin(pi*0.9999999999999999)']) {
    assert.ok(Number.isFinite(evaluate(valid)), valid);
  }
});

test('adaptive function samples reach the chart without using the inline row limit', async function (t) {
  var page = await preview(t);
  for (var frequency of [15, 65]) {
    var spec = {title:'Wave',kind:'function',expression:'sin(k*x)',parameters:{k:frequency},min:0,max:6.28};
    assert.equal(await show(page,'plot',spec), true);
    var path = await page.locator('main .role-mark path').first().getAttribute('d');
    assert.ok(path.split('L').length > (frequency === 15 ? 700 : 2900));
  }
  assert.equal(await show(page,'plot',{title:'Too many',kind:'histogram',values:Array(501).fill(1)}), false);
});

test('heatmaps reject repeated cells and allow distinct label pairs', async function (t) {
  var page = await preview(t);
  var spec = {kind:'heatmap',title:'H',values:[['A','B',0],['A','B',10]]};
  assert.equal(await show(page,'plot',spec), false);
  spec.values = [['A,B','C',0],['A','B,C',10]];
  assert.equal(await show(page,'plot',spec), true);
});

test('vector values are readable by keyboard including signed and zero components', async function (t) {
  var page = await preview(t);
  var spec = {title:'Wind',kind:'vector',values:[[1,-2,-3,4],[0,0,0,0]]};
  assert.equal(await show(page,'plot',spec), true);
  var summary = page.locator('main .answer-content summary');
  assert.equal(await summary.count(), 1);
  await summary.press('Enter');
  var table = page.getByRole('table',{name:'Vector values'});
  assert.deepEqual(await table.getByRole('columnheader').allTextContents(), ['Start X','Start Y','Change in X','Change in Y']);
  assert.deepEqual(await table.getByRole('cell').allTextContents(), ['1','-2','-3','4','0','0','0','0']);
});
