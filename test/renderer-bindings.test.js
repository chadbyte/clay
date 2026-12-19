var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

function linked(views) {
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = { a:2 };
  surface.components = [{id:'root', component:'Slider', label:'Scale', min:1, max:5, steps:4, value:{'@path':'/a'}}];
  doc.view = { language:'clay-group', path:'/a', parameter:'a', spec:{views:views} };
  return doc;
}

function grid(value) {
  return { language:'clay-grid', spec:{title:'Table', columns:['Value'], rows:[[value]]} };
}

async function open(t, doc) {
  var server = await fixture.start(0, { auth:true, mate:true });
  t.after(function () { server.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ viewport:{ width:390, height:780 } });
  page.setDefaultTimeout(7000);
  await page.goto(server.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(function (value) { window.render(value); },doc);
  return page;
}

test('one slider updates grid, chart and scene locally and reset uses the latest input', async function (t) {
  var slot = {parameter:'a'};
  var doc = linked([grid(slot),
    {language:'vega-lite',spec:{title:'Chart',data:{values:[{name:'A',height:slot}]},mark:'bar',
      encoding:{x:{field:'name',type:'nominal'},y:{field:'height',type:'quantitative'}}}},
    {language:'clay-3d',spec:{title:'Shape',objects:[{type:'box',size:[slot,1,1]}]}}
  ]);
  var page = await open(t,doc);
  await page.getByRole('cell',{name:'2'}).waitFor();
  var marks = page.locator('.role-mark > *');
  assert.match(await marks.first().getAttribute('aria-label'),/height: 2/);
  var drawing = page.locator('section[aria-label="Shape"] svg');
  var before = await drawing.innerHTML();
  var requests = [];
  page.on('request',function (request) { if (request.method() !== 'GET' || !request.url().startsWith(new URL(page.url()).origin+'/modules/') && !request.url().startsWith(new URL(page.url()).origin+'/vendor/')) requests.push(request.url()); });
  await page.frameLocator('iframe').getByRole('slider').first().press('ArrowRight');
  await page.getByRole('cell',{name:'3'}).waitFor();
  assert.match(await marks.first().getAttribute('aria-label'),/height: 3/);
  assert.notEqual(await drawing.innerHTML(),before);
  await page.getByRole('searchbox').fill('absent');
  await page.getByRole('button',{name:'Reset',exact:true}).first().click();
  await page.getByRole('cell',{name:'3'}).waitFor();
  assert.deepEqual(requests,[]);
});

test('independent filters and rotation persist while a bound value changes', async function (t) {
  var doc = linked([grid('Static'),{language:'clay-3d',spec:{title:'Solid',objects:[{type:'box'}]}},
    {language:'clay-equation',spec:{expression:'a+1'}}]);
  var page = await open(t,doc);
  await page.getByRole('searchbox').fill('Sta');
  var turn = page.getByRole('slider',{name:'Rotate'});
  await turn.press('ArrowRight');
  var initial = await turn.inputValue();
  await page.frameLocator('iframe').getByRole('slider').first().press('ArrowRight');
  await page.waitForFunction(function () { return document.querySelector('.answer-content output')?.textContent === 'a+1 = 4'; });
  assert.equal(await page.getByRole('searchbox').inputValue(),'Sta');
  assert.equal(await turn.inputValue(),initial);
});

test('bindings reject remote or executable fields, unlisted slots and out-of-range defaults',async function () {
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  var doc = linked([grid({parameter:'a'})]);
  validate(JSON.stringify(doc));
  for (var key of ['url','src','onclick','@call','transform']) {
    var copy = structuredClone(doc);
    copy.view.spec.views[0].spec[key] = 'https://example.invalid/input';
    assert.throws(function () { validate(JSON.stringify(copy)); });
  }
  doc.view.spec.views[0].spec.rows = [['fixed']];
  doc.view.spec.views[0].spec.title = {parameter:'a'};
  assert.throws(function () { validate(JSON.stringify(doc)); },/Unused parameter/);
  doc = linked([grid({parameter:'a'})]);
  doc.messages[0].createSurface.dataModel.a = 9;
  assert.throws(function () { validate(JSON.stringify(doc)); },/slider/);
});

test('quadratic controls update only the curve, equation and table that use each parameter', async function (t) {
  var doc = linked([
    {language:'clay-plot',spec:{title:'Curve',kind:'function',expression:'a*x^2+b',min:-2,max:2}},
    {language:'clay-equation',spec:{expression:'a*t^2+b'}},
    grid({parameter:'t'})
  ]);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a:2,b:1,t:3};
  var keys = Object.keys(surface.dataModel);
  surface.components = [{id:'root',component:'Column',children:keys}].concat(keys.map(function (key) {
    return {id:key,component:'Slider',label:key,min:-5,max:5,steps:10,value:{'@path':'/'+key}};
  }));
  delete doc.view.path;
  delete doc.view.parameter;
  doc.view.inputs = keys.map(function (key) { return {parameter:key,path:'/'+key}; });
  var page = await open(t,doc);
  var sliders = page.frameLocator('iframe').getByRole('slider');
  var curve = page.locator('.role-mark > *').first();
  var line = await curve.elementHandle();
  assert.match(await curve.getAttribute('aria-label'),/y: 9/);
  var output = page.locator('.answer-content output');
  assert.equal(await output.textContent(),'a*t^2+b = 19');
  await sliders.nth(2).press('ArrowRight');
  await page.getByRole('cell',{name:'4'}).waitFor();
  assert.equal(await output.textContent(),'a*t^2+b = 33');
  assert.ok(await line.evaluate(function (el) { return el.isConnected; }));
  await sliders.first().press('ArrowRight');
  await page.locator('.role-mark > [aria-label*="y: 13"]').first().waitFor();
  assert.equal(await output.textContent(),'a*t^2+b = 49');
  assert.match(await curve.getAttribute('aria-label'),/y: 13/);
});

test('the displayed power groups the same exponent as the arithmetic parser',async function () {
  var compile = (await import('../lib/public/modules/answer-expression.js')).compile;
  var fn = compile('2^(1+2)^2');
  assert.equal(fn.tex,'2^{(1+2)^{2}}');
  assert.equal(fn({}),512);
});

test('one choice changes the map, timeline and tree together', async function (t) {
  var doc = structuredClone(fixture.sample);
  doc.view = {language:'clay-group',path:'/choice',cases:['pilot','all'].map(function (name,i) {
    return {value:name,spec:{views:[
      {language:'geojson',spec:{type:'FeatureCollection',features:[
        {type:'Feature',properties:{name:name,layer:name},geometry:{type:'Point',coordinates:[i,0]}}
      ]}},
      {language:'clay-timeline',spec:{title:'Dates',events:[{label:'Visit '+name,start:'2026-05-0'+(i+1)}]}},
      {language:'clay-tree',spec:{kind:'syntax',title:'Tree '+name,nodes:[
        {id:'s',label:'S'},{id:'n',label:name}],edges:[['s','n']]}}
    ]}};
  })};
  var page = await open(t,doc);
  for (var name of ['pilot','all']) {
    if (name === 'all') await page.frameLocator('iframe').getByText('Everyone',{exact:true}).click();
    await page.getByRole('checkbox',{name:'Layer '+name}).waitFor();
    await page.getByText('Visit '+name,{exact:true}).waitFor();
    await page.locator('section[aria-label="Tree '+name+'"] canvas').waitFor();
    assert.equal(await page.locator('.answer-view').count(),3);
  }
});

test('choice diagrams use the existing DOT parser and isolate an unsupported graph', async function (t) {
  var doc = structuredClone(fixture.sample);
  doc.view = {language:'clay-group',path:'/choice',cases:['pilot','all'].map(function (name,i) {
    return {value:name,spec:{views:[
      {language:'dot',spec:{source:i ? 'digraph Build { A [image="bad"]; }' : 'digraph Build { Test -> Ship; }'}},
      {language:'clay-parallel',spec:{title:'Translation',rows:[['Example',name]]}}
    ]}};
  })};
  var page = await open(t,doc);
  await page.locator('canvas[aria-label="Build"]').waitFor();
  await page.frameLocator('iframe').getByText('Everyone',{exact:true}).click();
  await page.getByText('Preview unavailable. Check the response source.',{exact:true}).waitFor();
  assert.equal(await page.locator('.answer-parallel li p').last().textContent(),'all');
});

test('changing a candle average and linked cell preserves the independent grid filter', async function (t) {
  var slot = {parameter:'a'};
  var independent = grid('Keep');
  independent.spec.rows.push(['Hide']);
  var doc = linked([independent, grid(slot), {
    language:'clay-specialised',
    spec:{kind:'candles',period:slot,rows:[
      ['A',1,2,1,2,10],['B',2,4,2,4,20],['C',4,6,4,6,30],
      ['D',6,8,6,8,40],['E',8,10,8,10,50]
    ]}
  }]);
  var page = await open(t,doc);
  var filter = page.getByRole('searchbox').first();
  var average = page.locator('.specialised-view output');
  await page.getByRole('cell',{name:'Hide'}).waitFor();
  await filter.fill('Keep');
  await page.getByRole('cell',{name:'Hide'}).waitFor({state:'hidden'});
  assert.match(await average.innerText(), /MA 2 = 9$/);
  var original = await filter.elementHandle();
  await page.frameLocator('iframe').getByRole('slider').press('ArrowRight');
  await page.getByRole('cell',{name:'3',exact:true}).waitFor();
  await average.filter({hasText:/MA 3 = 8$/}).waitFor();
  assert.equal(await original.evaluate(function (input) { return input.isConnected; }), true);
  assert.equal(await filter.inputValue(), 'Keep');
  assert.equal(await page.getByRole('cell',{name:'Keep'}).count(), 1);
  assert.equal(await page.getByRole('cell',{name:'Hide'}).count(), 0);
});

test('rapid inputs leave the plot, equation and grid on the same final value after reset', async function (t) {
  var doc = linked([
    {language:'clay-plot',spec:{title:'Curve',kind:'function',expression:'a*x^2+1',min:-2,max:2}},
    {language:'clay-equation',spec:{expression:'a*2^2+1'}},
    grid({parameter:'a'})
  ]);
  var page = await open(t,doc);
  var slider = page.frameLocator('iframe').getByRole('slider').first();
  async function check(value,expected) {
    await page.getByRole('cell',{name:String(value),exact:true}).waitFor();
    var samples = page.locator('table[aria-label^="Curve readings"] tbody tr');
    await samples.last().waitFor({state:'attached'});
    assert.deepEqual(await samples.evaluateAll(function (rows) {
      return rows.map(function (row) {
        return Array.from(row.cells, function (cell) { return cell.textContent; });
      });
    }), [-2,-1.5,-1,-0.5,0,0.5,1,1.5,2].map(function (x) {
      return [String(x), String(value*x*x+1)];
    }));
    assert.equal(await page.locator('.answer-content output').textContent(),'a*2^2+1 = '+expected);
    assert.match(await page.locator('.role-mark > *').first().getAttribute('aria-label'),
      new RegExp('y: '+expected+'(?![.0-9])'));
  }
  await check(2,9);
  await slider.evaluate(function (input) {
    [5,1,3,2,4].forEach(function (v) {
      input.value = String(v);
      input.dispatchEvent(new Event('input',{bubbles:true}));
    });
  });
  await check(4,17);
  await page.getByRole('searchbox').fill('absent');
  assert.equal(await page.getByRole('cell',{name:'4',exact:true}).count(),0);
  await page.locator('section[aria-label="Table"]').getByRole('button',{name:'Reset',exact:true}).click();
  await check(4,17);
});
