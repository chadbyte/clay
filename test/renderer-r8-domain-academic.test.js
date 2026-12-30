var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function preview(t) {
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

async function construction(t, extra) {
  var page = await preview(t);
  await page.evaluate(async function (extra) {
    var objects = [
      {type:'point',id:'A',x:0,y:0}, {type:'freePoint',id:'B',x:1,y:0},
      {type:'point',id:'C',x:2,y:1}, {type:'point',id:'D',x:2,y:-1},
      {type:'segment',id:'AB',points:['A','B']}, {type:'line',id:'CD',points:['C','D']}
    ].concat(extra);
    var main = document.querySelector('main');
    main.innerHTML = '<div class="msg-assistant"><pre><code class="language-clay-academic"></code></pre></div>';
    main.querySelector('code').textContent = JSON.stringify({kind:'geometry',objects:objects});
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
  }, extra);
  await page.locator('.geometry-measurements output').first().waitFor();
  return page;
}

async function move(page, x) {
  var input = page.getByLabel('Point x', {exact:true});
  await input.fill(String(x));
  await input.press('Enter');
}

test('moving a segment endpoint invalidates and restores intersections without clipping lines', async function (t) {
  var page = await construction(t, [
    {type:'line',id:'base',points:['A','B']},
    {type:'intersection',id:'P',first:'CD',second:'AB'},
    {type:'intersection',id:'Q',first:'CD',second:'base'},
    {type:'measurement',id:'distance',points:['A','P']},
    {type:'measurement',id:'area',measure:'area',points:['A','P','C']},
    {type:'measurement',id:'angle',measure:'angle',points:['A','P','C']},
    {type:'measurement',id:'control',points:['A','Q']}
  ]);
  var readings = page.locator('.geometry-measurements output');
  for (var x of [1,3,-1,2]) {
    await move(page,x);
    var values = await readings.allTextContents();
    assert.equal(values[3],'2.000');
    if (x >= 2) assert.deepEqual(values.slice(0,3),['2.000','1.000','90.00°']);
    else values.slice(0,3).forEach(function (value) { assert.match(value,/^Undefined/); });
  }
});

test('both circle branches respect a segment endpoint and recover after edits', async function (t) {
  var page = await construction(t, [
    {type:'point',id:'E',x:2,y:0},
    {type:'circle',id:'ring',center:'E',through:'C'},
    {type:'intersection',id:'P',first:'AB',second:'ring',index:0},
    {type:'intersection',id:'Q',first:'AB',second:'ring',index:1},
    {type:'measurement',id:'left',points:['A','P']},
    {type:'measurement',id:'right',points:['A','Q']}
  ]);
  var readings = page.locator('.geometry-measurements output');
  assert.deepEqual((await readings.allTextContents()).sort(),['1.000','Undefined']);
  await move(page,4);
  assert.deepEqual((await readings.allTextContents()).sort(),['1.000','3.000']);
  await move(page,-1);
  assert.deepEqual(await readings.allTextContents(),['Undefined','Undefined']);
});
