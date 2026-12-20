var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function setup(t) {
  var app = await fixture.start(0, { auth:true, mate:true });
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({viewport:{width:390,height:800}});
  page.setDefaultTimeout(6000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

var sources = [
  {language:'clay-3d',spec:{title:'Objects',objects:[{type:'box'},{type:'sphere',position:[2,0,0]}]}},
  {language:'clay-engineering',spec:{kind:'cad',title:'Parts',parts:[
    {type:'box',size:[1,2,3]}, {type:'sphere',size:[2,2,2],position:[3,0,0]}
  ]}},
  {language:'clay-specialised',spec:{kind:'candles',rows:[['A',1,4,0,2,10],['B',2,6,1,4,20]]}},
  {language:'clay-timeline',spec:{title:'Dates',events:[
    {label:'Later',start:'2026-02-01'}, {label:'Earlier',start:'2026-01-01'}
  ]}},
  {language:'clay-parallel',spec:{title:'Translations',rows:[['Hello','Bonjour'],['Bye','Au revoir']]}},
  {language:'clay-grid',spec:{title:'Sites',columns:['Site'],rows:[['A'],['B']]}},
  {language:'geojson',spec:{type:'FeatureCollection',features:['A','B'].map(function (name,i) {
    return {type:'Feature',properties:{name:name},geometry:{type:'Point',coordinates:[i,i]}};
  })}},
  {language:'vega-lite',spec:{title:'Sites',mark:'bar',data:{values:[{a:'A',b:1},{a:'B',b:2}]},
    encoding:{x:{field:'a',type:'nominal'},y:{field:'b',type:'quantitative'}}}}
];

function linked(source) {
  var doc = structuredClone(fixture.sample);
  doc.view = {language:'clay-group',path:'/choice',selectFrom:0,cases:['pilot','all'].map(function (value,i) {
    return {value:value,spec:{views:[source,
      {language:'clay-academic',spec:{kind:'math',expression:'a*3',variables:{a:i+1}}},
      {language:'clay-grid',spec:{title:'Result',columns:['Location'],rows:[[i?'South':'North']]}}
    ]}};
  })};
  return doc;
}

sources.forEach(function (source) {
  test(source.language + ' selection updates the control, grid and calculation', async function (t) {
    var page = await setup(t);
    await page.evaluate(function (doc) { window.render(doc); }, linked(source));
    await page.getByRole('cell',{name:'North'}).waitFor();
    if (source.language === 'clay-timeline') {
      await page.getByLabel('End date', {exact:true}).fill('2026-01-15');
      assert.equal(await page.locator('main [data-answer-index]').count(), 1);
      await page.getByLabel('End date', {exact:true}).press('Escape');
      await page.getByText('Reset date filter').press('Enter');
    }
    var mark = page.locator('main [data-answer-index="1"]').first();
    assert.equal(await mark.getAttribute('aria-pressed'), 'false');
    await mark.evaluate(function (el) { el.dispatchEvent(new MouseEvent('click',{bubbles:true})); });
    await page.waitForTimeout(100);
    assert.equal(await mark.getAttribute('aria-pressed'), 'false');
    await mark.evaluate(function (el) { el.scrollIntoView({block:'center'}); });
    await mark.click();
    await page.getByRole('cell',{name:'South'}).waitFor();
    assert.equal(await mark.getAttribute('aria-pressed'), 'true');
    await page.locator('main output').filter({hasText:'a*3 = 6'}).waitFor();
    if (source.language === 'clay-specialised') {
      assert.equal(await page.getByRole('slider',{name:'Period',exact:true}).inputValue(), '1');
      await page.getByRole('slider',{name:'Period',exact:true}).press('ArrowLeft');
      await page.getByRole('cell',{name:'North'}).waitFor();
      assert.equal(await mark.getAttribute('aria-pressed'), 'false');
    }
    await page.locator('main [data-answer-index="0"]').first().press('Enter');
    await page.getByRole('cell',{name:'North'}).waitFor();
    await page.frameLocator('iframe').getByText('Everyone',{exact:true}).click();
    await page.getByRole('cell',{name:'South'}).waitFor();
  });
});

test('one slider drives academic maths, CAD and a moving average together', async function (t) {
  var page = await setup(t);
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a:2};
  surface.components = [{id:'root',component:'Slider',label:'Scale',min:1,max:3,steps:2,value:{'@path':'/a'}}];
  var slot = {parameter:'a'};
  doc.view = {language:'clay-group',path:'/a',parameter:'a',spec:{views:[
    {language:'clay-academic',spec:{kind:'math',expression:'a*3',variables:{a:2}}},
    {language:'clay-engineering',spec:{kind:'cad',title:'Box',parts:[{type:'box',size:[slot,2,4]}]}},
    {language:'clay-specialised',spec:{kind:'candles',rows:[['A',1,4,0,2,10],['B',2,6,1,4,20],['C',4,8,3,7,30]],period:slot}}
  ]}};
  await page.evaluate(function (value) { window.render(value); },doc);
  for (var i of [2,3]) {
    if (i === 3) await page.frameLocator('iframe').getByRole('slider').press('ArrowRight');
    await page.locator('main output').filter({hasText:i === 2 ? 'MA 2 = 5.5' : 'MA 3 = 4.333333333'}).waitFor();
    await page.locator('main output').filter({hasText:'a*3 = ' + i*3}).waitFor();
    assert.equal(await page.getByLabel('Part 1 X').inputValue(),String(i));
  }
});

test('selection is restricted to stable, bounded, local sources', async function () {
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  var doc = linked(sources.find(function (item) { return item.language === 'clay-grid'; }));
  validate(JSON.stringify(doc));
  for (var source of [-1, 1, 3, '0', false, null, 0.5]) {
    var changed = structuredClone(doc);
    changed.view.selectFrom = source;
    assert.throws(function () { validate(JSON.stringify(changed)); });
  }
  var mismatched = JSON.parse(JSON.stringify(doc));
  mismatched.view.cases[1].spec.views[0].spec.rows.reverse();
  assert.throws(function () { validate(JSON.stringify(mismatched)); });
  var remote = structuredClone(doc);
  remote.view.cases[0].spec.views[0].spec.url = 'https://example.invalid';
  assert.throws(function () { validate(JSON.stringify(remote)); });
  var duplicate = structuredClone(sources.find(function (item) { return item.language === 'vega-lite'; }));
  duplicate.spec.data.values[1].a = 'A';
  assert.throws(function () { validate(JSON.stringify(linked(duplicate))); });
});

test('registry assets are current and the frame excludes renderer engines', function () {
  var fs = require('node:fs');
  require('node:child_process').execFileSync(process.execPath, [require.resolve('../scripts/build-renderer-registry'), '--check']);
  var frame = fs.readFileSync(require.resolve('../lib/public/a2ui/runtime.js'), 'utf8');
  assert.ok(Buffer.byteLength(frame) < 640000);
  assert.doesNotMatch(frame, /answer-charts\.js|academic-calculation\.js|engineering-fits-data\.js/);
});

test('bound slider domains respect every dependent field', async function () {
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a:2};
  var slider = {id:'root',component:'Slider',label:'Scale',min:1,max:3,steps:4,value:{'@path':'/a'}};
  surface.components = [slider];
  var slot = {parameter:'a'};
  var views = [{language:'clay-academic',spec:{kind:'math',expression:'a*3'}}];
  doc.view = {language:'clay-group',path:'/a',parameter:'a',spec:{views}};
  function check() { validate(JSON.stringify(doc)); }
  check();
  for (var item of [
    {language:'clay-engineering',spec:{kind:'cad',parts:[{type:'box',size:[slot,2,4]}]}},
    {language:'clay-specialised',spec:{kind:'candles',rows:[['A',1,4,0,2,10],['B',2,6,1,4,20],['C',4,8,3,7,30]],period:slot}}
  ]) {
    views[1] = item;
    slider.steps = 4;
    assert.throws(check, /Slider range/);
    slider.steps = 2;
    check();
    slider.min = -1;
    assert.throws(check, /Slider range/);
    slider.min = 1;
  }
  slider.max = 5;
  assert.throws(check, /Slider range/);
});

test('maths and chemistry load lazily without any external requests', async function (t) {
  var page = await setup(t);
  var origin = new URL(page.url()).origin;
  var external = [], failures = [];
  await page.route('**/*', function (route) {
    var url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    external.push(url.href);
    return route.abort();
  });
  page.on('requestfailed', function (request) { failures.push(request.url()); });
  await page.addScriptTag({url:origin + '/vendor/markdown/marked.min.js'});
  await page.addScriptTag({url:origin + '/vendor/markdown/purify.min.js'});
  assert.equal(await page.evaluate(function () { return typeof window.katex; }), 'undefined');
  await page.evaluate(async function () {
    var math = await import('/modules/markdown-math.js');
    var main = document.querySelector('main');
    main.replaceChildren();
    for (var text of ['$x^2$', '$\\ce{H2O}$']) {
      var span = document.createElement('span');
      span.className = 'clay-math';
      span.textContent = text;
      main.appendChild(span);
    }
    math.renderChatMath(main);
  });
  await page.locator('main .katex-html').nth(1).waitFor();
  await page.evaluate(async function () {
    await document.fonts.ready;
    if (!Array.from(document.fonts).some(function (font) {
      return font.family.startsWith('KaTeX') && font.status === 'loaded';
    })) throw Error('Missing local KaTeX fonts');
  });
  assert.deepEqual(external, []);
  assert.deepEqual(failures, []);
});

test('linked points retain a 24 pixel pointer target after resizing', async function (t) {
  var page = await setup(t);
  var source = structuredClone(sources.find(function (item) { return item.language === 'vega-lite'; }));
  source.spec.mark = 'point';
  await page.evaluate(function (doc) { window.render(doc); }, linked(source));
  await page.getByRole('cell', {name:'North'}).waitFor();
  for (var width of [390, 850]) {
    await page.setViewportSize({width, height:800});
    var mark = page.locator('main [data-answer-index="1"]').first();
    await mark.evaluate(function (el) { el.scrollIntoView({block:'center'}); });
    await page.waitForFunction(function () {
      var hit = document.querySelector('main svg.marks > rect[data-hit-index="1"]');
      var box = hit?.getBoundingClientRect();
      return box && Math.abs(box.width - 24) < 0.01 && Math.abs(box.height - 24) < 0.01;
    });
    var hit = page.locator('main rect[data-hit-index="1"]');
    var box = await mark.boundingBox(), area = await hit.boundingBox();
    assert.ok(Math.abs(box.x + box.width / 2 - area.x - 12) < 0.1);
    await hit.click({position:{x:2,y:12}});
    await page.getByRole('cell', {name:'South'}).waitFor();
    await page.locator('main [data-answer-index="0"]').first().press('Enter');
    await page.getByRole('cell', {name:'North'}).waitFor();
  }
});
