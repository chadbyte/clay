var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('UTM forward conversion respects exact longitude limits on both sides', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var results = await page.evaluate(async function () {
    var api = await import('/modules/engineering-space.js');
    var accepted = [];
    for (var x of [0,6,6.000000000000001,-5e-324]) {
      try {
        await api.gis(document.createElement('div'),{outputCrs:'EPSG:32631',layers:[{name:'Test',type:'points',points:[[x,0]]}]});
        accepted.push(true);
      } catch (error) {
        if (error.message !== 'Invalid engineering data') throw error;
        accepted.push(false);
      }
    }
    return accepted;
  });
  assert.deepEqual(results,[true,true,false,false]);
});
