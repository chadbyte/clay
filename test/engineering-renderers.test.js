var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var fixture = require('./fixtures/a2ui-server.cjs');

function image() {
  var cards = ['SIMPLE  = T', 'BITPIX  = 16', 'NAXIS   = 2', 'NAXIS1  = 2', 'NAXIS2  = 1', 'BSCALE  = 2', 'BZERO   = 1', 'END'];
  var file = Buffer.alloc(5760);
  file.write(cards.map(function (s) { return s.padEnd(80); }).join('').padEnd(2880));
  file.writeInt16BE(-1, 2880);
  file.writeInt16BE(2, 2882);
  return {kind:'fits', source:'Test', base64:file.toString('base64')};
}

test('engineering chat examples render, respond locally and reject invalid data', async function (t) {
  var running = await fixture.start(0);
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(running.url);
  var examples = fs.readFileSync(require.resolve('../lib/bundled-skills/clay-renderers/engineering.md'), 'utf8')
    .match(/^    \{.*$/gm).map(function (line) { return JSON.parse(line); });
  assert.equal(examples.length, 7);
  async function show(spec) {
    await page.evaluate(async function (data) {
      var api = await import('/modules/answer-renderers.js');
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-clay-engineering';
      code.textContent = JSON.stringify(data);
      pre.appendChild(code);
      row.appendChild(pre);
      document.querySelector('main').replaceChildren(row);
      api.renderAnswerBlocks(row);
    }, spec);
  }
  for (var item of examples.concat(image())) {
    await show(item);
    await page.locator('main .answer-content svg, main canvas').first().waitFor();
    if (item.kind === 'timing') {
      await page.getByLabel('Sample').press('ArrowRight');
      assert.match(await page.locator('output').innerText(), /CLK 1/);
    }
    if (item.kind === 'gis') {
      await page.getByLabel(/Route.*89\.958 km/).uncheck();
      assert.equal(await page.locator('polyline').isVisible(), false);
    }
    if (item.kind === 'cad') {
      await page.locator('label').filter({hasText: /^X /}).first().locator('input').press('ArrowRight');
      assert.match(await page.locator('output').first().innerText(), /61 mm/);
      await page.getByText('Horizontal section · XZ').click();
      await page.getByLabel('Section Y').press('ArrowRight');
      assert.ok(await page.locator('details svg path').count());
    }
    if (item.kind === 'planets') {
      var before = await page.locator('table').innerText();
      assert.match(before, /Mars/);
      await page.getByLabel(/Days from/).press('ArrowRight');
      assert.notEqual(await page.locator('table').innerText(), before);
      assert.match(await page.locator('main small').innerText(), /2025-01-02/);
    }
    if (item.kind === 'fits') assert.match(await page.locator('main small').innerText(), /-1 to 5/);
  }
  for (var bad of [{kind:'planets',utc:'2025-02-31T00:00:00Z',bodies:['Mars']}, {kind:'fits',base64:'AAAA'}, {kind:'circuit',parts:[{type:'constructor'}],wires:[[0,0,1,1]]},
    {kind:'gis',layers:[{type:'points',name:'Bad',points:[[0,90]]}]}, {kind:'timing',signals:[{name:'Bad',bits:'1'.repeat(97)}]}]) {
    await show(bad);
    await page.locator('pre[data-answer="unavailable"]').waitFor();
  }
});

test('FITS image extensions, gzip, blank pixels and bounded decompression', async function () {
  var decode = (await import('../lib/public/modules/engineering-fits-data.js')).decode;
  var gzip = require('node:zlib').gzipSync;
  function header(cards) {
    return Buffer.from(cards.concat('END').map(function (c) { return c.padEnd(80); }).join('').padEnd(2880));
  }
  var primary = header(['SIMPLE  = T','BITPIX  = 8','NAXIS   = 0',"DATE-OBS= '2025-06-03'",'EXTEND  = T' ]);
  function extension(bits) {
    return header(["XTENSION= 'IMAGE   '",'BITPIX  = '+bits,'NAXIS   = 2','NAXIS1  = 2','NAXIS2  = 1','PCOUNT  = 0','GCOUNT  = 1','BLANK   = -1', bits === 32 ? 'MJD-OBS = 60123.5' : 'COMMENT second image' ]);
  }
  var integer = Buffer.alloc(2880), float = Buffer.alloc(2880);
  integer.writeInt32BE(-1);
  integer.writeInt32BE(513,4);
  float.writeFloatBE(-2.25);
  float.writeFloatBE(7.5,4);
  var file = Buffer.concat([primary,extension(32),integer,extension(-32),float]);
  var first = await decode(file.toString('base64'));
  assert.equal(first.hdu,1);
  assert.equal(first.observation,'MJD 60123.5');
  assert.ok(Number.isNaN(first.pixels[0]));
  assert.equal(first.pixels[1],513);
  var second = await decode(gzip(file).toString('base64'),2);
  assert.equal(second.observation,'Primary header · 2025-06-03');
  assert.deepEqual(Array.from(second.pixels),[-2.25,7.5]);
  await assert.rejects(decode(file.toString('base64'),3));
  await assert.rejects(decode(file.subarray(0,-80).toString('base64'),2));
  await assert.rejects(decode(gzip(Buffer.alloc(1048577)).toString('base64')), /Invalid engineering data/);
});

test('schematic terminals, a box midsection and J2000 Sun agree with reference geometry', async function (t) {
  var running = await fixture.start(0);
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(running.url);
  function show(spec) {
    return page.evaluate(async function (value) {
      var api = await import('/modules/engineering-index.js');
      var root = document.querySelector('main');
      root.replaceChildren();
      await api.render(root, JSON.stringify(value));
    },spec);
  }
  var names = ['resistor','capacitor','battery','diode','switch','and','or','not'];
  await show({kind:'circuit',parts:names.map(function (type,i) {
    return {type:type,x:60+75*i,y:120};
  }),wires:[[90,120,105,120]]});
  assert.deepEqual(await page.locator('main path title').allTextContents(),names);
  var ends = await page.evaluate(function () {
    var paths = document.querySelectorAll('main path'), wire = document.querySelector('main line');
    return [paths[0].getPointAtLength(paths[0].getTotalLength()).x+60, Number(wire.getAttribute('x1')),
      paths[1].getPointAtLength(0).x+135,Number(wire.getAttribute('x2'))];
  });
  assert.deepEqual(ends,[90,90,105,105]);
  await show({kind:'cad',title:'Block',parts:[{type:'box',size:[60,10,40]}]});
  await page.locator('main summary').click();
  var box = await page.locator('main details svg path').evaluate(function (path) {
    var bounds = path.getBBox();
    return [bounds.width,bounds.height];
  });
  assert.deepEqual(box,[60,40]);
  await show({kind:'planets',utc:'2000-01-01T12:00:00Z',bodies:['Sun']});
  var cells = (await page.locator('main td').allTextContents()).slice(1).map(Number);
  assert.ok(Math.abs(cells[0]-281.28)<0.02 && Math.abs(cells[1]+23.03)<0.02 && Math.abs(cells[2]-.98333)<.0001,JSON.stringify(cells));
});
