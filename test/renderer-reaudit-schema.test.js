var test = require('node:test');
var assert = require('node:assert/strict');

async function validator(id) {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === id; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  return function (spec) { return api.validateSource(JSON.stringify(spec),entry.schema,entry.constraints,entry.version); };
}

test('the catalogue separates the 48 circuit components from the 12 CAD parts', async function () {
  var check = await validator('clay-engineering');
  function checkParts(kind, size) {
    check({kind:kind,title:'Test',parts:Array(size).fill(kind === 'cad' ? {type:'box',size:[1,2,3]} : {type:'and',x:60,y:50}),wires:[[1,2,3,4]]});
  }
  checkParts('circuit',13);
  checkParts('circuit',48);
  assert.throws(function () { checkParts('circuit',49); });
  checkParts('cad',12);
  assert.throws(function () { checkParts('cad',13); });
});

test('all declared variants expose their required inputs and enforce their own limits', async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  for (var entry of catalog.entries) {
    if (!entry.schema.kinds) continue;
    assert.deepEqual(Object.keys(entry.schema.variants).sort(),entry.schema.kinds.slice().sort());
  }
  var plot = await validator('clay-plot');
  plot({kind:'function',title:'Line',min:0,max:1,expression:'x'});
  assert.throws(function () { plot({kind:'function',title:'Line'}); });
  assert.throws(function () { plot({kind:'interval',title:'Bad',values:[['A',2]]}); });
  assert.throws(function () { plot({kind:'heatmap',title:'Bad',values:[['A',2,3]]}); });
  assert.throws(function () { plot({kind:'vector',title:'Bad',values:Array(401).fill([0,1,2,3])}); });
  for (var pair of [['clay-academic','structure'],['clay-engineering','fits'],['clay-specialised','musicxml']]) {
    if (!catalog.entries.some(function (item) { return item.id === pair[0]; })) continue;
    var check = await validator(pair[0]);
    assert.throws(function () { check({kind:pair[1]}); });
  }
});

test('a 48-part circuit reaches the actual preview through both validation paths', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(app.url);
  await page.evaluate(async function () {
    var api = await import('/modules/answer-renderers.js');
    var row = document.createElement('div');
    row.className = 'msg-assistant';
    var parts = Array.from({length:48}, function (_, i) {
      return {type:'and',x:40+80*(i%8),y:45+55*Math.floor(i/8)};
    });
    var source = JSON.stringify({kind:'circuit',parts:parts,wires:[[50,50,100,50]]});
    for (var padding of [0,17000]) {
      var pre = document.createElement('pre'), code = document.createElement('code');
      code.className = 'language-clay-engineering';
      code.textContent = source.replace(',', ',' + ' '.repeat(padding));
      pre.append(code);
      row.append(pre);
    }
    document.querySelector('main').replaceChildren(row);
    api.renderAnswerBlocks(row);
  });
  await page.waitForFunction(function () {
    return document.querySelectorAll('main svg path title').length === 96;
  });
  assert.equal(await page.getByText('Components and connections',{exact:true}).count(),2);
});
