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

test('derivatives distinguish exact cancellations and nested turns from nearby angles', async function (t) {
  var page = await preview(t);
  var invalid = ['1/sin(pi+e-e)', '1/sin(pi*sqrt(2)/sqrt(2))', '1/sin(pi+1-1)', '1/sin(pi*cos(0))', 'tan((pi+3)/2-1.5)',
    '1/cos(pi*sin(pi/2)/2)', '1/sin(2*(pi-0.3)+0.6)', '1/sin(pi^2+pi-pi^2)',
    '1/sin(pi*cos(pi-pi))', '1/sin(pi+0.1+0.2-0.3)'];
  var valid = ['1/sin(pi+1-0.9999999999999999)', '1/sin(pi*cos(0)+1e-12)',
    'tan((pi+3)/2-1.500000000001)', '1/sin(pi+1-pi)', '1/cos(pi*sin(0))'];
  var failed = [];
  for (var formula of invalid.concat(valid)) {
    var rendered = await show(page, 'academic', {kind:'math', derivative:formula});
    if (rendered !== valid.includes(formula)) failed.push(formula);
  }
  assert.deepEqual(failed, []);
});

test('TEI refuses unrepresented structure, text and non-empty line breaks', async function (t) {
  var page = await preview(t);
  var invalid = ['<p>A</p><note>lost</note>', 'lost<p>A</p>', '<div><p>A</p>lost</div>',
    '<hi><p>A</p></hi>', '<p>A<lb>lost</lb></p>', '<p>A<note>B<lb><hi>C</hi></lb></note></p>',
    '<p>A<lb> </lb></p>', '<p>A</p><app><lem>B</lem></app>', '<body><p>A</p></body>',
    '<p>A</p><seg type="translation">B</seg>', '<p>A</p><lb/>'];
  var accepted = [];
  for (var body of invalid) {
    if (await show(page,'academic',{kind:'text',tei:'<body>' + body + '</body>'})) accepted.push(body);
  }
  assert.deepEqual(accepted, []);
  var xml = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body> <div><div><p>A<hi><lb/>B</hi></p></div></div> </body></text></TEI>';
  assert.equal(await show(page,'academic',{kind:'text',tei:xml}), true);
  assert.equal(await page.locator('main .answer-content p').first().innerText(), 'A\nB');
});
