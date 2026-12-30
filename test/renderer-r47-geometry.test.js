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

function construction(reverse) {
  return {kind:'geometry',objects:[
    {id:'A',type:'point',x:0,y:0},
    {id:'D',type:'freePoint',x:2,y:3},
    {id:'E',type:'point',x:1,y:0},
    {id:'K',type:'circle',center:'A',through:'E'},
    {id:'L',type:'line',points:['A','D']},
    {id:'J',type:'perpendicular',line:'L',point:'A'},
    {id:'U',type:'intersection',first:'K',second:'J',index:reverse ? 1 : 0},
    {id:'N',type:'circle',center:'D',through:'U'},
    {id:'R',type:'intersection',first:'K',second:'N'},
    {id:'S',type:'intersection',first:'K',second:'N',index:1},
    {id:'H',type:'line',points:reverse ? ['S','R'] : ['R','S']},
    {id:'Q',type:'intersection',first:'H',second:'L'},
    {id:'Gap',type:'measurement',points:['A','Q']},
    {id:'Area',type:'measurement',measure:'area',points:['E','A','Q']},
    {id:'Angle',type:'measurement',measure:'angle',points:['E','A','Q']}
  ]};
}

test('an irrational radius endpoint preserves the exact diameter through live changes',async function (t) {
  var page = await openPage(t);
  for (var reverse of [false,true]) {
    await preview(page,'clay-academic',construction(reverse));
    for (var y of [3,4,2,3]) {
      assert.deepEqual(await read(page,y),['0.000','0.000','Undefined angle']);
    }
  }
});

test('a derived radius supports exact tangency and rejects a nearby exterior line',async function (t) {
  var page = await openPage(t);
  var spec = construction(false);
  spec.objects.splice(8);
  spec.objects.push(
    {id:'F',type:'point',x:5,y:0},
    {id:'G',type:'point',x:5,y:1},
    {id:'T',type:'line',points:['F','G']},
    {id:'X',type:'intersection',first:'N',second:'T'},
    {id:'Y',type:'intersection',first:'N',second:'T',index:1},
    {id:'Gap',type:'measurement',points:['X','Y']}
  );
  await preview(page,'clay-academic',spec);
  assert.deepEqual(await read(page,2),['0.000']);
  assert.deepEqual(await read(page,1.9999999999999998),['Undefined']);
  assert.ok(Number((await read(page,2.0000000000000004))[0]) > 0);
  assert.deepEqual(await read(page,2),['0.000']);
});

test('a second common chord retains the exact offset of the first',async function (t) {
  var page = await openPage(t);
  var spec = construction(false);
  spec.objects[2].x = 2;
  spec.objects.splice(5,0,{id:'P',type:'point',x:1,y:1.5});
  spec.objects[6].point = 'P';
  spec.objects.splice(13);
  spec.objects.push(
    {id:'F',type:'point',x:4,y:6},
    {id:'M',type:'circle',center:'F',through:'S'},
    {id:'V',type:'intersection',first:'N',second:'M'},
    {id:'W',type:'intersection',first:'N',second:'M',index:1},
    {id:'T',type:'line',points:['V','W']},
    {id:'Z',type:'intersection',first:'T',second:'L'},
    {id:'Gap',type:'measurement',points:['P','Z']},
    {id:'Foot',type:'measurement',points:['Q','Z']}
  );
  await preview(page,'clay-academic',spec);
  assert.deepEqual(await read(page),['0.000','0.000']);
  assert.ok((await read(page,3.1)).every(function (value) { return Number(value) > 0; }));
  assert.deepEqual(await read(page,3),['0.000','0.000']);

  // The first two circles prove the same axis without a drawn chord.
  spec.objects = spec.objects.filter(function (object) {
    return !['H','Q','Foot'].includes(object.id);
  });
  await preview(page,'clay-academic',spec);
  assert.deepEqual(await read(page),['0.000']);
});
