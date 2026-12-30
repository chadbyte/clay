var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('grid sorting names stay distinct from preview actions and other headings', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  var actions = ['Reset','Download  CSV','Next','Previous','Expand','Close','Full screen',
    'Copy source','Download source','Open in workbench','Retry reset','Copy failed','Copied'];
  await page.evaluate(async function (names) {
    var row = document.querySelector('main');
    row.className = 'msg-assistant';
    var pre = document.createElement('pre');
    var code = document.createElement('code');
    code.className = 'language-clay-grid';
    var columns = names.concat(['Amount','Sort by Reset']);
    code.textContent = JSON.stringify({title:'Prices', columns:columns,
      rows:Array.from({length:21}, function (_, i) { return columns.map(function () { return 21-i; }); })});
    pre.append(code);
    row.replaceChildren(pre);
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(row);
  }, actions);
  var grid = page.getByRole('table', {name:'Prices'});
  await grid.waitFor();
  for (var action of actions) {
    assert.equal(await grid.getByRole('button', {name:action.replace(/ +/g,' '), exact:true}).count(), 0, action);
  }
  assert.equal(await grid.getByRole('button', {name:'Amount', exact:true}).count(), 1);
  assert.equal(await grid.getByRole('button', {name:'Sort by Reset', exact:true}).count(), 1);
  assert.equal(await grid.getByRole('button', {name:'Sort by Download CSV', exact:true}).count(), 1);
  var sort = grid.getByRole('button', {name:'Sort by Reset (column 1)', exact:true});
  await sort.press('Enter');
  assert.equal(await grid.locator('td').first().innerText(), '1');
  await page.getByRole('button', {name:'Reset', exact:true}).click();
  await grid.locator('td').first().filter({hasText:/^21$/}).waitFor();
});
