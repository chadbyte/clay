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

async function construct(page, reverse, type) {
  await preview(page,'clay-academic',{kind:'geometry',objects:[
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'point',x:1,y:2},
    {id:'C',type:'freePoint',x:-2,y:-3},
    {id:'D',type:'point',x:2,y:3},
    {id:'K',type:'circle',center:'A',through:'B'},
    {id:'L',type:type,points:reverse ? ['D','C'] : ['C','D']},
    {id:'P',type:'intersection',first:'K',second:'L',index:reverse ? 1 : 0},
    {id:'R',type:'segment',points:['A','P']},
    {id:'Q',type:'intersection',first:'R',second:'L'},
    {id:'E',type:'intersection',first:'K',second:'R'},
    {id:'T',type:'perpendicular',line:'L',point:'P'},
    {id:'U',type:'perpendicular',line:'R',point:'A'},
    {id:'V',type:'intersection',first:'T',second:'U'},
    {id:'AQ',type:'measurement',points:['A','Q']},
    {id:'Area',type:'measurement',measure:'area',points:['A','P','D']},
    {id:'Angle',type:'measurement',measure:'angle',points:['A','P','D']},
    {id:'PE',type:'measurement',points:['P','E']},
    {id:'AV',type:'measurement',points:['A','V']}
  ]});
}

async function read(page, y) {
  if (y !== undefined) {
    var field = page.getByLabel('Point y',{exact:true});
    await field.fill(String(y));
    await field.press('Enter');
  }
  return page.locator('.geometry-measurements output').allTextContents();
}

var aligned = ['Undefined','0.000','180.00°','0.000','Undefined'];

test('a centre inside a line remains incident through radius and perpendicular rebuilds',async function (t) {
  var page = await openPage(t);
  await construct(page,false,'line');
  assert.deepEqual(await read(page),aligned);
  assert.deepEqual((await read(page,-2)).slice(0,4),['2.236','0.215','171.97°','0.000']);
  assert.deepEqual(await read(page,-3),aligned);
});

test('reversed diameter segment distinguishes a one-step decimal offset',async function (t) {
  var page = await openPage(t);
  await construct(page,true,'segment');
  assert.deepEqual(await read(page),aligned);
  var offset = await read(page,-2.9999999999999996);
  assert.equal(offset[0],'2.236');
  assert.ok(Number(offset[1]) > 0);
  assert.notEqual(offset[2],'180.00°');
  assert.equal(offset[3],'0.000');
  assert.deepEqual(await read(page,-3),aligned);
});

test('an implicit centre on the supporting line must also lie within the segment',async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',{kind:'geometry',objects:[
    {id:'C',type:'point',x:1,y:0},
    {id:'D',type:'point',x:2,y:0},
    {id:'L',type:'segment',points:['C','D']},
    {id:'A',type:'freePoint',x:0,y:0},
    {id:'B',type:'point',x:1.5,y:0},
    {id:'K',type:'circle',center:'A',through:'B'},
    {id:'P',type:'intersection',first:'L',second:'K'},
    {id:'R',type:'line',points:['A','P']},
    {id:'T',type:'perpendicular',line:'R',point:'A'},
    {id:'Q',type:'intersection',first:'L',second:'T'},
    {id:'AQ',type:'measurement',points:['A','Q']}
  ]});
  var field = page.getByLabel('Point x',{exact:true});
  for (var x of [0,1,1.25,0.9999999999999999]) {
    await field.fill(String(x));
    await field.press('Enter');
    assert.deepEqual(await read(page),[x < 1 ? 'Undefined' : '0.000']);
  }
});
