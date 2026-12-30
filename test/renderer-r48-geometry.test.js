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

function construction(x,y,height,reverse,unequal) {
  return {kind:'geometry',objects:[
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'point',x:1,y:unequal ? 2 : 1},
    {id:'C',type:'point',x:x,y:y},
    {id:'E',type:'point',x:2,y:4},
    {id:'K',type:'circle',center:'A',through:'B'},
    {id:'M',type:'circle',center:'A',through:'E'},
    {id:'L',type:'line',points:['A','C']},
    {id:'J',type:'perpendicular',line:'L',point:'A'},
    {id:'D',type:'intersection',first:'K',second:'L',index:reverse ? 1 : 0},
    {id:'U',type:'intersection',first:unequal ? 'M' : 'K',second:'J'},
    {id:'N',type:'circle',center:'D',through:'U'},
    {id:'F',type:'freePoint',x:0,y:height},
    {id:'T',type:'perpendicular',line:'J',point:'F'},
    {id:'R',type:'intersection',first:'T',second:'N'},
    {id:'S',type:'intersection',first:'N',second:'T',index:1},
    {id:'Gap',type:'measurement',points:['R','S']},
    {id:'Angle',type:'measurement',measure:'angle',points:['A','R','S']},
    {id:'Radius',type:'measurement',points:['D','U']}
  ]};
}

test('a constructed centre and endpoint give a single tangent, with distinct adjacent cuts',async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',construction(1,0,2,false,false));
  var expected = ['0.000','Undefined angle','2.000'];
  assert.deepEqual(await read(page),expected);
  assert.equal((await read(page,2.0000000000000004))[0],'Undefined');
  assert.ok(Number((await read(page,1.9999999999999998))[0]) > 0);
  assert.equal((await read(page,1))[0],'3.464');
  assert.deepEqual(await read(page,2),expected);
});

test('oblique tangents retain the proven distance for both signs and different circles',async function (t) {
  var page = await openPage(t);
  for (var reverse of [false,true]) {
    // The normal component of (0,h) along (-3,4) is 4h/5.
    for (var unequal of [false,true]) {
      var height = unequal ? 6.25 : 2.5;
      await preview(page,'clay-academic',construction(4,3,height,reverse,unequal));
      var expected = ['0.000','Undefined angle',unequal ? '5.000' : '2.000'];
      assert.deepEqual(await read(page),expected);
      assert.equal((await read(page,height+1e-15))[0],'Undefined');
      assert.ok(Number((await read(page,height-1e-15))[0]) > 0);
      assert.deepEqual(await read(page,height),expected);
    }
  }
});

test('changing the right angle removes the radius proof until perpendicularity returns',async function (t) {
  var page = await openPage(t);
  var spec = construction(1,0,2,false,false);
  var objects = spec.objects;
  objects[3] = {id:'E',type:'freePoint',x:0,y:-1};
  objects[7] = {id:'J',type:'line',points:['A','E']};
  objects[11].type = 'point';
  objects.splice(12,1,{id:'G',type:'point',x:1,y:2},{id:'T',type:'line',points:['F','G']});
  await preview(page,'clay-academic',spec);
  var field = page.getByLabel('Point x',{exact:true});
  for (var x of [0,1e-14,-1e-14,0]) {
    await field.fill(String(x));
    await field.press('Enter');
    var gap = (await read(page))[0];
    if (!x) assert.equal(gap,'0.000');
    else if (x > 0) assert.equal(gap,'Undefined');
    else assert.ok(Number(gap) > 0);
  }
});

test('a rational endpoint and constructed centre share the same squared distance',async function (t) {
  var page = await openPage(t);
  var spec = construction(1,0,3,false,true);
  spec.objects[9] = {id:'U',type:'point',x:0,y:2};
  await preview(page,'clay-academic',spec);
  assert.deepEqual(await read(page),['0.000','Undefined angle','3.000']);
  assert.equal((await read(page,3.0000000000000004))[0],'Undefined');
  assert.ok(Number((await read(page,2.9999999999999996))[0]) > 0);
});
