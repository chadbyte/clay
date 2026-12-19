var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function preview(t, spec) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(async function (data) {
    var root = document.querySelector('main');
    root.className = 'msg-assistant';
    root.innerHTML = '<pre><code class="language-clay-academic"></code></pre>';
    root.querySelector('code').textContent = JSON.stringify(data);
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(root);
  },spec);
  return page;
}

test('TEI keeps lemma witnesses on every reading and on standalone lemmas', async function (t) {
  var page = await preview(t,{kind:'text',tei:'<body><p><app><lem wit="#A #C">Ave</lem>' +
    '<rdg wit="#B">Salve</rdg><rdg wit="#B">Vale</rdg></app></p>' +
    '<p><app><lem wit="#A">Pax</lem></app></p></body>'});
  var notes = page.locator('main details').filter({hasText:'Notes and variants'});
  await notes.first().locator('summary').press('Enter');
  var text = await notes.first().innerText();
  assert.match(text,/Ave \(#A #C\) → Salve \(#B\)/);
  assert.match(text,/Ave \(#A #C\) → Vale \(#B\)/);
  await notes.nth(1).locator('summary').press('Enter');
  assert.match(await notes.nth(1).innerText(),/Pax \(#A\)/);
});

test('note controls name their passage even with repeated locations and counts', async function (t) {
  var page = await preview(t,{kind:'text',rows:[
    {original:'One',location:'p',notes:['A']},
    {original:'Two',location:'p',notes:['B']}
  ]});
  var controls = page.getByText('Notes and variants (1)',{exact:true});
  await controls.first().waitFor();
  assert.equal(await controls.count(),2);
  for (var i = 0; i < 2; i++) {
    var control = controls.nth(i);
    assert.equal(await control.getAttribute('aria-label'),'Notes and variants (1), passage ' + (i+1));
    await control.press('Enter');
    await page.getByText(i ? 'B' : 'A',{exact:true}).waitFor();
  }
});
