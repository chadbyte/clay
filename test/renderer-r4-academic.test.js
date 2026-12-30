var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function preview(t) {
  var app = await fixture.start(0, { auth: true, mate: true });
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(async function () {
    var api = await import('/modules/answer-renderers.js');
    window.showPreview = function (language, spec) {
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      row.innerHTML = '<pre><code></code></pre>';
      var code = row.querySelector('code');
      code.className = 'language-clay-' + language;
      code.textContent = JSON.stringify(spec);
      document.querySelector('main').replaceChildren(row);
      api.renderAnswerBlocks(row);
    };
  });
  return page;
}

async function show(page, language, spec) {
  await page.evaluate(function (args) { window.showPreview(args[0], args[1]); }, [language, spec]);
  var result = page.locator('main .answer-content, main pre[data-answer=unavailable]').first();
  await result.waitFor({state:'attached'});
  return await result.getAttribute('data-answer') !== 'unavailable';
}

test('derivatives cancel equal function terms before resolving a pole', async function (t) {
  var page = await preview(t);
  var failures = [];
  for (var term of ['exp(4)', 'sqrt(10003)', 'log(10^25)', '50*e', '100*sin(2)', 'abs(exp(5))']) {
    var expression = '1/sin(pi+' + term + '-' + term + ')';
    if (await show(page,'academic',{kind:'math',derivative:expression})) failures.push(expression);
  }
  assert.deepEqual(failures, []);
  for (var valid of ['1/sin(pi+exp(4)-exp(3))', '1/sin(pi+exp(4)-exp(4)+0.000000000000001)',
    '1/sin(pi*10^16+1-pi*10^16)', '1/sin(pi+sqrt(2))']) {
    assert.equal(await show(page,'academic',{kind:'math',derivative:valid}), true, valid);
  }
});

test('only the bound circle follows the shared radius, including after reset', async function (t) {
  var page = await preview(t);
  page.setDefaultTimeout(5000);
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = { a:2 };
  surface.components = [{id:'root', component:'Slider', label:'Scale', min:1, max:5, steps:4, value:{'@path':'/a'}}];
  var slot = {parameter:'a'};
  doc.view = {language:'clay-group',path:'/a',parameter:'a',spec:{views:[
    {language:'clay-grid',spec:{title:'Radius',columns:['r'],rows:[[slot]]}},
    {language:'clay-academic',spec:{kind:'geometry',radius:slot}},
    {language:'clay-academic',spec:{kind:'geometry',radius:7}}
  ]}};
  await page.evaluate(function (value) { window.render(value); },doc);
  var shared = page.frameLocator('iframe').getByRole('slider');
  await page.getByRole('cell',{name:'2'}).waitFor();
  await shared.press('ArrowRight');
  await page.getByRole('cell',{name:'3'}).waitFor();
  var circles = page.locator('main .answer-view').filter({has:page.locator('canvas')});
  var linked = circles.first(), free = circles.last();
  async function checkLinked() {
    var control = linked.locator('input[type=range]');
    assert.equal(await control.isDisabled(), true);
    await linked.locator('canvas').click({position:{x:20,y:20}});
    assert.match(await linked.locator('output').innerText(), /^r = 3 /);
    assert.equal(await shared.inputValue(), '3');
    assert.equal(await page.getByRole('cell',{name:'3'}).count(), 1);
  }
  await checkLinked();
  await linked.getByRole('button',{name:'Reset',exact:true}).click();
  await linked.getByRole('button',{name:'Reset',exact:true}).click({trial:true});
  await checkLinked();
  await free.getByRole('slider').press('End');
  assert.match(await free.locator('output').innerText(), /^r = 100 /);
  await shared.press('ArrowLeft');
  await page.getByRole('cell',{name:'2'}).waitFor();
  assert.match(await linked.locator('output').innerText(), /^r = 2 /);
  assert.match(await free.locator('output').innerText(), /^r = 100 /);
});
