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

function construction(indirect,reverse) {
  var objects = [
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'point',x:2,y:0},
    {id:'D',type:'freePoint',x:2,y:3},
    {id:'K',type:'circle',center:'A',through:'B'},
    {id:'L',type:'line',points:reverse ? ['D','A'] : ['A','D']},
    {id:'P',type:'intersection',first:'K',second:'L',index:reverse ? 1 : 0},
    {id:'M',type:'circle',center:indirect ? 'B' : 'D',through:'P'}
  ];
  if (indirect) objects.push(
    {id:'R',type:'intersection',first:'K',second:'M',index:1},
    {id:'H',type:'line',points:['A','R']},
    {id:'T',type:'perpendicular',line:reverse ? 'H' : 'L',point:'R'}
  );
  var target = indirect ? 'T' : 'M';
  for (var i of [0,1]) {
    var id = 'Q' + i;
    objects.push(
      {id:id,type:'intersection',first:reverse ? target : 'K',second:reverse ? 'K' : target,index:i},
      {id:'Gap'+i,type:'measurement',points:['P',id]},
      {id:'Angle'+i,type:'measurement',measure:'angle',points:['B','P',id]},
      {id:'Area'+i,type:'measurement',measure:'area',points:['B','P',id]}
    );
  }
  return {kind:'geometry',objects:objects};
}

for (var indirect of [false,true]) {
  test(indirect ? 'a second name for an intersection inherits its radial line' :
    'both branches of tangent circles reuse the point on their line of centres', check(indirect));
}

function check(indirect) {
  return async function (t) {
    var page = await openPage(t);
    var single = ['0.000','Undefined angle','0.000'];
    for (var reverse of [false,true]) {
      await preview(page,'clay-academic',construction(indirect,reverse));
      for (var y of [3,4,5,3]) assert.deepEqual(await read(page,y),single.concat(single));
    }
  };
}

test('a centre just off the radius leaves a genuine short chord',async function (t) {
  var page = await openPage(t);
  var spec = construction(false,false);
  spec.objects.find(function (o) { return o.id === 'D'; }).type = 'point';
  spec.objects.unshift({id:'E',type:'freePoint',x:2,y:3.0000000000000004});
  spec.objects.find(function (o) { return o.id === 'M'; }).center = 'E';
  await preview(page,'clay-academic',spec);
  var values = await read(page);
  assert.equal(values[0],'0.000');
  assert.equal(values[3],'2.46154e-16');
  var tangent = ['0.000','Undefined angle','0.000'];
  assert.deepEqual(await read(page,3),tangent.concat(tangent));
  var opposite = await read(page,2.9999999999999996);
  assert.equal(opposite[0],'2.46154e-16');
  assert.equal(opposite[3],'0.000');
  assert.deepEqual(await read(page,3),tangent.concat(tangent));
});
