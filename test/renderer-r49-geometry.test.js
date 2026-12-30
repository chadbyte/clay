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

// Let r = sqrt(10). Internal centres are 0 and r, with radii 2r and r.
// External centres are 0 and 2r, with radii r and |3r - 2r|.
function construction(external,reverse,rotated) {
  var objects = [
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'point',x:1,y:3},
    {id:'C',type:'point',x:rotated ? 3 : 1,y:rotated ? 4 : 0},
    {id:'F',type:'freePoint',x:2,y:6},
    {id:'L',type:'line',points:['A','C']},
    {id:'K',type:'circle',center:'A',through:'B'},
    {id:'T',type:'circle',center:'A',through:'F'},
    {id:'D',type:'intersection',first:external ? 'T' : 'K',second:'L',index:reverse ? 1 : 0}
  ];
  if (external) objects.push(
    {id:'G',type:'point',x:3,y:9},
    {id:'V',type:'circle',center:'A',through:'G'},
    {id:'X',type:'intersection',first:'V',second:'L',index:reverse ? 1 : 0}
  );
  var other = external ? 'K' : 'T';
  objects.push(
    {id:'N',type:'circle',center:'D',through:external ? 'X' : 'A'},
    {id:'R',type:'intersection',first:reverse ? 'N' : other,second:reverse ? other : 'N'},
    {id:'S',type:'intersection',first:reverse ? 'N' : other,second:reverse ? other : 'N',index:1},
    {id:'Gap',type:'measurement',points:['R','S']},
    {id:'Angle',type:'measurement',measure:'angle',points:['A','R','S']},
    {id:'Area',type:'measurement',measure:'area',points:['B','R','S']}
  );
  return {kind:'geometry',objects:objects};
}

[false,true].forEach(function (external) {
  test((external ? 'external' : 'internal') + ' tangency survives reversal and rotation',async function (t) {
    var page = await openPage(t);
    for (var reverse of [false,true]) {
      for (var rotated of [false,true]) {
        await preview(page,'clay-academic',construction(external,reverse,rotated));
        var tangent = ['0.000','Undefined angle','0.000'];
        assert.deepEqual(await read(page),tangent);
        assert.equal((await read(page,6.000000000000001))[0],'Undefined');
        var cut = await read(page,5.999999999999999);
        assert.ok(Number(cut[0]) > 0 && Number(cut[0]) < 1e-6,cut.join(', '));
        assert.deepEqual(await read(page,6),tangent);
      }
    }
  });
});

test('the baseline between two independently constructed centres is exact',async function (t) {
  var page = await openPage(t);
  for (var reverse of [false,true]) {
    var spec = construction(true,false,true);
    // On the same ray the centres lie at r and 3r. The circle through
    // the origin and the circle through 4r each have radius r.
    var objects = spec.objects;
    objects.find(function (o) { return o.id === 'D'; }).first = 'K';
    var free = objects.find(function (o) { return o.id === 'F'; });
    free.x = 4;
    free.y = 12;
    objects.splice(objects.findIndex(function (o) { return o.id === 'N'; }),1,
      {id:'Y',type:'intersection',first:'T',second:'L'},
      {id:'N',type:'circle',center:'D',through:'A'},
      {id:'M',type:'circle',center:'X',through:'Y'}
    );
    ['R','S'].forEach(function (id) {
      var item = objects.find(function (o) { return o.id === id; });
      item.first = reverse ? 'N' : 'M';
      item.second = reverse ? 'M' : 'N';
    });
    await preview(page,'clay-academic',spec);
    var tangent = ['0.000','Undefined angle','0.000'];
    assert.deepEqual(await read(page),tangent);
    assert.equal((await read(page,11))[0],'Undefined');
    assert.ok(Number((await read(page,13))[0]) > 0);
    assert.deepEqual(await read(page,12),tangent);
  }
});
