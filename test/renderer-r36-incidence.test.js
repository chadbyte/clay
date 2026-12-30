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

async function show(page, y, direction, reverse) {
  var objects = [
    {type:'point',id:'A',x:0,y:0},
    {type:'freePoint',id:'B',x:1,y:y},
    {type:'point',id:'C',x:direction[0],y:direction[1]},
    {type:'circle',id:'K',center:'A',through:'B'},
    {type:'line',id:'L',points:['A','C']},
    {type:'intersection',id:'P',first:'K',second:'L'},
    {type:'segment',id:'R',points:reverse ? ['P','A'] : ['A','P']},
    {type:'intersection',id:'Q',first:'K',second:'R',index:reverse ? 1 : 0},
    {type:'intersection',id:'Other',first:'R',second:'K',index:reverse ? 0 : 1},
    {type:'intersection',id:'U',first:'R',second:'L'},
    {type:'line',id:'M',points:['Q','C']},
    {type:'intersection',id:'V',first:'M',second:'L'},
    {type:'circle',id:'N',center:'A',through:'P'},
    {type:'segment',id:'Chord',points:['B','P']},
    {type:'intersection',id:'W',first:'Chord',second:'N'},
    {type:'intersection',id:'End',first:'Chord',second:'L'}
  ];
  [['PQ','P','Q'],['Outside','A','Other'],['AU','A','U'],['AV','A','V'],['PW','P','W']].forEach(function (row) {
    objects.push({type:'measurement',id:row[0],points:row.slice(1)});
  });
  objects.push(
    {type:'measurement',id:'Area',measure:'area',points:['A','P','C']},
    {type:'measurement',id:'Straight',measure:'angle',points:['A','P','C']},
    {type:'measurement',id:'Same',measure:'angle',points:['P','A','C']},
    {type:'measurement',id:'PE',points:['P','End']}
  );
  await preview(page,'clay-academic',{kind:'geometry',objects});
}

async function readings(page) {
  return page.locator('.geometry-measurements output').allTextContents();
}

test('derived radius endpoints survive both segment orientations and movement',async function (t) {
  var page = await openPage(t);
  for (var reverse of [false,true]) {
    await show(page,5,[3,0],reverse);
    assert.deepEqual((await readings(page)).slice(0,2),['0.000','Undefined']);
    var field = page.getByLabel('Point y',{exact:true});
    for (var y of [1,6,5]) {
      await field.fill(String(y));
      await field.press('Enter');
      assert.deepEqual((await readings(page)).slice(0,2),['0.000','Undefined']);
    }
  }
});

test('rebuilt lines and chords retain incidence, area and angles in either direction',async function (t) {
  var page = await openPage(t);
  for (var reverse of [false,true]) {
    await show(page,2,[2,3],reverse);
    assert.deepEqual(await readings(page),['0.000','Undefined','Undefined','Undefined','0.000','0.000','180.00°','0.00°','0.000']);
  }
});

test('independent endpoints just inside the circle stay disjoint and noncollinear',async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',{kind:'geometry',objects:[
    {type:'point',id:'A',x:0,y:0},
    {type:'point',id:'B',x:1,y:5},
    {type:'point',id:'C',x:5.0990195135927845,y:1e-18},
    {type:'point',id:'D',x:1,y:0},
    {type:'circle',id:'K',center:'A',through:'B'},
    {type:'segment',id:'R',points:['A','C']},
    {type:'line',id:'L',points:['A','D']},
    {type:'intersection',id:'Q',first:'K',second:'R'},
    {type:'intersection',id:'U',first:'R',second:'L'},
    {type:'measurement',id:'AQ',points:['A','Q']},
    {type:'measurement',id:'AU',points:['A','U']},
    {type:'measurement',id:'Area',measure:'area',points:['A','C','D']},
    {type:'measurement',id:'Angle',measure:'angle',points:['C','A','D']}
  ]});
  var values = await readings(page);
  assert.deepEqual(values.slice(0,2),['Undefined','0.000']);
  assert.ok(Number(values[2]) > 0 && parseFloat(values[3]) > 0);
});

test('perpendiculars inherit parallel directions and short segments retain their own bounds',async function (t) {
  var page = await openPage(t);
  await preview(page,'clay-academic',{kind:'geometry',objects:[
    {type:'point',id:'A',x:0,y:0},
    {type:'point',id:'B',x:1,y:2},
    {type:'point',id:'C',x:2,y:3},
    {type:'circle',id:'K',center:'A',through:'B'},
    {type:'line',id:'L',points:['A','C']},
    {type:'intersection',id:'P',first:'K',second:'L'},
    {type:'segment',id:'R',points:['A','P']},
    {type:'perpendicular',id:'T',line:'L',point:'P'},
    {type:'perpendicular',id:'U',line:'R',point:'P'},
    {type:'perpendicular',id:'V',line:'R',point:'C'},
    {type:'intersection',id:'Same',first:'T',second:'U'},
    {type:'intersection',id:'Parallel',first:'T',second:'V'},
    {type:'intersection',id:'Beyond',first:'V',second:'R'},
    {type:'measurement',id:'D',points:['P','Same']},
    {type:'measurement',id:'E',points:['P','Parallel']},
    {type:'measurement',id:'F',points:['P','Beyond']}
  ]});
  assert.deepEqual(await readings(page),['Undefined','Undefined','Undefined']);
});
