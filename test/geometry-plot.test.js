var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function start(t) {
  var running = await fixture.start(0);
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(4000);
  await page.goto(running.url);
  await page.evaluate(function () {
    window.preview = async function (spec) {
      var api = await import('/modules/academic-index.js');
      var root = document.createElement('div');
      var label = await api.render(root, JSON.stringify(spec));
      document.querySelector('main').replaceChildren(root);
      return { label: label, text: root.textContent };
    };
  });
  return page;
}

test('construction coordinates drive a bounded plot', async function (t) {
  var page = await start(t);
  await page.evaluate(function () {
    return window.preview({ kind:'geometry', objects:[{ id:'A', type:'freePoint', x:1, y:2 }],
      linkedPlot:{point:'A',axis:'x',parameter:'a',plot:{kind:'function',title:'Slope',min:-1,max:1,expression:'a*x'}} });
  });
  var path = page.locator('clay-geometry-board .role-mark path').first();
  await path.waitFor();
  var before = await path.getAttribute('d');
  await page.getByLabel('Point x',{exact:true}).fill('-3');
  await page.getByLabel('Point x',{exact:true}).press('Enter');
  await page.getByText('a = -3',{exact:true}).waitFor();
  assert.notEqual(await path.getAttribute('d'),before);
});
