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

test('translated mesh retains both dimensions at small scales',async function (t) {
  var page = await openPage(t);
  var widths = await page.evaluate(async function () {
    var three = await import('/modules/answer-three.js');
    return [0,100,-500].map(function (x) {
      var root = document.createElement('div');
      document.querySelector('main').append(root);
      three.render(root,JSON.stringify({title:'Triangle',objects:[{type:'mesh',triangles:[[x,0,0,x+0.000001,0,0,x,0.000001,0]]}]}));
      return root.querySelector('path').getBBox().width;
    });
  });
  assert.ok(widths[0]>100);
  widths.forEach(function (width) {assert.ok(Math.abs(width-widths[0])<0.1);});
});

test('constant contour shows its single value and sample table',async function (t) {
  var page = await openPage(t);
  for (var n of [1,0,-0.005]) {
    await page.evaluate(async function (n) {
      var root = document.querySelector('main');
      root.replaceChildren();
      await (await import('/modules/answer-plot.js')).render(root,JSON.stringify({title:'Flat',kind:'contour',values:[[n,n],[n,n]]}));
    },n);
    assert.ok((await page.locator('main').innerText()).includes('Uniform value: '+n));
    await page.getByText('Contour samples').click();
    assert.deepEqual(await page.locator('main tbody td').allTextContents(),Array(4).fill(String(n)));
  }
});
