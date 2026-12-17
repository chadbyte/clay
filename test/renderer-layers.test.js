var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function pageFor(t) {
  var running = await fixture.start(0, { auth:true, mate:true });
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ viewport:{ width:390, height:800 } });
  page.setDefaultTimeout(6000);
  await page.goto(running.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

var polygon = function (name, layer) {
  return { type:'Feature', properties:{ name:name, layer:layer }, geometry:{ type:'Polygon', coordinates:[[[0,0],[1,0],[1,1],[0,1],[0,0]]] } };
};

test('GeoJSON layers toggle visibility and reset with a new render', async function (t) {
  var page = await pageFor(t);
  var data = { type:'FeatureCollection', features:[polygon('one','North'),polygon('two','South')] };
  await page.evaluate(async function (value) {
    var renderer = await import('/modules/answer-geojson.js');
    window.renderGeo = function (item) { document.querySelector('main').replaceChildren(); renderer.render(document.querySelector('main'), JSON.stringify(item)); };
    renderGeo(value);
  }, data);
  var north = page.getByLabel('North');
  await north.waitFor();
  assert.equal(await page.locator('svg g').count(),2);
  await north.uncheck();
  assert.equal(await page.locator('svg g').nth(0).evaluate(function (e) { return getComputedStyle(e).display; }),'none');
  await page.evaluate(function (value) { renderGeo(value); }, data);
  assert.equal(await page.getByLabel('North').isChecked(),true);
});

test('GeoJSON layer labels and group count are bounded', async function (t) {
  var page = await pageFor(t);
  var result = await page.evaluate(async function () {
    var renderer = await import('/modules/answer-geojson.js');
    var main = document.querySelector('main');
    function feature(layer) { return {type:'Feature',properties:{layer:layer},geometry:{type:'Point',coordinates:[0,0]}}; }
    try { renderer.render(main,JSON.stringify({type:'FeatureCollection',features:[feature(' '.repeat(65))]})); return 'accepted-long'; }
    catch (error) {}
    try { renderer.render(main,JSON.stringify({type:'FeatureCollection',features:Array.from({length:12},function (_,i) { return feature('L'+i); }).concat([feature(undefined)])})); return 'accepted-many-plus-ungrouped'; }
    catch (error) { return 'rejected'; }
  });
  assert.equal(result,'rejected');
});

test('repeated layers preserve global polygon-before-point drawing order', async function (t) {
  var page = await pageFor(t);
  var data = { type:'FeatureCollection', features:[polygon('polygon A','A'),polygon('polygon B','B'),
    {type:'Feature',properties:{name:'point A',layer:'A'},geometry:{type:'Point',coordinates:[2,2]}}] };
  await page.evaluate(async function (value) {
    var renderer = await import('/modules/answer-geojson.js');
    renderer.render(document.querySelector('main'),JSON.stringify(value));
  }, data);
  assert.deepEqual(await page.locator('svg > g').evaluateAll(function (groups) {
    return groups.map(function (group) { return group.getAttribute('data-layer'); });
  }),['A','B','A']);
  await page.getByLabel('Layer A').uncheck();
  assert.deepEqual(await page.locator('svg > g').evaluateAll(function (groups) {
    return groups.map(function (group) { return getComputedStyle(group).display !== 'none'; });
  }),[false,true,false]);
  await page.getByLabel('Layer A').check();
  assert.deepEqual(await page.locator('svg > g').evaluateAll(function (groups) {
    return groups.map(function (group) { return getComputedStyle(group).display !== 'none'; });
  }),[true,true,true]);
});

test('non-string layer metadata remains ungrouped alongside named layers', async function (t) {
  var page = await pageFor(t);
  await page.evaluate(async function () {
    var renderer = await import('/modules/answer-geojson.js');
    var main = document.querySelector('main');
    renderer.render(main,JSON.stringify({type:'FeatureCollection',features:[
      {type:'Feature',properties:{layer:'Named'},geometry:{type:'Point',coordinates:[0,0]}},
      {type:'Feature',properties:{layer:1},geometry:{type:'Point',coordinates:[1,1]}},
      {type:'Feature',properties:{layer:null},geometry:{type:'Point',coordinates:[2,2]}},
      {type:'Feature',properties:{layer:false},geometry:{type:'Point',coordinates:[3,3]}}
    ]}));
  });
  assert.equal(await page.locator('fieldset input').count(),2);
  assert.ok(await page.getByLabel('Layer Named').count());
  assert.ok(await page.getByLabel('Ungrouped (no layer)').count());
});

test('non-string layer metadata alone does not create layer controls', async function (t) {
  var page = await pageFor(t);
  await page.evaluate(async function () {
    var renderer = await import('/modules/answer-geojson.js');
    renderer.render(document.querySelector('main'),JSON.stringify({type:'FeatureCollection',features:[
      {type:'Feature',properties:{layer:1},geometry:{type:'Point',coordinates:[0,0]}},
      {type:'Feature',properties:{layer:null},geometry:{type:'Point',coordinates:[1,1]}},
      {type:'Feature',properties:{layer:true},geometry:{type:'Point',coordinates:[2,2]}}
    ]}));
  });
  assert.equal(await page.locator('fieldset input').count(),0);
  assert.equal(await page.locator('svg circle').count(),3);
});
