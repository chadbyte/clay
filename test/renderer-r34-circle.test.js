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

async function show(page, points, curves, first, second) {
  var objects = Object.entries(points).map(function (entry) {
    var p = entry[1];
    return {type:p[2] ? 'freePoint' : 'point', id:entry[0], x:p[0], y:p[1]};
  });
  await preview(page,'clay-academic',{kind:'geometry',objects:objects.concat(curves,[
    {type:'intersection',id:'P',first,second},
    {type:'intersection',id:'Q',first,second,index:1},
    {type:'measurement',id:'BP',points:['B','P']},
    {type:'measurement',id:'BQ',points:['B','Q']},
    {type:'measurement',id:'PQ',points:['P','Q']}
  ])});
}

async function move(page, x) {
  var field = page.getByLabel('Point x',{exact:true});
  await field.fill(String(x));
  await field.press('Enter');
}

async function check(page, expected) {
  assert.deepEqual(await page.locator('.geometry-measurements output').allTextContents(),expected);
}

async function positions(page) {
  return page.locator('clay-geometry-board').evaluate(function (host) {
    return ['P','Q'].map(function (id) {
      var point = host._geometryBoard.select(id);
      return [point.X() + 0,point.Y() + 0];
    });
  });
}

var ring = {type:'circle',id:'K',center:'A',through:'B'};
var missing = ['Undefined','Undefined','Undefined'];
var tangent = ['0.000','0.000','0.000'];

test('oblique tangency is exact and a moving line can miss, cross and return', async function (t) {
  var page = await openPage(t);
  await show(page,{A:[0,0], B:[1,1], C:[0,2], D:[2,0,true]},
    [ring,{type:'line',id:'L',points:['C','D']}],'L','K');
  await check(page,tangent);
  await move(page,2.0000000000000004);
  await check(page,missing);
  await move(page,1.9999999999999998);
  var pair = await positions(page);
  assert.ok(pair[0][0] > pair[1][0]);
  await move(page,2);
  await check(page,tangent);
});

test('a tiny segment includes its endpoint only, independent of parent order', async function (t) {
  var page = await openPage(t);
  for (var reverse of [false,true]) {
    await show(page,{A:[0,0], B:[1e-8,0], C:[1e-8,0,true]},
      [ring,{type:'segment',id:'S',points:reverse ? ['C','A'] : ['A','C']}],
      reverse ? 'K' : 'S',reverse ? 'S' : 'K');
    var expected = reverse ? ['Undefined','0.000','Undefined'] : ['0.000','Undefined','Undefined'];
    await check(page,expected);
    await move(page,9.999999999999999e-9);
    await check(page,missing);
    await move(page,1.0000000000000002e-8);
    await check(page,expected);
  }
});

test('circle pairs distinguish internal and external tangency, nesting and near misses', async function (t) {
  var page = await openPage(t);
  var curves = [ring,{type:'circle',id:'H',center:'C',through:'D'}];
  await show(page,{A:[0,0], B:[2,0], C:[3,0], D:[4,0,true]},curves,'K','H');
  await check(page,tangent);
  await move(page,3.9999999999999996);
  await check(page,missing);
  await move(page,4.000000000000001);
  var pair = await positions(page);
  assert.ok(pair[0][1] < 0 && pair[1][1] > 0);
  await move(page,4);
  await check(page,tangent);
  await show(page,{A:[0,0], B:[2,0], C:[1,0], D:[2,0,true]},curves,'K','H');
  await check(page,tangent);
  await move(page,1.9999999999999998);
  await check(page,missing);
  await move(page,3);
  var height = Math.sqrt(3.75);
  assert.deepEqual(await positions(page),[[0.5,-height],[0.5,height]]);
  await show(page,{A:[0,0], B:[2,0], C:[0,0], D:[2,0]},curves,'K','H');
  await check(page,missing);
});

test('line, perpendicular and reversed circle branches keep the original orientation', async function (t) {
  var page = await openPage(t);
  var points = {A:[0,0], B:[2,0], C:[1,0], D:[3,0]};
  var curves = [ring,{type:'line',id:'L',points:['A','B']},
    {type:'perpendicular',id:'V',point:'A',line:'L'},
    {type:'circle',id:'H',center:'C',through:'D'}];
  await show(page,points,curves,'K','L');
  assert.deepEqual(await positions(page),[[2,0],[-2,0]]);
  await show(page,points,curves,'V','K');
  assert.deepEqual(await positions(page),[[0,-2],[0,2]]);
  await show(page,points,curves,'H','K');
  assert.deepEqual(await positions(page),[[0.5,Math.sqrt(3.75)],[0.5,-Math.sqrt(3.75)]]);
});

test('near cancellation keeps the tiny crossing of an offset circle', async function (t) {
  var page = await openPage(t);
  await show(page,{A:[1,0], B:[2,0], C:[0,1e-10], D:[1,1e-10]},
    [ring,{type:'line',id:'L',points:['C','D']}],'K','L');
  // 1 - sqrt(1 - 1e-20) rounds to 5e-21, even though the square root rounds to one.
  assert.deepEqual(await positions(page),[[2,1e-10],[5e-21,1e-10]]);
});
