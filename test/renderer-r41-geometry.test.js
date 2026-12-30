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

function construction(c, d, reverse) {
  return {kind:'geometry',objects:[
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'point',x:1,y:1},
    {id:'C',type:'point',x:c[0],y:c[1]},
    {id:'D',type:'freePoint',x:d[0],y:d[1]},
    {id:'K',type:'circle',center:'A',through:'B'},
    {id:'L',type:'line',points:['A','C']},
    {id:'M',type:'line',points:reverse ? ['D','C'] : ['A','D']},
    {id:'P',type:'intersection',first:'K',second:'L'},
    {id:'Q',type:'intersection',first:'M',second:'K',index:reverse ? 1 : 0},
    {id:'Gap',type:'measurement',points:['P','Q']},
    {id:'Angle',type:'measurement',measure:'angle',points:['B','P','Q']},
    {id:'Area',type:'measurement',measure:'area',points:['B','P','Q']}
  ]};
}

var coincident = ['0.000','Undefined angle','0.000'];

test('scaled lines preserve coincident roots through live movement without merging close crossings', async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',construction([1,0],[2,0],false));
  assert.deepEqual(await read(page),coincident);
  assert.equal((await read(page,1e-170))[0],'7.07107e-171');
  assert.deepEqual(await read(page,0),coincident);
});

test('reversing and shifting an oblique line preserves the corresponding irrational root', async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',construction([1,2],[4,8],true));
  assert.deepEqual(await read(page),coincident);
  assert.ok(parseFloat((await read(page,7))[0]) > 0);
  assert.deepEqual(await read(page,8),coincident);
});
