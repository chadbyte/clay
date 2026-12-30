var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var fixture = require('./fixtures/a2ui-server.cjs');

async function preview(t, language, data) {
  var running = await fixture.start(0, { auth: true, mate: true });
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  page.setDefaultTimeout(6000);
  await page.goto(running.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(async function (input) {
    var markdown = await import('/modules/markdown.js');
    var row = document.createElement('div');
    row.className = 'msg-assistant';
    var pre = document.createElement('pre');
    var code = document.createElement('code');
    code.className = 'language-' + input.language;
    code.textContent = JSON.stringify(input.data);
    pre.appendChild(code);
    row.appendChild(pre);
    document.querySelector('main').replaceChildren(row);
    markdown.renderMermaidBlocks(row);
  }, { language: language, data: data });
  return page;
}

test('grid sorts exact decimal strings with numbers and exports the filtered order', async function (t) {
  var rows = [['9007199254740993'], [9007199254740992], ['-9007199254740992'], ['-9007199254740993'],
    ['1.00000000000000001'], [1], ['.10e1'], ['1e-400'], [0], ['9.0071992547409925e15'], ['unknown']];
  var page = await preview(t, 'clay-grid', { title: 'Measurements', columns: ['Amount'], rows: rows });
  var heading = page.getByRole('button', { name: /Amount/ });
  var cells = page.locator('tbody td');
  await heading.click();
  assert.deepEqual(await cells.allTextContents(), ['-9007199254740993', '-9007199254740992', '0', '1e-400',
    '1', '.10e1', '1.00000000000000001', '9007199254740992', '9.0071992547409925e15', '9007199254740993', 'unknown']);
  await heading.click();
  await page.getByRole('searchbox').fill('900719925474099');
  assert.deepEqual(await cells.allTextContents(), ['9007199254740993', '9007199254740992', '-9007199254740992', '-9007199254740993']);
  var download = page.waitForEvent('download');
  await page.getByText('Download CSV').click();
  var csv = fs.readFileSync(await (await download).path(), 'utf8');
  assert.equal(csv, '"Amount"\r\n"9007199254740993"\r\n"9007199254740992"\r\n"\'-9007199254740992"\r\n"\'-9007199254740993"');
});

test('GeoJSON maintains linear polygon opacity across an overflowing finite range', async function (t) {
  var features = [-1e308, -5e307, 0, 5e307, 1e308].map(function (value, i) {
    return { type: 'Feature', properties: { value: value }, geometry: { type: 'Polygon',
      coordinates: [[[i,0],[i+1,0],[i+1,1],[i,1],[i,0]]] } };
  });
  var page = await preview(t, 'geojson', { type: 'FeatureCollection', features: features });
  var paths = page.locator('.answer-content svg path');
  await paths.first().waitFor();
  var opacity = await paths.evaluateAll(function (items) {
    return items.map(function (path) { return Number(path.getAttribute('fill-opacity')); });
  });
  assert.equal(opacity.length, features.length);
  opacity.forEach(function (value, i) {
    assert.ok(Math.abs(value - 0.18 * (i + 1)) < 1e-12, 'polygon ' + i + ' opacity ' + value);
  });
});
