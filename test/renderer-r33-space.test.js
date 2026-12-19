var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  return page;
}

test('explicit geographic readings distinguish short perpendicular routes', async function (t) {
  var page = await openPage(t);
  var values = await page.evaluate(async function () {
    var root = document.createElement('div');
    await (await import('/modules/engineering-space.js')).gis(root,{outputCrs:'EPSG:4326',
      layers:[{name:'E',type:'line',points:[[0,0],[1e-7,0]]},{name:'N',type:'line',points:[[0,0],[0,1e-7]]}]});
    return Array.from(root.querySelectorAll('pre'),function (pre) {
      return pre.textContent.split('\n')[1].split(', ').map(Number);
    });
  });
  assert.deepEqual(values,[[1e-7,0],[0,1e-7]]);
});

test('shortened sky names share stable numbers with both catalogues', async function (t) {
  var page = await openPage(t);
  var values = await page.evaluate(async function () {
    var root = document.createElement('div');
    var objects = ['North Island site A','North Island site B'].map(function (name,i) {
      return {name:name,ra:i*60,dec:0,mag:1};
    });
    (await import('/modules/engineering-space.js')).sky(root,{kind:'sky',epoch:'J2000',source:'Test',objects:objects});
    (await import('/modules/engineering-planets.js')).galactic(root,objects);
    return ['svg text','details > div:not(.answer-table)','td:first-child'].map(function (selector) {
      return Array.from(root.querySelectorAll(selector),function (el) {return el.textContent;}).slice(0,2);
    });
  });
  values.forEach(function (names) {
    assert.equal(names.length,2);
    assert.match(names[0],/^1: North/);
    assert.match(names[1],/^2: North/);
  });
});
