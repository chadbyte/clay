var test = require('node:test');
var assert = require('node:assert/strict');

async function catalogue(id) {
  var result = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = result.entries.find(function (item) { return item.id === id; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  var schema = JSON.parse(JSON.stringify(entry.schema));
  return {schema,limits:entry.constraints,check:function (value) {
    api.validateSource(JSON.stringify(value),schema,entry.constraints,entry.version);
  }};
}

function feature(geometry, layer) {
  return {type:'Feature',properties:{layer},geometry};
}
function collection(features) { return {type:'FeatureCollection',features}; }
function line(n) { return {type:'LineString',coordinates:Array(n).fill([1,2])}; }
function points(n) { return {type:'MultiPoint',coordinates:Array(n).fill([0,0])}; }
var ring = [[0,0,1],[1,0],[0,1],[0,0,2]];
var open = [[0,0],[1,0],[0,1],[1,1]];
var polygon = {type:'Polygon',coordinates:[ring]};

test('standalone rings close in longitude and latitude, including holes and later parts',async function () {
  var map = await catalogue('geojson');
  map.check(polygon);
  assert.throws(function () { map.check({type:'Polygon',coordinates:[open]}); });
  assert.throws(function () { map.check(feature({type:'Polygon',coordinates:[ring,open]})); });
  assert.throws(function () {
    map.check(collection([feature({type:'MultiPolygon',coordinates:[[ring],[open]]})]));
  });
  assert.equal(map.schema.byField.cases.Polygon.properties.coordinates.items.closedRingDimensions,2);
});

test('all features share the shape and position budgets, counting ring closures',async function () {
  var map = await catalogue('geojson');
  map.check(collection([feature(line(4996)),feature(polygon)]));
  map.check(collection([feature(points(498)),feature({type:'MultiLineString',coordinates:[line(2).coordinates,line(2).coordinates]})]));
  map.check(collection(Array(200).fill(feature(polygon))));
  for (var invalid of [line(5001),points(501),collection([feature(line(4997)),feature(polygon)]),
    collection([feature(points(499)),feature({type:'MultiPolygon',coordinates:[[ring],[ring]]})]),
    collection(Array(201).fill(feature(polygon)))]) {
    assert.throws(function () { map.check(invalid); });
  }
  assert.equal(map.schema.geoLimits.points,5000);
  assert.equal(map.schema.geoLimits.shapes,500);
});

test('layer-enabled catalogues trim labels and count ungrouped features once',async function () {
  var map = await catalogue('geojson');
  var rows = Array.from({length:12}, function (_,i) { return feature(points(1),String(i)); });
  if (!map.limits.layers) {
    map.check(collection(rows.concat(feature(points(1)))));
    map.schema.geoLimits = {...map.schema.geoLimits,layers:12};
  }
  map.check(collection(rows.concat(feature(points(1),' 0 '))));
  map.check(collection(rows.slice(1).concat(feature(points(1)),feature(points(1),1))));
  assert.throws(function () { map.check(collection(rows.concat(feature(points(1))))); });
  assert.throws(function () { map.check(collection(rows.concat(feature(points(1),'extra')))); });
});

test('mesh-enabled scenes share one triangle budget across objects',async function () {
  var scene = await catalogue('clay-3d');
  var face = [0,0,0,1,0,0,0,1,0];
  function mesh(n) { return {type:'mesh',triangles:Array(n).fill(face)}; }
  function check(n) { scene.check({title:'Scene',objects:[mesh(900),{type:'box'},mesh(n)]}); }
  // Foundation only has primitives. Exercise the later schema without
  // advertising mesh support in that catalogue.
  if (!scene.limits.triangles) {
    assert.throws(function () { check(900); });
    scene.schema.properties.objects.items.properties.type.enum.push('mesh');
    scene.schema.maxTotalTriangles = 1800;
  }
  check(900);
  assert.throws(function () { check(901); });
});

test('Chrome standalone map renderer and catalogue agree at aggregate boundaries',async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var map = await catalogue('geojson');
  for (var spec of [polygon,{type:'Polygon',coordinates:[open]},points(500),points(501),
    collection([feature(line(4996)),feature(polygon)]),collection([feature(line(4997)),feature(polygon)])]) {
    var rendered = await page.evaluate(async function (spec) {
      var api = await import('/modules/answer-geojson.js');
      var root = document.createElement('div');
      try { api.render(root,JSON.stringify(spec)); }
      catch (error) { if (error.message === 'Invalid geometry') return false; throw error; }
      return !!root.querySelector('svg');
    },spec);
    if (rendered) map.check(spec);
    else assert.throws(function () { map.check(spec); });
  }
});
