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

test('intervals refuse duplicate positions but retain distinct labels', async function (t) {
  var page = await openPage(t);
  var results = await page.evaluate(async function () {
    var render = (await import('/modules/answer-plot.js')).render;
    var results = [];
    for (var labels of [['A', 'A'], ['A', 'B']]) {
      var root = document.createElement('div');
      document.querySelector('main').appendChild(root);
      try {
        await render(root, JSON.stringify({kind:'interval', title:'Ranges', values:[[labels[0], -1, 2], [labels[1], 0, 1]]}));
        results.push('rendered');
      } catch (error) {
        results.push('rejected');
      }
      root.remove();
    }
    return results;
  });
  assert.deepEqual(results, ['rejected', 'rendered']);
});

test('standalone mesh keeps object and triangle details', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    (await import('/modules/answer-three.js')).render(root, JSON.stringify({
      title:'Triangle',
      objects:[{type:'mesh', position:[2,0,0], triangles:[[0,0,0,1,0,0,0,1,0]]}]
    }));
  });
  await page.getByText('Scene data', {exact:true}).press('Enter');
  assert.match(await page.locator('main details').first().textContent(), /Object 1 · mesh/);
  assert.match(await page.locator('main details').first().textContent(), /Position: 2, 0, 0/);
  await page.getByText('1 triangles', {exact:true}).press('Enter');
  assert.equal(await page.locator('main details pre').textContent(), '1. 0, 0, 0, 1, 0, 0, 0, 1, 0');
});
