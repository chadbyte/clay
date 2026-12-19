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

test('splitting scaled subnormal triangles keeps their common edge',async function (t) {
  var page = await openPage(t);
  var paths = await page.evaluate(async function () {
    var three = await import('/modules/answer-three.js');
    return [1,1e-323].map(function (b) {
      var root = document.createElement('div');
      document.querySelector('main').append(root);
      three.render(root,JSON.stringify({title:'Square',objects:[
        {type:'mesh',size:[0.125,0.125,1],triangles:[[0,0,0,b,0,0,b,b,0]]},
        {type:'mesh',size:[0.125,0.125,1],triangles:[[b,b,0,0,b,0,0,0,0]]}
      ]}));
      return Array.from(root.querySelectorAll('path'),function (el) {return el.getAttribute('d');});
    });
  });
  assert.ok(paths[0].length);
  assert.deepEqual(paths[1],paths[0]);
});
