var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function setup(t) {
  var app = await fixture.start(0, { auth:true, mate:true });
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({viewport:{width:390,height:800}});
  page.setDefaultTimeout(6000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}
function linked(source) {
  var doc = structuredClone(fixture.sample);
  doc.view = {language:'clay-group',path:'/choice',selectFrom:0,cases:['pilot','all'].map(function (value,i) {
    return {value:value,spec:{views:[source,
      {language:'clay-academic',spec:{kind:'math',expression:'a*3',variables:{a:i+1}}},
      {language:'clay-grid',spec:{title:'Result',columns:['Location'],rows:[[i?'South':'North']]}}
    ]}};
  })};
  return doc;
}

test('small linked chart marks remain pointer- and keyboard-selectable at mobile width', async function (t) {
  var page = await setup(t);
  var source = {language:'vega-lite',spec:{title:'Tiny values',mark:'bar',data:{values:[{a:'A',b:2},{a:'B',b:0}]},encoding:{x:{field:'a',type:'nominal'},y:{field:'b',type:'quantitative'}}}};
  await page.evaluate(function (value) { window.render(value); }, linked(source));
  await page.getByRole('cell', { name:'North' }).waitFor();
  var mark = page.locator('main [data-answer-index="1"]').first();
  assert.equal(await mark.getAttribute('aria-pressed'), 'false');
  await mark.evaluate(function (el) { el.scrollIntoView({block:'center'}); });
  await page.waitForTimeout(100);
  var box = await mark.boundingBox();
  assert.ok(box && box.width > 0 && box.height === 0);
  await page.mouse.click(box.x + box.width / 2, box.y - 3);
  await page.getByRole('cell', { name:'South' }).waitFor();
  assert.equal(await mark.getAttribute('aria-pressed'), 'true');
  await page.locator('main [data-answer-index="0"]').first().press('Enter');
  await page.getByRole('cell', { name:'North' }).waitFor();
});

test('duplicate grid labels remain distinct across sort and filter', async function (t) {
  var page=await setup(t);
  var source={language:'clay-grid',spec:{title:'Repeated labels',columns:['Name','Place'],rows:[['Same','North'],['Same','South']]}};
  await page.evaluate(function(doc){window.render(doc);},linked(source));
  var buttons=page.locator('main button[aria-label^="Select Same"]');
  await buttons.first().waitFor();
  assert.equal(await buttons.count(),2);
  var name=await buttons.nth(1).getAttribute('aria-label');
  assert.notEqual(await buttons.first().getAttribute('aria-label'),name);
  await page.getByRole('button',{name:'Place'}).click();
  await page.getByRole('button',{name:'Place'}).click();
  assert.equal(await buttons.first().getAttribute('aria-label'),name);
  await page.getByRole('searchbox').first().fill('South');
  assert.equal(await buttons.count(),1);
  assert.equal(await buttons.first().getAttribute('aria-label'),name);
});
