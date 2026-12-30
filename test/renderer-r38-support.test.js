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

test('equal live circles share contact only until their exact radii diverge', async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',{kind:'geometry',objects:[
    {type:'point',id:'A',x:0,y:0},
    {type:'freePoint',id:'B',x:1,y:1},
    {type:'point',id:'C',x:3,y:0},
    {type:'point',id:'D',x:-1,y:-1},
    {type:'circle',id:'K',center:'A',through:'B'},
    {type:'line',id:'L',points:['A','C']},
    {type:'intersection',id:'P',first:'K',second:'L'},
    {type:'perpendicular',id:'T',line:'L',point:'P'},
    {type:'circle',id:'J',center:'A',through:'D'},
    {type:'intersection',id:'Q',first:'J',second:'T'},
    {type:'measurement',id:'PQ',points:['P','Q']}
  ]});
  assert.deepEqual(await read(page),['0.000']);
  assert.deepEqual(await read(page,1.0000000000000002),['Undefined']);
  assert.deepEqual(await read(page,0),['1.000']);
  assert.deepEqual(await read(page,1),['0.000']);
});

test('oblique tangent survives rebuilt lines, reversed segments and nested supports', async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',{kind:'geometry',objects:[
    {type:'point',id:'A',x:0,y:0},
    {type:'freePoint',id:'B',x:1,y:1},
    {type:'point',id:'C',x:2,y:3},
    {type:'circle',id:'K',center:'A',through:'B'},
    {type:'line',id:'L',points:['A','C']},
    {type:'intersection',id:'P',first:'K',second:'L'},
    {type:'perpendicular',id:'T',line:'L',point:'P'},
    {type:'line',id:'D',points:['A','B']},
    {type:'intersection',id:'E',first:'T',second:'D'},
    {type:'line',id:'W',points:['P','E']},
    {type:'intersection',id:'Q',first:'K',second:'W'},
    {type:'intersection',id:'S',first:'K',second:'W',index:1},
    {type:'segment',id:'Z',points:['E','Q']},
    {type:'circle',id:'J',center:'A',through:'S'},
    {type:'intersection',id:'R',first:'Z',second:'J',index:1},
    {type:'measurement',id:'QS',points:['Q','S']},
    {type:'measurement',id:'PR',points:['P','R']}
  ]});
  for (var y of [undefined,2,5,1]) assert.deepEqual(await read(page,y),['0.000','0.000']);
});

test('rebuilt segments respect the finite extent on either side of contact', async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',{kind:'geometry',objects:[
    {type:'point',id:'A',x:0,y:0},
    {type:'point',id:'B',x:1,y:1},
    {type:'point',id:'C',x:3,y:0},
    {type:'freePoint',id:'D',x:0,y:2},
    {type:'circle',id:'K',center:'A',through:'B'},
    {type:'line',id:'L',points:['A','C']},
    {type:'intersection',id:'P',first:'K',second:'L'},
    {type:'perpendicular',id:'T',line:'L',point:'P'},
    {type:'perpendicular',id:'U',line:'T',point:'B'},
    {type:'perpendicular',id:'V',line:'T',point:'D'},
    {type:'intersection',id:'E',first:'T',second:'U'},
    {type:'intersection',id:'F',first:'T',second:'V'},
    {type:'segment',id:'W',points:['E','F']},
    {type:'intersection',id:'Q',first:'W',second:'K'},
    {type:'measurement',id:'PQ',points:['P','Q']}
  ]});
  assert.deepEqual(await read(page),['Undefined']);
  assert.deepEqual(await read(page,-1),['0.000']);
  assert.deepEqual(await read(page,0),['0.000']);
  assert.deepEqual(await read(page,1e-12),['Undefined']);
});
