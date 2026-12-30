var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function setup(t) {
  var app = await fixture.start(0, {auth:true});
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return async function (data) {
    await page.evaluate(async function (spec) {
      var api = await import('/modules/answer-renderers.js');
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      row.innerHTML = '<pre><code class="language-clay-engineering"></code></pre>';
      row.querySelector('code').textContent = JSON.stringify(spec);
      document.querySelector('main').replaceChildren(row);
      api.renderAnswerBlocks(row);
    }, data);
    var result = page.locator('main .engineering-view, main pre[data-answer="unavailable"]');
    await result.waitFor();
    return result;
  };
}

test('projected diagonal includes its midpoint in either winding but excludes nearby exterior sites', async function (t) {
  var show = await setup(t);
  var ring = [[-1,-1],[1,1],[1,-1]];
  var counts = [];
  for (var points of [ring,ring.slice().reverse()]) {
    var view = await show({kind:'gis',layers:[
      {type:'polygon',name:'Triangle',points:points},
      {type:'points',name:'Sites',points:[[0,0],[0,1e-9],[0,-1e-9]]}
    ]});
    counts.push(await view.locator('output').textContent());
  }
  assert.deepEqual(counts,Array(2).fill('Sites inside or on boundary: 2/3'));
});

test('ordinary layers cannot override GeoJSON segment indices', async function (t) {
  var show = await setup(t);
  var invalid = [
    {name:'Line',type:'line',points:[[0,0],[1,0]],lines:[]},
    {name:'Line',type:'line',points:[[0,0],[1,0]],lines:[[0,1],[0,1]]},
    {name:'Area',type:'polygon',points:[[0,0],[1,0],[1,1],[0,1]],polygons:[[[0,1,2]]]}
  ];
  for (var layer of invalid) {
    var data = {kind:'gis',layers:[layer]};
    var view = await show(data);
    assert.equal(await view.getAttribute('data-answer'),'unavailable');
    assert.equal(await view.locator('code').textContent(),JSON.stringify(data));
  }
  var valid = await show({kind:'gis',geojson:{type:'FeatureCollection',features:[
    {type:'Feature',properties:{name:'Routes'},geometry:{type:'MultiLineString',coordinates:[[[0,0],[1,0]],[[5,0],[6,0]]]}},
    {type:'Feature',geometry:{type:'MultiPolygon',coordinates:[[[[0,0],[1,0],[1,1],[0,0]]],[[[5,0],[6,0],[6,1],[5,0]]]]}}
  ]}});
  assert.match(await valid.innerText(),/222\.390 km/);
  assert.equal(await valid.locator('polyline').count(),2);
  assert.equal(await valid.locator('path[fill-rule="evenodd"]').count(),2);
});
