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

test('short chords keep distance, angle and area through movement and a dependent perpendicular', async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',{kind:'geometry',objects:[
    {id:'A',type:'point',x:0,y:0},
    {id:'P',type:'point',x:1,y:1},
    {id:'D',type:'freePoint',x:2,y:1e-16},
    {id:'E',type:'point',x:2,y:1},
    {id:'K',type:'circle',center:'A',through:'P'},
    {id:'L',type:'line',points:['P','D']},
    {id:'Q',type:'intersection',first:'K',second:'L',index:1},
    {id:'H',type:'line',points:['P','E']},
    {id:'V',type:'perpendicular',line:'H',point:'Q'},
    {id:'R',type:'intersection',first:'H',second:'V'},
    {id:'PQ',type:'measurement',points:['P','Q']},
    {id:'Angle',type:'measurement',measure:'angle',points:['A','P','Q']},
    {id:'Area',type:'measurement',measure:'area',points:['A','P','Q']},
    {id:'PR',type:'measurement',points:['P','R']},
    {id:'Right',type:'measurement',measure:'angle',points:['P','R','Q']},
    {id:'Small',type:'measurement',measure:'area',points:['P','R','Q']}
  ]});
  var original = ['1.41421e-16','90.00°','1e-16','1e-16','90.00°','5e-33'];
  assert.deepEqual(await read(page),original);
  assert.deepEqual(await read(page,1e-17),['1.41421e-17','90.00°','1e-17','1e-17','90.00°','5e-35']);
  assert.deepEqual(await read(page,1e-170),['1.41421e-170','90.00°','1e-170','1e-170','90.00°','Undefined']);
  assert.deepEqual(await read(page,0),['0.000','Undefined angle','0.000','0.000','Undefined angle','0.000']);
  assert.deepEqual(await read(page,1e-16),original);
});

test('an irrational crossing differs from a supplied point at its rounded display position', async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',{kind:'geometry',objects:[
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'point',x:1,y:1},
    {id:'C',type:'point',x:1.4142135623730951,y:0},
    {id:'K',type:'circle',center:'A',through:'B'},
    {id:'L',type:'line',points:['A','C']},
    {id:'P',type:'intersection',first:'K',second:'L'},
    {id:'Gap',type:'measurement',points:['C','P']},
    {id:'Angle',type:'measurement',measure:'angle',points:['A','P','C']}
  ]});
  assert.deepEqual(await read(page),['5.11983e-17','180.00°']);
});
