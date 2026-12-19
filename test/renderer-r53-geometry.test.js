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

function compare(objects) {
  objects.push(
    {id:'Gap',type:'measurement',points:['R','S']},
    {id:'Angle',type:'measurement',measure:'angle',points:['A','R','S']},
    {id:'Area',type:'measurement',measure:'area',points:['A','R','S']}
  );
  return {kind:'geometry',objects};
}

var coincident = ['0.000','Undefined angle','0.000'];

function base() {
  return [
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'point',x:3,y:3},
    {id:'C',type:'point',x:1,y:0},
    {id:'F',type:'freePoint',x:0,y:3},
    {id:'J',type:'point',x:0,y:4},
    {id:'G',type:'point',x:1,y:4},
    {id:'K',type:'circle',center:'A',through:'B'},
    {id:'L',type:'line',points:['A','C']},
    {id:'D',type:'intersection',first:'K',second:'L'},
    {id:'H',type:'line',points:['J','G']}
  ];
}

async function checkMovement(page,objects) {
  await preview(page,'clay-academic',compare(objects));
  assert.deepEqual(await read(page),coincident);
  var near = await read(page,3.0000000000000004);
  assert.ok(Number(near[0]) > 0 && Number(near[0]) < 1e-14,near.join(', '));
  assert.ok(Number((await read(page,2))[0]) > 0);
  assert.deepEqual(await read(page,3),coincident);
}

test('a secant from a constructed endpoint agrees with both independent crossings',async function (t) {
  var page = await openPage(t);
  // D=(3 sqrt(2),0). The other crossing is (-sqrt(2),4).
  for (var reverse of [false,true]) {
    for (var independent of ['K','M']) {
      var objects = base();
      objects.push({id:'M',type:'line',points:reverse ? ['F','D'] : ['D','F']});
      var r = {id:'R',type:'intersection',first:'K',second:'M',index:reverse ? 1 : 0};
      var s = {id:'S',type:'intersection',first:independent,second:'H',index:independent === 'K' ? 1 : 0};
      objects.push(reverse ? s:r, reverse ? r:s);
      await checkMovement(page,objects);
    }
  }
});

test('circle pair reflects a shared point over an algebraic axis in either order',async function (t) {
  var page = await openPage(t);
  // Reflecting A about DF produces (2 sqrt(2),4).
  for (var reverse of [false,true]) {
    var objects = base();
    objects.push(
      {id:'V',type:'circle',center:'D',through:'A'},
      {id:'W',type:'circle',center:'F',through:'A'},
      {id:'R',type:'intersection',first:reverse ? 'W':'V',second:reverse ? 'V':'W',index:reverse ? 1:0},
      {id:'I',type:'point',x:2,y:2},
      {id:'N',type:'circle',center:'A',through:'I'},
      {id:'P',type:'intersection',first:'N',second:'L'},
      {id:'T',type:'perpendicular',line:'L',point:'P'},
      {id:'S',type:'intersection',first:'H',second:'T'}
    );
    await checkMovement(page,objects);
  }
});

test('a secant with no known endpoint keeps the exact constructed direction',async function (t) {
  var page = await openPage(t);
  // The second circle has double the radius. Its top branch on AP
  // has y=8 because P=(-sqrt(2),4) is on the first circle.
  var objects = base();
  objects.push(
    {id:'P',type:'intersection',first:'K',second:'H',index:1},
    {id:'M',type:'line',points:['A','P']},
    {id:'I',type:'point',x:6,y:6},
    {id:'N',type:'circle',center:'A',through:'I'},
    {id:'R',type:'intersection',first:'N',second:'M'},
    {id:'Y',type:'point',x:0,y:8},
    {id:'Z',type:'point',x:1,y:8},
    {id:'T',type:'line',points:['Y','Z']},
    {id:'S',type:'intersection',first:'N',second:'T',index:1}
  );
  await preview(page,'clay-academic',compare(objects));
  assert.deepEqual(await read(page),coincident);
});

test('an irrational squared radius preserves the reflected branch on either side',async function (t) {
  var page = await openPage(t);
  for (var side of [-1,1]) {
    var objects = base();
    // Reflection of D in the line from A to (1,±3) lies on (-4,±3).
    objects[3].x = 1;
    objects[3].y = side*3;
    objects.push(
      {id:'V',type:'circle',center:'F',through:'D'},
      {id:'R',type:'intersection',first:'K',second:'V',index:side > 0 ? 1:0},
      {id:'X',type:'point',x:-4,y:side*3},
      {id:'T',type:'line',points:['A','X']},
      {id:'S',type:'intersection',first:'T',second:'K'}
    );
    await preview(page,'clay-academic',compare(objects));
    assert.deepEqual(await read(page),coincident);
    assert.ok(Number((await read(page,side*3.0000000000000004))[0]) > 0);
    assert.deepEqual(await read(page,side*3),coincident);
  }
});
