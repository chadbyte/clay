var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function disclosures(page) {
  var session = await page.context().newCDPSession(page);
  var tree = await session.send('Accessibility.getFullAXTree');
  await session.detach();
  return tree.nodes.filter(function (node) {
    return node.role.value === 'DisclosureTriangle' && node.name.value.includes('unchanged lines');
  }).map(function (node) { return node.name.value; });
}

test('equal sized diff folds identify original ranges after insertion and layout changes', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  var spec = { kind: 'diff', before: 'a\nb\nc\nd\ne\nf', after: 'a\nb\nc\nx\nd\ne\nf' };
  await page.evaluate(async function (data) {
    var row = document.querySelector('main');
    row.className = 'msg-assistant';
    var pre = document.createElement('pre');
    var code = document.createElement('code');
    code.className = 'language-clay-specialised';
    code.textContent = JSON.stringify(data);
    pre.append(code);
    row.replaceChildren(pre);
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(row);
  }, spec);
  var folds = page.locator('summary').filter({ hasText: '3 unchanged lines' });
  await folds.first().waitFor();
  var expected = ['3 unchanged lines, original lines 1–3', '3 unchanged lines, original lines 4–6'];
  assert.deepEqual(await disclosures(page), expected);
  await folds.last().press('Enter');
  assert.equal(await page.locator('details[open]').filter({ hasText: '3 unchanged lines' }).count(), 1);
  await page.getByRole('button', { name: 'Side by side' }).click();
  await page.getByRole('button', { name: 'Show unchanged' }).click();
  assert.equal(await folds.count(), 0);
  await page.getByRole('button', { name: 'Fold unchanged' }).click();
  assert.deepEqual(await disclosures(page), expected);
});
