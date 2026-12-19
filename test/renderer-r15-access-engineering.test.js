var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function preview(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

async function timing(page, signals) {
  await page.evaluate(async function (signals) {
    var main = document.querySelector('main');
    main.innerHTML = '<div class="msg-assistant"><pre><code class="language-clay-engineering"></code></pre></div>';
    main.querySelector('code').textContent = JSON.stringify({kind:'timing',signals});
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
  },signals);
  await page.locator('main output').waitFor();
}

test('composed timing collisions have stable signal numbers in the trace and keyboard readings', async function (t) {
  var page = await preview(t);
  await timing(page,[{name:'A',bus:['idle','B 1',' B   0 ']},{name:'A B',bits:'010'}]);
  var slider = page.getByRole('slider',{name:'Sample'});
  var output = page.locator('main output');
  assert.equal(await output.innerText(),'1 · A idle (Signal 1), A B 0 (Signal 2)');
  assert.deepEqual(await page.locator('main svg text[x="8"]').allTextContents(),['A (Signal 1)','A B (Signal 2)']);
  await slider.press('ArrowRight');
  assert.match(await output.ariaSnapshot(),/A B 1 \(Signal 1\), A B 1 \(Signal 2\)/);
  await slider.press('End');
  assert.match(await output.ariaSnapshot(),/A B 0 \(Signal 1\), A B 0 \(Signal 2\)/);
});

test('collapsed whitespace alone triggers numbering and ordinary signals stay compact', async function (t) {
  var page = await preview(t);
  await timing(page,[{name:'A',bus:[' B   1 ']},{name:'A B',bits:'1'}]);
  assert.match(await page.locator('main output').ariaSnapshot(),/A B 1 \(Signal 1\), A B 1 \(Signal 2\)/);
  await timing(page,[{name:'CLK',bits:'1'},{name:'DATA',bus:['0xA']}]);
  assert.equal(await page.locator('main output').innerText(),'1 · CLK 1, DATA 0xA');
});
