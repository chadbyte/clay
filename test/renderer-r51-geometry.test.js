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

// D = (sqrt(5),0). The second circle has equation x²+y² = 2 sqrt(5) x.
// On the radius-two circle the two solutions are (2, ±4) / sqrt(5).
function construction(side, reverse, independentFirst) {
  var objects = [
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'point',x:1,y:side*2},
    {id:'U',type:'freePoint',x:2,y:0},
    {id:'L',type:'line',points:['A','U']},
    {id:'K',type:'circle',center:'A',through:'B'},
    {id:'D',type:'intersection',first:'K',second:'L'},
    {id:'N',type:'circle',center:'D',through:'A'},
    {id:'T',type:'circle',center:'A',through:'U'},
    {id:'M',type:'line',points:['A','B']}
  ];
  var r = {id:'R',type:'intersection',first:reverse ? 'N' : 'T',second:reverse ? 'T' : 'N',
    index:(side > 0) !== reverse ? 1 : 0};
  var s = {id:'S',type:'intersection',first:'T',second:'M'};
  objects.push(independentFirst ? s : r,independentFirst ? r : s,
    {id:'Gap',type:'measurement',points:['R','S']},
    {id:'Angle',type:'measurement',measure:'angle',points:['A','R','S']},
    {id:'Area',type:'measurement',measure:'area',points:['A','R','S']}
  );
  return {kind:'geometry',objects};
}

test('secants and independent radial crossings agree on both branches and after movement',async function (t) {
  var page = await openPage(t);
  var expected = ['0.000','Undefined angle','0.000'];
  for (var side of [1,-1]) {
    for (var reverse of [false,true]) {
      for (var independentFirst of [false,true]) {
        await preview(page,'clay-academic',construction(side,reverse,independentFirst));
        assert.deepEqual(await read(page),expected);
        var near = await read(page,1e-17);
        assert.ok(Number(near[0]) > 0 && Number(near[0]) < 1e-16,near.join(', '));
        assert.ok(Number((await read(page,1))[0]) > 0);
        assert.deepEqual(await read(page,0),expected);
      }
    }
  }
});

test('oblique secants and perpendiculars through constructed centres agree',async function (t) {
  var page = await openPage(t);
  // D lies on (1,2) at radius sqrt(2). Rotate AD by 90 degrees and
  // add it to D. The result lies on (-1,3) at radius 2.
  var spec = construction(1,false,false);
  var objects = spec.objects;
  objects[1].y = 1;
  objects.splice(3,0,{id:'C',type:'point',x:1,y:2},{id:'F',type:'point',x:-1,y:3});
  objects.find(function (o) { return o.id === 'L'; }).points = ['A','C'];
  objects.find(function (o) { return o.id === 'M'; }).points = ['A','F'];
  objects.push(
    {id:'H',type:'perpendicular',line:'L',point:'D'},
    {id:'Q',type:'intersection',first:'N',second:'H',index:1},
    {id:'Length',type:'measurement',points:['Q','S']},
    {id:'Separation',type:'measurement',points:['Q','R']}
  );
  await preview(page,'clay-academic',spec);
  var expected = ['0.000','Undefined angle','0.000','0.000','0.000'];
  assert.deepEqual(await read(page),expected);
  var near = await read(page,1e-9);
  assert.ok(Number(near[0]) > 0 && Number(near[0]) < 1e-17,near.join(', '));
  assert.deepEqual(await read(page,0),expected);
});

test('independent radical terms agree for an equilateral crossing and its bisector',async function (t) {
  var page = await openPage(t);
  for (var rotated of [false,true]) {
    var objects = [
      {id:'A',type:'point',x:0,y:0},
      {id:'B',type:'point',x:1,y:1},
      {id:'C',type:'point',x:rotated ? 3 : 1,y:rotated ? 4 : 0},
      {id:'U',type:'freePoint',x:0.5,y:0.5},
      {id:'L',type:'line',points:['A','C']},
      {id:'K',type:'circle',center:'A',through:'B'},
      {id:'D',type:'intersection',first:'K',second:'L'},
      {id:'N',type:'circle',center:'D',through:'A'},
      {id:'T',type:'circle',center:'A',through:'U'},
      {id:'M',type:'intersection',first:'T',second:'L'},
      {id:'H',type:'perpendicular',line:'L',point:'M'},
      {id:'R',type:'intersection',first:'K',second:'N'},
      {id:'S',type:'intersection',first:'K',second:'H'},
      {id:'Gap',type:'measurement',points:['R','S']},
      {id:'Angle',type:'measurement',measure:'angle',points:['A','R','S']}
    ];
    await preview(page,'clay-academic',{kind:'geometry',objects});
    assert.deepEqual(await read(page),['0.000','Undefined angle']);
    assert.ok(Number((await read(page,0.5000000000000001))[0]) > 0);
    assert.deepEqual(await read(page,0.5),['0.000','Undefined angle']);
  }
});
