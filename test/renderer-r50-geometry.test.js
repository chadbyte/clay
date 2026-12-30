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

function construction(reversed, rotated, external) {
  var objects = [
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'point',x:1,y:1},
    {id:'C',type:'point',x:rotated ? 3 : 1,y:rotated ? 4 : 0},
    {id:'U',type:'freePoint',x:2,y:2},
    {id:'L',type:'line',points:['A','C']},
    {id:'K',type:'circle',center:'A',through:'B'},
    {id:'T',type:'circle',center:'A',through:'U'},
    {id:'D',type:'intersection',first:external ? 'T' : 'K',second:'L'}
  ];
  if (external) objects.push(
    {id:'F',type:'point',x:3,y:3},
    {id:'V',type:'circle',center:'A',through:'F'},
    {id:'X',type:'intersection',first:'V',second:'L'}
  );
  var base = external ? 'K' : 'T';
  objects.push({id:'N',type:'circle',center:'D',through:external ? 'X' : 'A'});
  var contact = {id:'R',type:'intersection',first:reversed ? 'N' : base,second:reversed ? base : 'N',index:1};
  var independent = {id:'S',type:'intersection',first:base,second:'L'};
  objects.push(reversed ? independent : contact,reversed ? contact : independent,
    {id:'H',type:'perpendicular',line:'L',point:'R'},
    {id:'Q',type:'intersection',first:base,second:'H',index:1},
    {id:'Gap',type:'measurement',points:['R','S']},
    {id:'Angle',type:'measurement',measure:'angle',points:['B','R','S']},
    {id:'Area',type:'measurement',measure:'area',points:['B','R','S']},
    {id:'Dependent',type:'measurement',points:['Q','S']}
  );
  return {kind:'geometry',objects};
}

test('tangent contact matches the independent axial crossing in either order',async function (t) {
  var page = await openPage(t);
  var expected = ['0.000','Undefined angle','0.000','0.000'];
  for (var external of [false,true]) {
    for (var reversed of [false,true]) {
      for (var rotated of [false,true]) {
        await preview(page,'clay-academic',construction(reversed,rotated,external));
        assert.deepEqual(await read(page),expected);
        var near = await read(page,1.9999999999999998);
        assert.ok(Number(near[0]) > 0 && Number(near[0]) < 1e-6,near.join(', '));
        assert.equal((await read(page,2.0000000000000004))[0],'Undefined');
        assert.deepEqual(await read(page,2),expected);
      }
    }
  }
});

test('contact between two irrational centres equals a third independent crossing',async function (t) {
  var page = await openPage(t);
  for (var reversed of [false,true]) {
    var spec = construction(reversed,true,true);
    var objects = spec.objects;
    // Centres at r and 3r, both radii r. The independent crossing
    // at 2r uses a different circle from both tangent parents.
    objects.find(function (o) { return o.id === 'D'; }).first = 'K';
    objects.splice(objects.findIndex(function (o) { return o.id === 'N'; }),1,
      {id:'Y',type:'point',x:4,y:4},
      {id:'W',type:'circle',center:'A',through:'Y'},
      {id:'Z',type:'intersection',first:'W',second:'L'},
      {id:'N',type:'circle',center:'D',through:'A'},
      {id:'M',type:'circle',center:'X',through:'Z'}
    );
    var contact = objects.find(function (o) { return o.id === 'R'; });
    contact.first = reversed ? 'M' : 'N';
    contact.second = reversed ? 'N' : 'M';
    objects.find(function (o) { return o.id === 'S'; }).first = 'T';
    objects.find(function (o) { return o.id === 'Q'; }).first = 'N';
    await preview(page,'clay-academic',spec);
    var expected = ['0.000','Undefined angle','0.000','0.000'];
    assert.deepEqual(await read(page),expected);
    var near = await read(page,2.0000000000000004);
    assert.ok(Number(near[0]) > 0 && Number(near[0]) < 1e-14,near.join(', '));
    assert.deepEqual(await read(page,2),expected);
  }
});
