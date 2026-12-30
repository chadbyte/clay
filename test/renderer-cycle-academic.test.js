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

test('derivative worker refuses trig poles and zero divisors but accepts small nonzero terms', async function (t) {
  var page = await preview(t);
  var invalid = ['1/sin(pi)', 'x/cos(-pi/2)', '1/tan(2*pi)', 'tan(3*pi/2)+x', 'x/sin(pi+pi)',
    'tan(-0.5*pi)', 'x/sin(pi/3+2*pi/3)', 'x/(cos(pi)+1)'];
  var valid = ['x/sin(1e-18)', 'x/1e-20', 'x/cos(pi/2+1e-12)', 'x/sin(3.141592653589793)', 'tan(pi/4)'];
  for (var expression of invalid.concat(valid)) {
    await page.evaluate(function (source) { window.showPreview('academic', { kind: 'math', derivative: source }); }, expression);
    var result = page.locator('main .answer-content output, main pre[data-answer=unavailable]');
    await result.waitFor({ state: 'attached' });
    var tag = await result.evaluate(function (el) { return el.localName; });
    assert.equal(tag, invalid.includes(expression) ? 'pre' : 'output', expression);
  }
});

test('TEI breaks survive nested emphasis, translations, notes and apparatus readings', async function (t) {
  var page = await preview(t);
  await page.evaluate(function () {
    window.showPreview('academic', { kind: 'text', tei: '<body><p><hi>A<lb/>B</hi>' +
      '<app><lem>C<lb/>D</lem><rdg wit="W"><hi>E<lb/>F</hi></rdg></app>' +
      '<seg type="translation"><emph>G<lb/>H</emph></seg><note>I<lb/>J</note></p></body>' });
  });
  await page.locator('main .answer-content summary').click();
  assert.deepEqual(await page.locator('main .answer-content p').allInnerTexts(),
    ['A\nBC\nD', 'G\nH', 'C\nD → E\nF (W)', 'I\nJ']);
});

test('duplicate TEI lemmas fall back to source without dropping text', async function (t) {
  var page = await preview(t);
  await page.evaluate(function () {
    window.showPreview('academic', { kind: 'text', tei: '<body><p><app><lem>A</lem><lem>B</lem></app></p></body>' });
  });
  var result = page.locator('main .answer-content, main pre[data-answer=unavailable]');
  await result.waitFor();
  assert.equal(await result.getAttribute('data-answer'), 'unavailable');
  assert.match(await result.textContent(), /<lem>B<\/lem>/);
});
