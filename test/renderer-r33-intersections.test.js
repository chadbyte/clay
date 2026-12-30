var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

async function preview(page, language, spec) {
  await page.evaluate(async function (args) {
    var api = await import('/modules/answer-view.js');
    var catalog = await import('/modules/answer-registry/catalog.js');
    var entry = catalog.languages.get(args.language);
    document.querySelector('main').replaceChildren(await api.buildAnswerView(entry, JSON.stringify(args.spec), true));
  }, {language, spec});
}

async function crossing(t, points, first, second) {
  var page = await openPage(t);
  var objects = points.map(function (p,i) {
    return {type:i === 1 ? 'freePoint' : 'point', id:'ABCD'[i], x:p[0], y:p[1]};
  });
  await preview(page, 'clay-academic', {kind:'geometry', objects:objects.concat([
    first, second,
    {type:'intersection',id:'P',first:first.id,second:second.id},
    {type:'intersection',id:'Q',first:second.id,second:first.id},
    {type:'measurement',id:'AP',points:['A','P']},
    {type:'measurement',id:'BP',points:['B','P']},
    {type:'measurement',id:'PQ',points:['P','Q']}
  ])});
  return page;
}

async function move(page, axis, value) {
  var field = page.getByLabel('Point ' + axis, {exact:true});
  await field.fill(String(value));
  await field.press('Enter');
}

async function check(page, expected) {
  var readings = page.locator('.geometry-measurements output');
  assert.deepEqual(await readings.allTextContents(), expected);
  if (expected[0] !== 'Undefined') {
    var coords = await page.locator('clay-geometry-board').evaluate(function (host) {
      return host._geometryBoard.objectsList.filter(function (o) {
        return o.name === 'P' || o.name === 'Q';
      }).map(function (o) { return o.coords.usrCoords; });
    });
    assert.equal(coords.length,2);
    assert.equal(coords[0][0],1);
    assert.deepEqual(coords[0],coords[1]);
  }
}

var invalid = ['Undefined','Undefined','Undefined'];

test('near-parallel lines give Cartesian crossings in both orders, including after parallelism', async function (t) {
  var page = await crossing(t, [[0,0],[1,0],[0,1e-7],[1,-1e-7]],
    {type:'line',id:'L',points:['B','A']}, {type:'line',id:'M',points:['C','D']});
  await check(page,['0.500','0.500','0.000']);
  await move(page,'y',-2e-7);
  await check(page,invalid);
  await move(page,'y',0);
  await check(page,['0.500','0.500','0.000']);
});

test('a decimal segment and a line through its moving endpoint meet exactly there', async function (t) {
  var page = await crossing(t, [[0.1,0.2],[0.3,0.4],[1,0]],
    {type:'segment',id:'S',points:['A','B']}, {type:'line',id:'L',points:['B','C']});
  await check(page,['0.283','0.000','0.000']);
  await move(page,'x',0.5);
  await check(page,['0.447','0.000','0.000']);
  await move(page,'x',0.3);
  await check(page,['0.283','0.000','0.000']);
});

test('reversed segments distinguish a near miss from a shared endpoint and an interior crossing', async function (t) {
  var page = await crossing(t, [[0,0],[1,0],[1,-1],[1,1]],
    {type:'segment',id:'S',points:['B','A']}, {type:'segment',id:'T',points:['D','C']});
  await check(page,['1.000','0.000','0.000']);
  await move(page,'x',0.9999999999999999);
  await check(page,invalid);
  await move(page,'x',0);
  await check(page,invalid);
  await move(page,'x',1.0000000000000002);
  await check(page,['1.000','2e-16','0.000']);
});
