var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

test('default GIS disclosures identify each layer and expose ordered longitude and latitude', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var main = document.querySelector('main');
    main.className = 'msg-assistant';
    main.innerHTML = '<pre><code class="language-clay-engineering"></code></pre>';
    main.querySelector('code').textContent = JSON.stringify({kind:'gis',layers:[
      {name:'Route',type:'line',points:[[0,0],[1,0]]},
      {name:'Route',type:'line',points:[[0,0],[0,1]]},
      {name:'Sites',type:'points',points:[[0.123456789,0.75]]},
      {name:'Area',type:'polygon',points:[[0,0],[1,0],[1,1]]}
    ]});
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
  });
  await page.getByRole('checkbox').first().waitFor();
  var summaries = page.locator('.answer-content details summary');
  assert.equal(await summaries.count(),4);
  for (var i=0;i<4;i++) {
    var label = await summaries.nth(i).textContent();
    assert.match(label,new RegExp('Layer ' + (i+1) + ': .*EPSG:4326'));
    await summaries.nth(i).press('Enter');
  }
  var lines = await page.locator('.answer-content details pre').allTextContents();
  assert.deepEqual(lines,['0, 0\n1, 0','0, 0\n0, 1','0.123456789, 0.75','0, 0\n1, 0\n1, 1']);
  var tree = await page.locator('.answer-content').ariaSnapshot();
  assert.match(tree,/longitude.*latitude/i);
  assert.match(tree,/0\.123456789, 0\.75/);
});

test('explicit GIS conversions keep their units and precision', async function (t) {
  var page = await openPage(t);
  var readings = await page.evaluate(async function () {
    var gis = (await import('/modules/engineering-space.js')).gis;
    var readings = [];
    for (var settings of [{crs:'EPSG:4326'},{outputCrs:'EPSG:4326'},{outputCrs:'EPSG:32631'}]) {
      var root = document.createElement('div');
      await gis(root,{...settings,layers:[{name:'A',type:'points',points:[[3,0]]}]});
      readings.push([root.querySelector('summary').textContent,root.querySelector('pre').textContent]);
    }
    return readings;
  });
  assert.deepEqual(readings,[['A · EPSG:3857','333958.47, 0.00'],['A · EPSG:4326','3.000000, 0.000000'],['A · EPSG:32631','500000.00, 0.00']]);
});

test('default multipart readings separate unconnected routes', async function (t) {
  var page = await openPage(t);
  var reading = await page.evaluate(async function () {
    var root = document.createElement('div');
    var geometry = {type:'MultiLineString',coordinates:[[[0,0],[1,0]],[[2,1],[2,2]]]};
    await (await import('/modules/engineering-space.js')).gis(root,{geojson:{type:'FeatureCollection',features:[
      {type:'Feature',properties:{name:'Paths'},geometry}
    ]}});
    return root.querySelector('details pre').textContent;
  });
  assert.equal(reading,'Line 1\n0, 0\n1, 0\n\nLine 2\n2, 1\n2, 2');
});
