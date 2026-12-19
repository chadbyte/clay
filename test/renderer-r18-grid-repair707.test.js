var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('linked sorting and row choices stay distinct across sorting and filtering', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  var doc = structuredClone(fixture.sample);
  var source = {language:'clay-grid',spec:{title:'Sites',columns:['Select A','Select B','Name'],
    rows:[['A',2,'North'],['B ↑',1,'South']]}};
  doc.view = {language:'clay-group',path:'/choice',selectFrom:0,cases:['pilot','all'].map(function (value) {
    return {value:value,spec:{views:[source,{language:'clay-grid',spec:{title:'Result',columns:['Site'],rows:[[value]]}}]}};
  })};
  await page.evaluate(function (doc) { window.render(doc); },doc);
  var grid = page.getByRole('table',{name:'Sites'});
  await grid.waitFor();
  function named(name) { return grid.getByRole('button',{name:name,exact:true}); }
  assert.equal(await named('Select A').count(),1);
  await named('Sort by Select B').press('Enter');
  assert.equal(await named('Select B ↑').count(),1);
  assert.equal(await grid.locator('tbody td').first().innerText(),'B ↑');
  await page.getByRole('region',{name:'Sites'}).getByRole('searchbox').fill('South');
  assert.equal(await named('Select A').count(),0);
  await named('Select B ↑').press('Enter');
  await page.getByRole('cell',{name:'all',exact:true}).waitFor();
  assert.equal(await named('Sort by Select A').count(),1);
  assert.equal(await named('Name').count(),1);
});
