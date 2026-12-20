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

async function construction(page, direction, rebuild, branch, offset) {
  var objects = [
    {type:'point',id:'A',x:0,y:0},
    {type:'freePoint',id:'B',x:1,y:1},
    {type:'point',id:'C',x:direction[0],y:direction[1]},
    {type:'circle',id:'K',center:'A',through:'B'},
    {type:'line',id:'L',points:['A','C']},
    {type:'intersection',id:'P',first:'K',second:'L',index:branch}
  ];
  if (rebuild) objects.push({type:'segment',id:'R',points:['P','A']});
  if (offset) objects.push({type:'point',id:'D',x:offset,y:0});
  objects.push(
    {type:'perpendicular',id:'T',point:offset ? 'D' : 'P',line:rebuild ? 'R' : 'L'},
    {type:'intersection',id:'Q',first:'T',second:'K'},
    {type:'intersection',id:'S',first:'K',second:'T',index:1},
    {type:'measurement',id:'PQ',points:['P','Q']},
    {type:'measurement',id:'QS',points:['Q','S']},
    {type:'measurement',id:'AQ',points:['A','Q']}
  );
  await preview(page,'clay-academic',{kind:'geometry',objects});
}

async function readings(page) {
  return page.locator('.geometry-measurements output').allTextContents();
}

test('perpendicular at a derived radius endpoint remains tangent during movement', async function (t) {
  var page = await openPage(t);
  await construction(page,[3,0],false,0);
  assert.deepEqual(await readings(page),['0.000','0.000','1.414']);
  var y = page.getByLabel('Point y',{exact:true});
  for (var value of [0,2,1]) {
    await y.fill(String(value));
    await y.press('Enter');
    assert.deepEqual(await readings(page),['0.000','0.000',Math.hypot(1,value).toFixed(3)]);
  }
});

test('oblique tangents use the selected branch even with a rebuilt radius', async function (t) {
  var page = await openPage(t);
  for (var rebuild of [false,true]) {
    for (var branch of [0,1]) {
      await construction(page,[2,3],rebuild,branch);
      assert.deepEqual(await readings(page),['0.000','0.000','1.414']);
    }
  }
});

test('independent decimal points either side of the true radius are not tangent', async function (t) {
  var page = await openPage(t);
  await construction(page,[3,0],false,0,1.4142135623730951);
  assert.deepEqual(await readings(page),['Undefined','Undefined','Undefined']);
  await construction(page,[3,0],false,0,1.414213562373095);
  var values = await readings(page);
  assert.ok(Number(values[1]) > 0);
  assert.equal(values[2],'1.414');
});

test('a moving chord through the centre becomes a secant again off centre', async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',{kind:'geometry',objects:[
    {type:'point',id:'A',x:0,y:0},
    {type:'point',id:'B',x:1,y:1},
    {type:'point',id:'C',x:-2,y:0},
    {type:'freePoint',id:'D',x:2,y:0},
    {type:'circle',id:'K',center:'A',through:'B'},
    {type:'segment',id:'L',points:['C','D']},
    {type:'intersection',id:'P',first:'K',second:'L'},
    {type:'perpendicular',id:'T',point:'P',line:'L'},
    {type:'intersection',id:'Q',first:'K',second:'T'},
    {type:'intersection',id:'S',first:'K',second:'T',index:1},
    {type:'measurement',id:'QS',points:['Q','S']}
  ]});
  var y = page.getByLabel('Point y',{exact:true});
  assert.deepEqual(await readings(page),['0.000']);
  for (var value of [1,5,0]) {
    await y.fill(String(value));
    await y.press('Enter');
    assert.deepEqual(await readings(page),[value === 5 ? 'Undefined' : (4*value/Math.hypot(4,value)).toFixed(3)]);
  }
});
