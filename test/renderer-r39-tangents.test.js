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

async function construct(page, reverse, nested) {
  var objects = [
    {type:'point',id:'A',x:0,y:0},
    {type:'freePoint',id:'B',x:1,y:5},
    {type:'point',id:'C',x:2,y:3},
    {type:'point',id:'D',x:nested ? 5 : 3,y:nested ? 11 : 8},
    {type:'circle',id:'K',center:'A',through:'B'},
    {type:'line',id:'L',points:['A','C']},
    {type:'intersection',id:'P',first:'K',second:'L'},
    {type:'line',id:'M',points:reverse ? ['D','B'] : ['B','D']},
    {type:'perpendicular',id:'T',line:'M',point:'P'},
    {type:'perpendicular',id:'U',line:'T',point:'P'},
    {type:'perpendicular',id:'V',line:'U',point:'P'}
  ];
  var tangent = nested ? 'V' : 'T';
  await preview(page,'clay-academic',{kind:'geometry',objects:objects.concat([
    {type:'intersection',id:'Q',first:'K',second:tangent},
    {type:'intersection',id:'S',first:'K',second:tangent,index:1},
    {type:'intersection',id:'X',first:'U',second:'L'},
    {type:'measurement',id:'QS',points:['Q','S']},
    {type:'measurement',id:'Angle',measure:'angle',points:['A','Q','S']},
    {type:'measurement',id:'AX',points:['A','X']},
    {type:'measurement',id:'Area',measure:'area',points:['A','B','D']}
  ])});
}

test('parallel reference lines preserve tangency without merging their points', async function (t) {
  var page = await openPage(t);
  for (var reverse of [false,true]) {
    for (var nested of [false,true]) {
      await construct(page,reverse,nested);
      var expected = ['0.000','Undefined angle','Undefined',nested ? '7.000' : '3.500'];
      assert.deepEqual(await read(page),expected);
      var near = await read(page,4.999999999999999);
      assert.ok(Number(near[0]) > 0);
      assert.equal(near[2],'5.099');
      assert.deepEqual(await read(page,5),expected);
      var chord = await read(page,4);
      assert.equal(chord[0],nested ? '0.567' : '1.023');
      assert.deepEqual(await read(page,5),expected);
    }
  }
});

test('perpendicular to a rebuilt radius retains exact supplied incidences', async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',{kind:'geometry',objects:[
    {type:'point',id:'A',x:0,y:0},
    {type:'freePoint',id:'B',x:1,y:5},
    {type:'point',id:'C',x:2,y:3},
    {type:'point',id:'D',x:3,y:8},
    {type:'point',id:'F',x:3,y:-2},
    {type:'circle',id:'K',center:'A',through:'B'},
    {type:'line',id:'L',points:['A','C']},
    {type:'intersection',id:'P',first:'K',second:'L'},
    {type:'line',id:'R',points:['A','P']},
    {type:'perpendicular',id:'T',line:'R',point:'A'},
    {type:'line',id:'M',points:['B','D']},
    {type:'intersection',id:'Q',first:'M',second:'T'},
    {type:'measurement',id:'Area',measure:'area',points:['A','Q','F']}
  ]});
  for (var y of [undefined,2,1,5]) assert.deepEqual(await read(page,y),['0.000']);
});
