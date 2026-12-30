var test = require('node:test');
var assert = require('node:assert/strict');

test('map coordinates follow each feature through swaps and layer changes', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var x of [0,1]) {
    await page.evaluate(async function (x) {
      var map = await import('/modules/answer-geojson.js');
      var root = document.querySelector('main');
      root.replaceChildren();
      function feature(name, type, coordinates) {
        return {type:'Feature',properties:{name,layer:name},geometry:{type,coordinates}};
      }
      map.render(root,JSON.stringify({type:'FeatureCollection',features:[
        feature('A','Point',[x,0]),feature('B','Point',[1-x,0]),
        feature('C','MultiLineString',[[[1,0],[1,1]],[[0,0,5],[1,2,6]]])
      ]}));
    },x);
    var details = page.locator('details').filter({hasText:'Map coordinates'});
    assert.equal(await details.count(),1);
    await details.locator('summary').press('Enter');
    var snapshot = await details.ariaSnapshot();
    assert.ok(snapshot.includes('Feature 1 · A · Point · ' + x + ', 0'),snapshot);
    assert.ok(snapshot.includes('Feature 2 · B · Point · ' + (1-x) + ', 0'));
    assert.ok(snapshot.includes('0, 0, 5'));
    var toggle = page.getByRole('checkbox',{name:'Layer A',exact:true});
    if (await toggle.count()) {
      await toggle.uncheck();
      assert.ok(!(await details.ariaSnapshot()).includes('Feature 1 · A'));
      await toggle.check();
      assert.ok((await details.ariaSnapshot()).includes('Feature 1 · A'));
    }
  }
});
