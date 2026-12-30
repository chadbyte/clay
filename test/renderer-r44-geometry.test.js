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

function construction(mode, reverse) {
  var alias = mode === 'alias';
  var rotated = mode === 'rotated';
  var fraction = mode === 'fraction';
  var objects = [
    {id:'A',type:'point',x:alias ? 0 : -2,y:0},
    {id:'B',type:'point',x:2,y:0},
    {id:'D',type:'freePoint',x:rotated ? -3 : fraction ? 1 : 2,y:rotated ? 2 : fraction ? 1 : 3},
    {id:'E',type:'point',x:rotated ? -1 : 4,y:rotated ? 2 : 3},
    {id:'X',type:'line',points:['A','B']}
  ];
  if (alias) objects.push({id:'Y',type:'perpendicular',line:'X',point:'A'});
  else objects.push(
    {id:'F',type:'point',x:0,y:-1},
    {id:'G',type:'point',x:fraction ? 1 : 0,y:2},
    {id:'Y',type:'line',points:['F','G']}
  );
  var parallel = {id:'M',type:'line',points:reverse ? ['E','B'] : ['B','E']};
  if (reverse) objects.push(parallel);
  objects.push(
    {id:'O',type:'intersection',first:'X',second:'Y'},
    {id:'K',type:'circle',center:alias ? 'A' : 'O',through:'B'},
    {id:'L',type:'line',points:reverse ? ['D','O'] : ['O','D']},
    {id:'P',type:'intersection',first:'K',second:'L',index:reverse ? 1 : 0}
  );
  if (!reverse) objects.push(parallel);
  objects.push({id:'T',type:'perpendicular',line:'M',point:'P'});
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

['alias','axes','rotated','fraction'].forEach(function (mode) {
  test('live tangent through a derived origin, ' + mode,async function (t) {
    var page = await openPage(t);
    var single = ['0.000','Undefined angle','0.000'];
    for (var reverse of [false,true]) {
      var spec = construction(mode,reverse);
      var y = spec.objects[2].y;
      await preview(page,'clay-academic',spec);
      assert.deepEqual(await read(page),single.concat(single));
      for (var dy of [1,Number.EPSILON * 2]) {
        var values = await read(page,y + dy);
        assert.equal([values[0],values[3]].filter(function (v) { return Number(v) > 0; }).length,1);
        assert.deepEqual(await read(page,y),single.concat(single));
      }
    }
  });
});
