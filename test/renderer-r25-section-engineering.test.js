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
    root.innerHTML = '<pre><code class="language-clay-engineering"></code></pre>';
    root.querySelector('code').textContent = JSON.stringify(data);
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(root);
  },spec);
  return page;
}

async function cutControls(t, first, second) {
  var page = await preview(t, { kind: 'cad', title: 'Faces', parts: [first, second].map(function (y) {
    return { type: 'box', size: [1, 1, 1], position: [0, y, 0] };
  }) });
  await page.getByText('Horizontal section · XZ', { exact: true }).click();
  var slider = page.getByLabel('Section Y');
  var exact = page.getByLabel('Cut at (mm)');
  var paths = page.locator('main details[open] svg path');
  var output = page.locator('main details[open] output');
  async function move(percent) {
    await slider.evaluate(function (input, value) {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, percent);
  }
  async function type(value) {
    await exact.fill(value);
    await exact.press('Enter');
  }
  return { slider, exact, paths, output, move, type };
}

test('keyboard slider and exact input reach the same lower face', async function (t) {
  var cut = await cutControls(t, 0.8, -3.2);
  await cut.move(79.99);
  assert.equal(await cut.paths.count(), 0);
  await cut.slider.press('ArrowRight');
  assert.equal(await cut.exact.inputValue(), '0.3');
  assert.equal(await cut.paths.count(), 1);
  var outline = await cut.paths.getAttribute('d');
  await cut.type('0.29999999999999993');
  assert.equal(await cut.paths.count(), 0);
  assert.equal(await cut.output.innerText(), '0.29999999999999993 mm · No intersection');
  await cut.type('0.3');
  assert.equal(await cut.paths.getAttribute('d'), outline);
});

test('mirrored upper face includes its boundary and excludes the next slider step', async function (t) {
  var cut = await cutControls(t, -0.8, 3.2);
  await cut.move(20);
  assert.equal(await cut.paths.count(), 1);
  assert.equal(await cut.exact.inputValue(), '-0.3');
  await cut.slider.press('ArrowRight');
  assert.equal(await cut.paths.count(), 0);
  assert.equal(await cut.output.innerText(), '-0.2995 mm · No intersection');
});

test('an exterior slider stop stays distinct from a nearby decimal face', async function (t) {
  var cut = await cutControls(t, 0.8, -3.200000000000001);
  await cut.move(80);
  assert.equal(await cut.paths.count(), 0);
  assert.equal(await cut.exact.inputValue(), '0.2999999999999998');
  assert.equal(await cut.output.innerText(), '0.2999999999999998 mm · No intersection');
  await cut.type('0.3');
  assert.equal(await cut.paths.count(), 1);
});
