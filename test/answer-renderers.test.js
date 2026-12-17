var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function setup(t) {
  var running = await fixture.start(0, { auth: true, mate: true });
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  page.setDefaultTimeout(5000);
  await page.goto(running.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(async function () {
    var markdown = await import('/modules/markdown.js');
    var bubbles = await import('/modules/chat-bubble-renderer.js');
    var store = (await import('/modules/store.js')).store;
    window.renderFence = function (language, source, kind, replay) {
      var row = document.createElement('div');
      row.className = kind || 'msg-assistant';
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-' + language;
      code.textContent = source;
      pre.appendChild(code); row.appendChild(pre);
      document.querySelector('main').replaceChildren(row);
      store.set({ replayingHistory: !!replay });
      markdown.renderMermaidBlocks(row);
      if (row.classList.contains('msg-assistant')) bubbles.addAssistantCopyHandler(row, source);
      return row;
    };
    window.finishReplay = function () {
      store.set({ replayingHistory: false });
      markdown.renderMermaidBlocks(document.querySelector('main'));
    };
  });
  return page;
}

test('answer registry preserves unknown source and dispatches once after replay', async function (t) {
  var page = await setup(t);
  var prompt = require('../lib/answer-renderer-prompt').prompt;
  var formats = [
    'clay-a2ui',
    'vega-lite',
  ];
  var registered = await page.evaluate(async function (names) {
    var registry = await import('/modules/answer-renderers.js');
    return names.filter(function (name) {
      var code = document.createElement('code');
      code.className = 'language-' + name;
      return registry.isRenderedCode(code);
    });
  }, formats);
  assert.deepEqual(registered, formats);
  formats.forEach(function (name) { assert.ok(prompt.split(/\s+/).includes(name), name); });
  var result = await page.evaluate(async function () {
    var registry = await import('/modules/answer-renderers.js');
    return ['mermaid', 'clay-sketch', 'salt', 'plantuml', 'puml', 'clay-a2ui', 'js', 'constructor'].map(function (name) {
      return registry.isRenderedCode(window.renderFence(name, 'source', null, true).querySelector('code'));
    });
  });
  assert.deepEqual(result, [true, true, true, true, true, true, false, false]);
  await page.evaluate(function () { window.renderFence('clay-a2ui', JSON.stringify(window.sample), null, true); });
  assert.equal(await page.locator('main iframe').count(), 0);
  await page.evaluate(function () { window.finishReplay(); window.finishReplay(); });
  await page.getByText('Explore locally', {exact:false}).waitFor();
  assert.equal(await page.locator('main iframe').count(), 1);
});

function chart() {
  return { title: 'Balance', data: { values: [{ day: 'Mon', amount: -3 }, { day: 'Tue', amount: 5 }] },
    mark: 'bar', encoding: { x: { field: 'day', type: 'nominal' }, y: { field: 'amount', type: 'quantitative' } } };
}
test('charts render signed inline values once and refuse remote or executable specifications', async function (t) {
  var page = await setup(t);
  await page.evaluate(function (spec) {
    window.renderFence('vega-lite', JSON.stringify(spec));
    window.finishReplay();
  }, chart());
  await page.locator('.answer-content svg').waitFor();
  assert.equal(await page.locator('.role-mark > *').count(), 2);
  assert.match(await page.locator('.role-mark').innerHTML(), /-3|−3/);
  await page.getByText('Expand', { exact: true }).click();
  assert.equal(await page.locator('dialog[open] svg').count(), 1);
  await page.keyboard.press('Escape');
  for (var invalid of [{ data: { url: '/private' } }, { transform: [{ calculate: '1' }] }, { mark: 'image' }]) {
    await page.evaluate(function (spec) { window.renderFence('vega-lite', JSON.stringify(spec)); }, Object.assign(chart(), invalid));
    await page.locator('pre[data-answer="unavailable"]').waitFor();
  }
  for (var kind of ['msg-user', 'msg-assistant tool-result']) {
    await page.evaluate(function (input) { window.renderFence('vega-lite', JSON.stringify(input.spec), input.kind); }, { spec: chart(), kind: kind });
    assert.equal(await page.locator('pre[data-answer]').count(), 0);
  }
});
