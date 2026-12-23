var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function disclosures(page) {
  var session = await page.context().newCDPSession(page);
  var tree = await session.send('Accessibility.getFullAXTree');
  await session.detach();
  return tree.nodes.filter(function (node) {
    return node.role.value === 'DisclosureTriangle' && node.name.value.includes('PPPP');
  }).map(function (node) { return node.name.value; });
}

test('long cells keep distinct source coordinates after sorting and filtering', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  var long = 'P'.repeat(101);
  var spec = { title: 'Cases', columns: ['Case', 'Text', 'Copy'], rows: [
    ['Beta', long + 'a', long + 'b'], ['Alpha', long + 'c', long + 'd']
  ] };
  await page.evaluate(async function (data) {
    var row = document.querySelector('main');
    row.className = 'msg-assistant';
    var pre = document.createElement('pre');
    var code = document.createElement('code');
    code.className = 'language-clay-grid';
    code.textContent = JSON.stringify(data);
    pre.append(code);
    row.replaceChildren(pre);
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(row);
  }, spec);
  var cells = page.locator('tbody summary');
  await cells.first().waitFor();
  var preview = 'P'.repeat(80) + '…';
  function labels(row) {
    return ['Source row ' + row + ', Text: ' + preview, 'Source row ' + row + ', Copy: ' + preview];
  }
  assert.deepEqual(await disclosures(page), labels(1).concat(labels(2)));
  await cells.first().press('Enter');
  await page.getByRole('button', { name: 'Case', exact: true }).click();
  assert.deepEqual(await disclosures(page), labels(2).concat(labels(1)));
  await page.getByRole('searchbox').fill('Beta');
  assert.deepEqual(await disclosures(page), labels(1));
  assert.equal(await page.locator('tbody details[open] div').innerText(), long + 'a');
  assert.equal(await cells.first().innerText(), preview);
});
