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

function construction(reverse, independent) {
  var objects = [
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'point',x:2,y:0},
    {id:'D',type:'freePoint',x:2,y:3},
    {id:'K',type:'circle',center:'A',through:'B'},
    {id:'N',type:'circle',center:'D',through:'A'}
  ];
  if (independent) objects.push({id:'E',type:'point',x:4,y:6});
  var radius = [
    {id:'L',type:'line',points:['A',independent ? 'E' : 'D']},
    {id:'P',type:'intersection',first:'K',second:'L',index:reverse ? 1 : 0}
  ];
  var chord = [
    {id:'R',type:'intersection',first:reverse ? 'N' : 'K',second:reverse ? 'K' : 'N'},
    {id:'S',type:'intersection',first:reverse ? 'N' : 'K',second:reverse ? 'K' : 'N',index:1},
    {id:'H',type:reverse ? 'segment' : 'line',points:reverse ? ['S','R'] : ['R','S']}
  ];
  objects.push(...(reverse ? chord.concat(radius) : radius.concat(chord)),
    {id:'J',type:'perpendicular',line:'H',point:'P'},
    {id:'T',type:'perpendicular',line:'J',point:'P'}
  );
  for (var i of [0,1]) {
    var id = 'Q' + i;
    objects.push(
      {id:id,type:'intersection',first:reverse ? 'T' : 'K',second:reverse ? 'K' : 'T',index:i},
      {id:'Gap'+i,type:'measurement',points:['P',id]},
      {id:'Angle'+i,type:'measurement',measure:'angle',points:['B','P',id]},
      {id:'Area'+i,type:'measurement',measure:'area',points:['B','P',id]}
    );
  }
  return {kind:'geometry',objects:objects};
}

var tangent = ['0.000','Undefined angle','0.000'];
test('common chord is normal to the live centre line in either order',async function (t) {
  var page = await openPage(t);
  for (var reverse of [false,true]) {
    await preview(page,'clay-academic',construction(reverse,false));
    for (var y of [3,4,-3,3]) assert.deepEqual(await read(page,y),tangent.concat(tangent));
  }
});

test('a chord parallel to a tangent becomes a secant after a tiny rotation',async function (t) {
  var page = await openPage(t);
  for (var reverse of [false,true]) {
    await preview(page,'clay-academic',construction(reverse,true));
    for (var y of [4,3.0000000000000004,2.9999999999999996]) {
      var values = await read(page,y);
      var lengths = [Number(values[0]),Number(values[3])].sort(function (a,b) { return a-b; });
      assert.equal(lengths[0],0);
      assert.ok(lengths[1] > 0 && lengths[1] < (y === 4 ? 1 : 1e-14),values.join(', '));
      assert.deepEqual(await read(page,3),tangent.concat(tangent));
    }
  }
});

test('chord and centre line remain perpendicular at their crossing and on a translated tangent',async function (t) {
  var page = await openPage(t);
  var spec = construction(false,false);
  spec.objects.push(
    {id:'I',type:'intersection',first:'H',second:'L'},
    {id:'U',type:'line',points:['A','B']},
    {id:'V',type:'intersection',first:'U',second:'T'},
    {id:'Right',type:'measurement',measure:'angle',points:['R','I','A']},
    {id:'Contact',type:'measurement',measure:'angle',points:['A','P','V']}
  );
  await preview(page,'clay-academic',spec);
  for (var y of [3,4,-3,3]) assert.deepEqual((await read(page,y)).slice(-2),['90.00°','90.00°']);
});

test('a collapsed or absent common chord has no direction and can recover',async function (t) {
  var page = await openPage(t);
  var spec = construction(false,false);
  spec.objects.find(function (o) { return o.id === 'D'; }).x = 0;
  await preview(page,'clay-academic',spec);
  var absent = ['Undefined','Undefined angle','Undefined'];
  for (var y of [1,0.5]) {
    assert.deepEqual(await read(page,y),absent.concat(absent));
    assert.deepEqual(await read(page,3),tangent.concat(tangent));
  }
});
