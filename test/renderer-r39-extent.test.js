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

test('vertex offsets and object translations preserve mesh shape after rotation and scaling',async function (t) {
  var page = await openPage(t);
  var bounds = await page.evaluate(async function () {
    var three = await import('/modules/answer-three.js');
    return [0,500,-500].map(function (x) {
      var root = document.createElement('div');
      document.querySelector('main').append(root);
      var d = 2 ** -44;
      three.render(root,JSON.stringify({title:'Offset',objects:[{type:'mesh',size:[1,2,3],
        rotation:[0.1,0.2,0.3],position:[x,x,x],triangles:[[x,x,x,x+d,x,x,x,x+d,x]]}]}));
      var box = root.querySelector('path').getBBox();
      return [box.width,box.height];
    });
  });
  assert.ok(bounds[0].every(function (v) {return v > 10;}));
  assert.deepEqual(bounds[1],bounds[0]);
  assert.deepEqual(bounds[2],bounds[0]);
});
