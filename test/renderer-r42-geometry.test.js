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

async function read(page, y) {
  if (y !== undefined) {
    var field = page.getByLabel('Point y',{exact:true});
    await field.fill(String(y));
    await field.press('Enter');
  }
  return page.locator('.geometry-measurements output').allTextContents();
}

function construction() {
  return [
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'freePoint',x:2,y:0},
    {id:'C',type:'point',x:1,y:0},
    {id:'D',type:'point',x:1,y:1},
    {id:'K',type:'circle',center:'A',through:'B'},
    {id:'L',type:'line',points:['C','D']},
    {id:'P',type:'intersection',first:'K',second:'L'},
    {id:'M',type:'circle',center:'B',through:'P'}
  ];
}

test('a known circle crossing survives parent reversal, movement and recovery', async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',{kind:'geometry',objects:construction().concat([
    {id:'Q',type:'intersection',first:'K',second:'M',index:1},
    {id:'R',type:'intersection',first:'M',second:'K'},
    {id:'S',type:'intersection',first:'M',second:'K',index:1},
    {id:'PQ',type:'measurement',points:['P','Q']},
    {id:'Area',type:'measurement',measure:'area',points:['B','P','Q']},
    {id:'PR',type:'measurement',points:['P','R']},
    {id:'PS',type:'measurement',points:['P','S']}
  ])});
  var field = page.getByLabel('Point x',{exact:true});
  for (var x of [2,3,0.5,1.0000000000000002,2]) {
    await field.fill(String(x));
    await field.press('Enter');
    // For the decimal radius 1 + 2e-16 the chord is 2 sqrt(r² - 1).
    var separation = x === 2 ? '3.464' : x === 3 ? '5.657' : '4e-8';
    assert.deepEqual(await read(page),x < 1 ? Array(4).fill('Undefined') :
      ['0.000','0.000','0.000',separation]);
  }
});

test('derived incidence on a line extends to segments only inside their endpoints', async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',{kind:'geometry',objects:construction().concat([
    {id:'E',type:'point',x:1,y:2},
    {id:'Short',type:'segment',points:['C','D']},
    {id:'Long',type:'segment',points:['E','C']},
    {id:'Q',type:'intersection',first:'L',second:'M'},
    {id:'R',type:'intersection',first:'M',second:'Short'},
    {id:'S',type:'intersection',first:'Long',second:'M',index:1},
    {id:'PQ',type:'measurement',points:['P','Q']},
    {id:'PR',type:'measurement',points:['P','R']},
    {id:'PS',type:'measurement',points:['P','S']}
  ])});
  assert.deepEqual(await read(page),['0.000','Undefined','0.000']);
  assert.deepEqual(await read(page,0.5),['0.000','Undefined','0.000']);
});
