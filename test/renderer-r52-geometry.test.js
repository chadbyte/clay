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

function measures(objects) {
  objects.push(
    {id:'Gap',type:'measurement',points:['R','S']},
    {id:'Angle',type:'measurement',measure:'angle',points:['A','R','S']},
    {id:'Area',type:'measurement',measure:'area',points:['A','R','S']}
  );
  return {kind:'geometry',objects};
}

var coincident = ['0.000','Undefined angle','0.000'];

test('line projections match independent circle roots in either order and after movement',async function (t) {
  var page = await openPage(t);
  for (var [slope,x,y] of [[2,1,3],[-2,1,3],[3,2,4]]) {
    for (var reverse of [false,true]) {
      var objects = [
        {id:'A',type:'point',x:0,y:0},
        {id:'B',type:'point',x:1,y:1},
        {id:'C',type:'point',x:1,y:0},
        {id:'E',type:'point',x:1,y:slope},
        {id:'U',type:'freePoint',x,y},
        {id:'L',type:'line',points:['A','C']},
        {id:'K',type:'circle',center:'A',through:'B'},
        {id:'D',type:'intersection',first:'K',second:'L'},
        {id:'H',type:'perpendicular',line:'L',point:'D'},
        {id:'M',type:'line',points:['A','E']},
        {id:'T',type:'circle',center:'A',through:'U'}
      ];
      var r = {id:'R',type:'intersection',first:reverse ? 'M':'H',second:reverse ? 'H':'M'};
      var s = {id:'S',type:'intersection',first:'T',second:'M'};
      objects.push(reverse ? s:r,reverse ? r:s);
      await preview(page,'clay-academic',measures(objects));
      assert.deepEqual(await read(page),coincident);
      var near = await read(page,y+1e-15);
      assert.ok(Number(near[0]) > 0 && Number(near[0]) < 2e-15,near.join(', '));
      assert.ok(Number((await read(page,y-1))[0]) > 0);
      assert.deepEqual(await read(page,y),coincident);
    }
  }
});

test('constructed diagonals and chained perpendiculars share the same midpoint',async function (t) {
  var page = await openPage(t);
  // Opposite corners of a rectangle of width sqrt(2) and height 1.
  var objects = [
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'point',x:1,y:1},
    {id:'C',type:'point',x:1,y:0},
    {id:'F',type:'point',x:0,y:1},
    {id:'U',type:'freePoint',x:0,y:0.5},
    {id:'L',type:'line',points:['A','C']},
    {id:'K',type:'circle',center:'A',through:'B'},
    {id:'D',type:'intersection',first:'K',second:'L'},
    {id:'V',type:'perpendicular',line:'L',point:'D'},
    {id:'H',type:'perpendicular',line:'V',point:'F'},
    {id:'E',type:'intersection',first:'V',second:'H'},
    {id:'M',type:'segment',points:['A','E']},
    {id:'N',type:'segment',points:['D','F']},
    {id:'J',type:'perpendicular',line:'V',point:'U'},
    {id:'R',type:'intersection',first:'M',second:'N'},
    {id:'S',type:'intersection',first:'J',second:'M'}
  ];
  await preview(page,'clay-academic',measures(objects));
  assert.deepEqual(await read(page),coincident);
  assert.ok(Number((await read(page,0.5000000000000001))[0]) > 0);
  assert.deepEqual(await read(page,0.5),coincident);
});

test('a radical slope and an independent translated projection agree',async function (t) {
  var page = await openPage(t);
  // The diagonal y=x meets x/sqrt(2)+y=1 at x=2-sqrt(2).
  var objects = [
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'point',x:1,y:1},
    {id:'C',type:'point',x:1,y:0},
    {id:'F',type:'point',x:0,y:1},
    {id:'U',type:'freePoint',x:0,y:2},
    {id:'L',type:'line',points:['A','C']},
    {id:'K',type:'circle',center:'A',through:'B'},
    {id:'D',type:'intersection',first:'K',second:'L'},
    {id:'N',type:'intersection',first:'K',second:'L',index:1},
    {id:'M',type:'line',points:['A','B']},
    {id:'J',type:'segment',points:['D','F']},
    {id:'R',type:'intersection',first:'J',second:'M'},
    {id:'V',type:'perpendicular',line:'L',point:'A'},
    {id:'H',type:'perpendicular',line:'V',point:'U'},
    {id:'W',type:'perpendicular',line:'M',point:'N'},
    {id:'T',type:'perpendicular',line:'W',point:'N'},
    {id:'E',type:'intersection',first:'T',second:'H'},
    {id:'Z',type:'perpendicular',line:'L',point:'E'},
    {id:'S',type:'intersection',first:'Z',second:'M'}
  ];
  await preview(page,'clay-academic',measures(objects));
  assert.deepEqual(await read(page),coincident);
  assert.ok(Number((await read(page,2.0000000000000004))[0]) > 0);
  assert.deepEqual(await read(page,2),coincident);
});

test('two independent radical intercepts retain the same exact crossing in either order',async function () {
  var api = await import('../lib/public/modules/academic-geometry-radicals.js');
  function point(x,y,square) {
    return {base:[0n,0n],axis:[x,y],square,scale:1n};
  }
  function line(a,b) { return {origin:a,a,b,axis:{}}; }
  function expression(p) { return p; }
  var chord = line(point(1n,0n,2n),point(0n,1n,3n));
  var diagonal = line(point(0n,0n,0n),point(1n,1n,1n));
  // x = y = sqrt(6)/(sqrt(2)+sqrt(3)) = 3 sqrt(2) - 2 sqrt(3).
  var expected = point(3n,3n,2n);
  expected.extra = [point(-2n,-2n,3n)];
  for (var pair of [[chord,diagonal],[diagonal,chord]]) {
    var root = api.lineIntersection(pair[0],pair[1],expression);
    assert.deepEqual(api.rootPair(root,{}),api.rootPair(expected,{}));
  }
});
