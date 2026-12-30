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

test('small nonempty meshes keep a stable preview at different scales',async function (t) {
  var page = await openPage(t);
  var widths = await page.evaluate(async function () {
    var three = await import('/modules/answer-three.js');
    return [1,1e-9,1e-200,Number.MIN_VALUE].map(function (size) {
      var root = document.createElement('div');
      document.querySelector('main').append(root);
      three.render(root,JSON.stringify({title:'Triangle',objects:[{type:'mesh',position:[12,5,2],
        triangles:[[0,0,0,size,0,0,0,size,0]]}]}));
      return root.querySelector('path').getBBox().width;
    });
  });
  assert.ok(widths[0]>100);
  widths.forEach(function (width) {assert.ok(Math.abs(width-widths[0])<0.1);});
});

test('adjacent contour samples have distinct levels and regions',async function (t) {
  var page = await openPage(t);
  for (var pair of [[1,1.0000000000000002],[-1.0000000000000002,-1],[0,Number.MIN_VALUE],[0,1e-310]]) {
    var result = await page.evaluate(async function (pair) {
      var root = document.querySelector('main');
      root.replaceChildren();
      await (await import('/modules/answer-plot.js')).render(root,JSON.stringify({title:'Near',kind:'contour',
        values:[[pair[0],pair[1]],[pair[0],pair[0]]]}));
      return {legend:root.querySelector('small').textContent,paths:Array.from(root.querySelectorAll('path'),function (el) {
        return el.getAttribute('d');
      })};
    },pair);
    assert.equal(result.legend.split('Levels: ')[1],pair.join(', '));
    assert.equal(new Set(result.paths).size,2);
    assert.ok(result.paths.every(function (d) {return d && !/NaN|Infinity/.test(d);}));
  }
});

test('linked translation of tiny geometry retains its scale', async function (t) {
  var page = await openPage(t);
  var widths = await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    var item = {type:'mesh',triangles:[[0,0,0,1e-200,0,0,0,1e-200,0]]};
    var resize = (await import('/modules/answer-three.js')).renderScene(root,{title:'Tiny',objects:[item]});
    var before = root.querySelector('path').getBBox().width;
    resize([{...item,position:[1,2,3]}]);
    return [before,root.querySelector('path').getBBox().width];
  });
  assert.equal(widths[0],widths[1]);
});
