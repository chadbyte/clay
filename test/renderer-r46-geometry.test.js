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

function construction(unequal,reverse,offset) {
  var x = unequal ? 1.5 : 1;
  var objects = [
    {id:'A',type:'point',x:0,y:0},
    {id:'D',type:'freePoint',x:2,y:3},
    {id:'E',type:'point',x:4.5,y:3.5},
    {id:'P',type:'point',x:x+offset,y:x*1.5},
    {id:'K',type:'circle',center:'A',through:'D'},
    {id:'N',type:'circle',center:'D',through:unequal ? 'E' : 'A'},
    {id:'R',type:'intersection',first:reverse ? 'N' : 'K',second:reverse ? 'K' : 'N'},
    {id:'S',type:'intersection',first:reverse ? 'N' : 'K',second:reverse ? 'K' : 'N',index:1},
    {id:'H',type:reverse ? 'segment' : 'line',points:reverse ? ['S','R'] : ['R','S']},
    {id:'L',type:'line',points:['A','D']},
    {id:'Q',type:'intersection',first:reverse ? 'L' : 'H',second:reverse ? 'H' : 'L'},
    {id:'Gap',type:'measurement',points:['P','Q']},
    {id:'Angle',type:'measurement',measure:'angle',points:['A','P','Q']},
    {id:'Area',type:'measurement',measure:'area',points:['E','P','Q']}
  ];
  return {kind:'geometry',objects:objects};
}

[false,true].forEach(function (unequal) {
  test('the radical axis meets the centre line exactly for ' + (unequal ? 'unequal' : 'equal') + ' radii',async function (t) {
    var page = await openPage(t);
    for (var reverse of [false,true]) {
      await preview(page,'clay-academic',construction(unequal,reverse,0));
      var expected = ['0.000','Undefined angle','0.000'];
      assert.deepEqual(await read(page),expected);
      assert.ok(Number((await read(page,4))[0]) > 0);
      assert.deepEqual(await read(page,3),expected);
    }
  });
});

test('unsupplied foot remains exact through rebuilt lines and circle tangencies',async function (t) {
  var page = await openPage(t);
  for (var reverse of [false,true]) {
    var spec = construction(true,reverse,1e-15);
    spec.objects.push(
      {id:'T',type:'line',points:['Q','R']},
      {id:'F',type:'point',x:-1.5,y:-2.25},
      {id:'C',type:'circle',center:'A',through:'F'},
      {id:'V',type:'intersection',first:'T',second:'C',index:1},
      {id:'W',type:'intersection',first:'H',second:'C'},
      {id:'VW',type:'measurement',points:['V','W']}
    );
    await preview(page,'clay-academic',spec);
    var values = await read(page);
    assert.equal(values[0],'1e-15');
    assert.equal(values[1],'56.31°');
    assert.equal(values[3],'0.000');
  }
});

test('an oblique chord has an exact intercept away from its foot and finite segment bounds',async function (t) {
  var page = await openPage(t);
  for (var reverse of [false,true]) {
    var spec = construction(true,reverse,1e-15);
    spec.objects.splice(9);
    spec.objects.push(
      {id:'Y',type:'point',x:0,y:3.250000000000001},
      {id:'Axis',type:'line',points:['A','Y']},
      {id:'I',type:'intersection',first:'H',second:'Axis'},
      {id:'Gap',type:'measurement',points:['Y','I']},
      {id:'F',type:'point',x:-1.5,y:-2.25},
      {id:'C',type:'circle',center:'A',through:'F'},
      {id:'V',type:'intersection',first:'H',second:'C'},
      {id:'W',type:'intersection',first:'H',second:'C',index:1},
      {id:'VW',type:'measurement',points:['V','W']},
      {id:'Far',type:'perpendicular',line:'Axis',point:'F'},
      {id:'U',type:'intersection',first:'Far',second:'H'},
      {id:'FarGap',type:'measurement',points:['D','U']},
      {id:'Outer',type:'circle',center:'A',through:'E'},
      {id:'Z',type:'intersection',first:'Outer',second:'H'},
      {id:'OuterGap',type:'measurement',points:['A','Z']}
    );
    await preview(page,'clay-academic',spec);
    var values = await read(page);
    assert.deepEqual(values.slice(0,2),['1e-15','0.000']);
    for (var gap of values.slice(2)) {
      if (reverse) assert.equal(gap,'Undefined');
      else assert.ok(Number(gap) > 0,gap);
    }
  }
});
