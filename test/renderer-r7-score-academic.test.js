var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0, {auth:true, mate:true});
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

async function show(page, rows) {
  return page.evaluate(async function (rows) {
    var api = await import('/modules/academic-reading.js');
    var root = document.querySelector('main');
    root.replaceChildren();
    try {
      api.render(root,{kind:'text',rows:rows});
      return root.innerText;
    } catch (error) { return null; }
  },rows);
}

test('invalid or competing translations never silently discard a supplied reading', async function (t) {
  var page = await openPage(t);
  var invalid = [
    {translation:'Hi',translations:[{text:'Salut'}]}, {translation:'Hi',translations:[]},
    {translations:'Hallo'}, {translations:null}, {translations:[null]}, {translations:[{text:'  '}]},
    {translations:[{text:'Salut',language:false}]}, {translation:0}
  ];
  for (var item of invalid) {
    assert.equal(await show(page,[{original:'Ave',...item}]),null,JSON.stringify(item));
  }
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.className = 'msg-assistant';
    root.innerHTML = '<pre><code class="language-clay-academic"></code></pre>';
    root.querySelector('code').textContent = JSON.stringify({kind:'text',rows:[{original:'Ave',translation:'Hi',translations:[]}]});
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(root);
  });
  await page.locator('main pre[data-answer="unavailable"]').waitFor();
  assert.match(await page.locator('main pre').textContent(),/Hi/);
});

test('untranslated rows, empty lists and both translation formats work independently', async function (t) {
  var page = await openPage(t);
  var original = await show(page,[{original:'Ave'},{original:'Vale',translations:[]}]);
  assert.match(original,/Ave/);
  assert.match(original,/Vale/);
  assert.doesNotMatch(original,/Hide translations/);
  var text = await show(page,[{original:'A',translation:'Hello'},{original:'B',translations:[{text:'Salut',language:'fr'},{text:'Hallo'}]}]);
  assert.match(text,/Hello/);
  assert.match(text,/\[fr\] Salut/);
  assert.match(text,/Hallo/);
  await page.getByRole('button',{name:'Hide translations'}).press('Enter');
  assert.doesNotMatch(await page.locator('main').innerText(),/Hello|Salut|Hallo/);
});
