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

test('derivative worker rejects e as the differentiation variable', async function (t) {
  var page = await preview(t);
  assert.equal(await show(page,'academic',{kind:'math',derivative:'e^3',variable:'e'}), false);
  assert.equal(await show(page,'academic',{kind:'math',derivative:'e^x'}), true);
});

test('exact powers and roots detect poles without treating cancelled pi as a factor', async function (t) {
  var page = await preview(t);
  var invalid = ['1/sin(pi*2^2)', '1/cos(pi*sqrt(0.25))', 'tan(pi*2^-1)', 'x/sin(sqrt(4)*pi)'];
  var valid = ['x/sin(0*pi+1)', 'x/sin(pi-pi+1)', 'x/sin(1+pi*0)', 'x/sin(pi+1e-12)', 'x/cos(pi*sqrt(0.25000000001))'];
  for (var expression of invalid.concat(valid)) {
    assert.equal(await show(page,'academic',{kind:'math',derivative:expression}), valid.includes(expression), expression);
  }
});

test('TEI apparatus retains editorial notes with breaks and rejects unrepresented children', async function (t) {
  var page = await preview(t);
  var spec = {kind:'text',tei:'<body><p><app><lem>A</lem><rdg wit="B">C</rdg><note>Keep<lb/><hi>me</hi></note></app></p></body>'};
  assert.equal(await show(page,'academic',spec), true);
  await page.locator('main .answer-content summary').press('Enter');
  assert.deepEqual(await page.locator('main .answer-content details p').allInnerTexts(), ['A → C (B)','Keep\nme']);
  spec.tei = '<body><p><app><lem>A</lem><hi>lost</hi></app></p></body>';
  assert.equal(await show(page,'academic',spec), false);
});

test('a decimal coefficient very close to a whole turn remains distinct in the derivative', async function () {
  var calculate = (await import('../lib/public/modules/academic-calculation.js')).calculate;
  assert.match(calculate({derivative:'x/sin(pi*1.0000000000000001)'}), /1\.0000000000000001/);
  assert.match(calculate({derivative:'x/cos(pi*0.49999999999999999)'}), /0\.49999999999999999/);
});
