var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

function choice() {
  var doc = structuredClone(fixture.sample);
  doc.view = {language:'clay-grid', path:'/choice', cases:['pilot','all'].map(function (value) {
    return {value:value,spec:{title:'Teams',columns:['Scope'],rows:[[value]]}};
  })};
  return doc;
}

async function pageFor(t, mate) {
  var server = await fixture.start(0,{auth:true,mate:mate});
  t.after(function () { server.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({viewport:{width:390,height:800},hasTouch:true,isMobile:true});
  page.setDefaultTimeout(5000);
  var errors = [];
  page.on('pageerror',function (error) { errors.push(error.message); });
  t.after(function () { assert.deepEqual(errors,[]); });
  await page.goto(server.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

async function show(page,doc) {
  await page.evaluate(function (value) { window.render(value); },doc);
}

test('all case controls require complete, distinct domains and a valid default',async function () {
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  function check(doc) { validate(JSON.stringify(doc)); }
  check(choice());
  for (var mutate of [
    function (doc) { doc.view.cases.pop(); },
    function (doc) { doc.view.cases[0].value = 'missing'; },
    function (doc) { doc.messages[0].createSurface.dataModel.choice = ['unknown']; },
    function (doc) { doc.view.cases[0].value = 'all'; },
    function (doc) { doc.messages[0].createSurface.dataModel.choice = []; }
  ]) {
    var doc = choice();
    mutate(doc);
    assert.throws(function () { check(doc); });
  }
  for (var control of [{component:'CheckBox'},{component:'Slider',min:0,max:2,steps:2}]) {
    var example = choice();
    var surface = example.messages[0].createSurface;
    var values = control.component === 'Slider' ? [0,1,2] : [true,false];
    surface.components = [Object.assign({id:'root',label:'Range',value:{'@path':'/choice'}},control)];
    surface.dataModel.choice = values[0];
    var spec = example.view.cases[0].spec;
    example.view.cases = values.map(function (value) { return {value:value,spec:spec}; });
    check(example);
    example.view.cases.pop();
    assert.throws(function () { check(example); });
  }
});

test('bound tabs follow touch and keyboard selection, invalid cases retain source',async function (t) {
  var page = await pageFor(t,false);
  var doc = choice();
  delete doc.view.path;
  doc.view.tabs = 'tabs';
  doc.view.cases.forEach(function (item,i) { item.value = i; });
  doc.view.cases.reverse();
  await show(page,doc);
  var tabs = page.frameLocator('iframe').getByRole('tab');
  await page.getByRole('cell',{name:'pilot'}).waitFor();
  await tabs.nth(1).tap();
  await page.getByRole('cell',{name:'all'}).waitFor();
  await tabs.first().press('Enter');
  await page.getByRole('cell',{name:'pilot'}).waitFor();
  doc.view.cases.pop();
  await show(page,doc);
  await page.getByText('Interactive view unavailable.',{exact:false}).waitFor();
  await page.getByText('Response source',{exact:true}).click();
  assert.match(await page.locator('pre code').innerText(),/clay-grid/);
});

test('numeric fields update bounded slots, clear stale values and recover locally',async function (t) {
  var page = await pageFor(t,false);
  var doc = choice();
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {n:'2',a:1};
  surface.components = [
    {id:'root',component:'Column',children:['entry','scale']},
    {id:'entry',component:'TextField',variant:'number',label:'Count',value:{'@path':'/n'}},
    {id:'scale',component:'Slider',label:'Scale',min:1,max:4,steps:3,value:{'@path':'/a'}}
  ];
  doc.view = {language:'clay-grid',inputs:[{parameter:'n',path:'/n'},{parameter:'a',path:'/a'}],
    spec:{title:'Values',columns:['Count','Scale'],rows:[[{parameter:'n'},{parameter:'a'}]]}};
  await show(page,doc);
  await page.getByRole('cell',{name:'2'}).waitFor();
  var frame = page.frameLocator('iframe');
  var entry = frame.getByRole('spinbutton');
  var requests = [];
  page.on('request',function (r) { requests.push(r.url()); });
  for (var value of ['', '1000001']) {
    await entry.fill(value);
    await page.getByText('Enter a number between',{exact:false}).waitFor();
    assert.equal(await page.getByRole('cell').count(),0);
    await entry.fill('7');
    await page.getByRole('cell',{name:'7'}).waitFor();
  }
  await frame.getByRole('slider').press('ArrowRight');
  await page.getByRole('cell',{name:'2'}).waitFor();
  assert.deepEqual(requests,[]);
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  surface.components[1].variant = 'shortText';
  assert.throws(function () { validate(JSON.stringify(doc)); });
});

test('Mate map layers respond to touch, keyboard and reset without script errors',async function (t) {
  var page = await pageFor(t,true);
  var doc = choice();
  doc.view.language = 'geojson';
  doc.view.cases.forEach(function (item) {
    item.spec = {type:'FeatureCollection',features:[{type:'Feature',properties:{layer:'Sites'},
      geometry:{type:'Point',coordinates:[2,4]}}]};
  });
  await show(page,doc);
  var toggle = page.getByRole('checkbox',{name:'Layer Sites'});
  var point = page.locator('.answer-content svg circle');
  await point.waitFor();
  await toggle.tap();
  assert.equal(await point.isVisible(),false);
  await toggle.press('Space');
  assert.equal(await point.isVisible(),true);
  await toggle.tap();
  await page.getByRole('button',{name:'Reset',exact:true}).tap();
  await point.waitFor();
  assert.equal(await toggle.isChecked(),true);
});

test('a discrete range selects all supplied decimal cases including the default',async function (t) {
  var doc = choice();
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {level:0.3};
  surface.components = [{id:'root',component:'Slider',min:0.1,max:0.5,steps:4,label:'Level',value:{'@path':'/level'}}];
  doc.view.path = '/level';
  doc.view.cases = [0.1,0.2,0.3,0.4,0.5].map(function (n) {
    return {value:n,spec:{title:'Levels',columns:['Level'],rows:[[String(n)]]}};
  });
  var page = await pageFor(t,false);
  await show(page,doc);
  var slider = page.frameLocator('iframe').getByRole('slider');
  await page.getByRole('cell',{name:'0.3'}).waitFor();
  await slider.press('Home');
  for (var item of doc.view.cases) {
    await page.getByRole('cell',{name:String(item.value)}).waitFor();
    await slider.press('ArrowRight');
  }
});

test('calculation and group limits reject oversized data before expensive work',async function () {
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  var compile = (await import('../lib/public/modules/answer-expression.js')).compile;
  assert.throws(function () { compile('1+'.repeat(64)+'1'); });
  assert.throws(function () { compile(' '.repeat(256)+'1'); });
  assert.throws(function () { compile('2^1024')({}); });
  assert.throws(function () { compile('x.constructor()'); });
  assert.equal(compile('1+'.repeat(63)+'1')({}),64);
  var doc = choice();
  doc.view.language = 'clay-group';
  doc.view.cases.forEach(function (item) {
    item.spec = {views:Array(4).fill({language:'clay-grid',spec:item.spec})};
  });
  assert.throws(function () { validate(JSON.stringify(doc)); });
  doc.view = {language:'clay-equation',inputs:Array(9).fill({path:'/a',parameter:'a'}),spec:{expression:'a'}};
  assert.throws(function () { validate(JSON.stringify(doc)); }, /inputs/);
});

test('specialist case previews share the host lifecycle and reject unregistered languages',async function (t) {
  var doc = choice();
  doc.view.language = 'clay-parallel';
  doc.view.cases.forEach(function (item) {
    item.spec = {title:'Text', rows:[['Original',item.value]],rendererVersion:1};
  });
  var page = await pageFor(t,false);
  await show(page,doc);
  var text = page.locator('.answer-parallel li p').last();
  await text.waitFor();
  assert.equal(await text.innerText(),'pilot');
  var old = await page.locator('.answer-content').elementHandle();
  await page.frameLocator('iframe').getByText('Everyone',{exact:true}).tap();
  await page.locator('.answer-parallel').getByText('all',{exact:true}).waitFor();
  await page.waitForFunction(function (node) { return node.previewController.signal.aborted; },old);
  await old.dispose();
  await page.getByRole('button',{name:'Reset',exact:true}).press('Enter');
  await text.waitFor();
  assert.equal(await text.innerText(),'all');
  doc.view.language = 'clay-unknown';
  await show(page,doc);
  await page.getByText('Interactive view unavailable.',{exact:false}).waitFor();
});

test('rapid changes to eight controls publish the final sum and keep unrelated previews mounted',async function (t) {
  var doc = choice();
  var surface = doc.messages[0].createSurface;
  var names = ['a','b','c','d','f','g','h','i'];
  surface.dataModel = {};
  surface.components = [{id:'root',component:'Column',children:names}];
  var inputs = names.map(function (name) {
    surface.dataModel[name] = 1;
    surface.components.push({id:name,component:'Slider',label:name,min:1,max:100,steps:99,value:{'@path':'/'+name}});
    return {parameter:name,path:'/'+name};
  });
  doc.view = {language:'clay-group',inputs:inputs,spec:{views:[
    {language:'clay-equation',spec:{expression:names.join('+')}},
    {language:'clay-grid',spec:{title:'Fixed',columns:['State'],rows:[['stable']]}}
  ]}};
  var page = await pageFor(t,false);
  await show(page,doc);
  var fixed = await page.getByRole('cell',{name:'stable'}).elementHandle();
  var sliders = page.frameLocator('iframe').getByRole('slider');
  await sliders.nth(7).waitFor();
  await sliders.evaluateAll(function (controls) {
    for (var value = 2; value <= 100; value++) {
      controls.forEach(function (input) {
        input.value = String(value);
        input.dispatchEvent(new Event('input',{bubbles:true}));
      });
    }
  });
  await page.waitForFunction(function () { return document.querySelector('.answer-content output')?.textContent.endsWith(' = 800'); });
  assert.equal(await fixed.evaluate(function (cell) { return cell.isConnected; }),true);
  assert.equal(await page.locator('.answer-view').count(),2);
  await fixed.dispose();
});

test('a bound slider and its preview start on the same browser step', async function (t) {
  var page = await pageFor(t, false);
  var doc = choice();
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {n:3};
  surface.components = [{id:'root',component:'Slider',label:'Scale',value:{'@path':'/n'},min:0,max:10,steps:2}];
  doc.view = {language:'clay-grid',path:'/n',parameter:'n',
    spec:{title:'Preview',columns:['N'],rows:[[{parameter:'n'}]]}};
  await show(page, doc);
  var slider = page.frameLocator('iframe').getByRole('slider');
  await page.getByRole('cell',{name:'5',exact:true}).waitFor();
  assert.equal(await slider.inputValue(),'5');
  await slider.press('ArrowLeft');
  await page.getByRole('cell',{name:'0',exact:true}).waitFor();
});

test('a remounted inner tab restores the matching preview', async function (t) {
  var page = await pageFor(t, false);
  var doc = choice();
  doc.messages[0].createSurface.components = [
    {id:'root',component:'Tabs',tabs:[{title:'Outer A',child:'inner'},{title:'Outer B',child:'b'}]},
    {id:'inner',component:'Tabs',tabs:[{title:'First',child:'x'},{title:'Second',child:'y'}]}
  ].concat(['x','y','b'].map(function (id) { return {id:id,component:'Text',text:id}; }));
  delete doc.view.path;
  doc.view.tabs = 'inner';
  doc.view.cases.forEach(function (item,i) { item.value = i; });
  await show(page, doc);
  var frame = page.frameLocator('iframe');
  await page.getByRole('cell',{name:'pilot'}).waitFor();
  await frame.getByRole('tab',{name:'Second'}).click();
  await page.getByRole('cell',{name:'all'}).waitFor();
  await frame.getByRole('tab',{name:'Outer B'}).click();
  await page.locator('.answer-view').waitFor({state:'detached'});
  await frame.getByRole('tab',{name:'Outer A'}).click();
  await frame.getByRole('tab',{name:'First',selected:true}).waitFor();
  await page.getByRole('cell',{name:'pilot'}).waitFor();
});

test('bound Vega inline url columns remain literal and external sources stay blocked', async function (t) {
  var page = await pageFor(t, false);
  var doc = choice();
  doc.view.language = 'vega-lite';
  doc.view.cases.forEach(function (item,i) {
    item.spec = {title:'Visits',mark:'bar',data:{values:[{url:'Home',count:i+1}]},
      encoding:{x:{field:'url',type:'nominal'},y:{field:'count',type:'quantitative'}}};
  });
  await show(page, doc);
  await page.locator('.role-mark > *').first().waitFor();
  assert.match(await page.locator('.answer-content').innerText(),/Home/);
  doc.view.cases[0].spec.data.url = 'https://example.invalid/data';
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  assert.throws(function () { validate(JSON.stringify(doc)); },/Unsupported bound view field/);
});

test('parallel passages retain pairing, order and independent text direction', async function (t) {
  var doc = choice();
  var rows = [['First','שלום'],['مرحبا','Second'],['Third','Fourth']];
  doc.view.language = 'clay-parallel';
  doc.view.cases.forEach(function (item) { item.spec = {title:'Text',rows:rows}; });
  var page = await pageFor(t,false);
  await show(page,doc);
  var pairs = page.locator('.answer-parallel li');
  await pairs.first().waitFor();
  var actual = await pairs.evaluateAll(function (items) {
    return items.map(function (li) {
      return Array.from(li.querySelectorAll('p'),function (p) { return [p.textContent,getComputedStyle(p).direction]; });
    });
  });
  assert.deepEqual(actual,[
    [['First','ltr'],['שלום','rtl']],
    [['مرحبا','rtl'],['Second','ltr']],
    [['Third','ltr'],['Fourth','ltr']]
  ]);
});
