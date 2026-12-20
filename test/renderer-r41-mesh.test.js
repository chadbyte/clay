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

test('equivalent X scaling cannot distort offset XY triangles',async function (t) {
  var page = await openPage(t);
  var paths = await page.evaluate(async function () {
    var three = await import('/modules/answer-three.js');
    return [1,2].map(function (z) {
      var root = document.createElement('div');
      document.querySelector('main').append(root);
      var a = 500, b = 500.00000000000006;
      three.render(root,JSON.stringify({title:'Square',objects:[
        {type:'mesh',triangles:[[a,a,0,b,a,0,b,b,0]]},
        {type:'mesh',size:[z,1,1],triangles:[[a/z,a,0,b/z,b,0,a/z,b,0]]}
      ]}));
      return Array.from(root.querySelectorAll('path'),function (el) {return el.getAttribute('d');});
    });
  });
  assert.ok(paths[0].length);
  assert.deepEqual(paths[1],paths[0]);
});
