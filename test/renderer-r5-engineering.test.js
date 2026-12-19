var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  return page;
}

test('GIS counts and coordinate summaries reuse unique layer names', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    await (await import('/modules/engineering-space.js')).gis(root, {outputCrs:'EPSG:3857', layers:[
      {name:'Area', type:'polygon', points:[[0, 0], [2, 0], [2, 2], [0, 2]]},
      {name:'Sites', type:'points', points:[[1, 1]]},
      {name:'Sites', type:'points', points:[[3, 3]]}
    ]});
  });
  assert.match(await page.locator('main output').textContent(), /Layer 2: Sites inside or on boundary: 1\/1/);
  assert.match(await page.locator('main output').textContent(), /Layer 3: Sites inside or on boundary: 0\/1/);
  assert.deepEqual(await page.locator('main summary').allTextContents(), [
    'Layer 1: Area · EPSG:3857', 'Layer 2: Sites · EPSG:3857', 'Layer 3: Sites · EPSG:3857'
  ]);
  await page.getByRole('checkbox', {name:'Layer 2: Sites', exact:true}).uncheck();
  assert.doesNotMatch(await page.locator('main output').textContent(), /Layer 2/);
  assert.match(await page.locator('main output').textContent(), /Layer 3: Sites/);
});

test('linked CAD and grid start at the displayed slider stop and stay synchronised', async function (t) {
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a:1.6};
  var slider = {id:'root',component:'Slider',label:'Width',min:1,max:5,steps:4,value:{'@path':'/a'}};
  surface.components = [slider];
  var slot = {parameter:'a'};
  doc.view = {language:'clay-group',path:'/a',parameter:'a',spec:{views:[
    {language:'clay-engineering',spec:{kind:'cad',title:'Box',parts:[{type:'box',size:[slot,2,2]}]}},
    {language:'clay-grid',spec:{title:'Sizes',columns:['Width'],rows:[[slot]]}}
  ]}};
  assert.equal(validate(JSON.stringify(doc)).messages[0].createSurface.dataModel.a,2);
  // Exercise the current frame source without rewriting the packaged runtime.
  var bundle = await require('esbuild').build({
    entryPoints:[require.resolve('../lib/a2ui/frame.mjs')], write:false, bundle:true,
    platform:'browser', target:'es2020', minify:true, plugins:[{name:'zod-compat',setup:function (build) {
      build.onResolve({filter:/^zod$/},function () { return {path:require.resolve('zod/v3')}; });
    }}]
  });
  var page = await openPage(t);
  await page.route('**/a2ui/runtime.js*', function (route) {
    return route.fulfill({contentType:'text/javascript', body:bundle.outputFiles[0].text});
  });
  await page.reload();
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(function (value) { window.render(value); },doc);
  var range = page.frameLocator('iframe').getByRole('slider');
  for (var width of ['2','3']) {
    if (width === '3') await range.press('ArrowRight');
    await page.getByRole('cell',{name:width}).waitFor({timeout:5000});
    assert.equal(await range.inputValue(),width);
    assert.equal(await page.getByLabel('Part 1 X').inputValue(),width);
  }

  for (var pair of [[1.49,1],[1.5,2],[4.99,5]]) {
    surface.dataModel.a = pair[0];
    assert.equal(validate(JSON.stringify(doc)).messages[0].createSurface.dataModel.a,pair[1]);
  }
  surface.dataModel.a = 0.9;
  assert.throws(function () { validate(JSON.stringify(doc)); });
});
