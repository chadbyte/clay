var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var running = await fixture.start(0, { auth: true, mate: true });
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(running.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

for (var mode of ['initial', 'switch', 'remove']) checkLifetime(mode);

function checkLifetime(mode) {
  test('A2UI releases delayed preview reservations on ' + mode, async function (t) {
    var page = await openPage(t);
    var doc = JSON.parse(JSON.stringify(fixture.sample));
    doc.view = { language: 'clay-grid', path: '/choice', cases: [
      { value: 'pilot', spec: { title: 'Teams', columns: ['Region'], rows: [['North']] } },
      { value: 'all', spec: { title: 'Teams', columns: ['Region'], rows: [['South']] } }
    ] };
    var release;
    var gate = new Promise(function (resolve) { release = resolve; });
    await page.route('**/modules/answer-grid.js', async function (route) {
      await gate;
      await route.continue();
    });
    var loading = page.waitForRequest('**/modules/answer-grid.js');
    await page.evaluate(function (value) { window.render(value); }, doc);
    await loading;
    if (mode === 'switch') await page.frameLocator('iframe').getByText('Everyone', { exact:true }).click();
    if (mode === 'remove') await page.locator('main').evaluate(function (main) { main.replaceChildren(); });
    release();
    if (mode !== 'remove') {
      await page.getByRole('cell', { name:mode === 'switch' ? 'South' : 'North' }).waitFor();
      await page.locator('main').evaluate(function (main) { main.replaceChildren(); });
    }
    await page.waitForFunction(async function () {
      var resources = await import('/modules/answer-registry/resources.js');
      var limits = (await import('/modules/answer-registry/catalog.js')).hostLimits;
      try {
        resources.reserve(null, limits.liveBytes, limits.liveElements)();
        return true;
      } catch (error) { return false; }
    });
    assert.equal(await page.locator('.answer-view').count(), 0);
  });
}

test('SMILES discovery matches character, atom and digit limits', async function (t) {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var limits = catalog.entries.find(function (entry) { return entry.id === 'smiles'; }).constraints;
  assert.deepEqual([limits.characters, limits.atoms, limits.digits], [160, 64, 16]);
  var page = await openPage(t);
  for (var text of ['C'.repeat(161), 'C'.repeat(65), 'C1CC1'.repeat(9), '  C1CC1\n']) {
    await page.evaluate(async function (source) {
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-smiles';
      code.textContent = source;
      pre.append(code);
      row.append(pre);
      document.querySelector('main').replaceChildren(row);
      (await import('/modules/answer-renderers.js')).renderAnswerBlocks(row);
    }, text);
    await page.locator(text.startsWith(' ') ? '.answer-view' : 'pre[data-answer="unavailable"]').waitFor();
  }
});
