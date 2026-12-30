var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function setup(t) {
  var running = await fixture.start(0, { auth:true, mate:true });
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ viewport:{ width:390, height:800 } });
  page.setDefaultTimeout(6000);
  await page.goto(running.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(async function () {
    window.renderBlocks = async function (sources, separateRows) {
      var registry = await import('/modules/answer-renderers.js');
      var main = document.querySelector('main');
      main.replaceChildren();
      if (separateRows) {
        sources.forEach(function (item) {
          var row = document.createElement('div');
          row.className = 'msg-assistant';
          var pre = document.createElement('pre');
          var code = document.createElement('code');
          code.className = 'language-' + item[0];
          code.textContent = item[1];
          pre.append(code);
          row.append(pre);
          main.append(row);
        });
        registry.renderAnswerBlocks(main);
      } else {
        var row = document.createElement('div');
        row.className = 'msg-assistant';
        sources.forEach(function (item) {
          var pre = document.createElement('pre');
          var code = document.createElement('code');
          code.className = 'language-' + item[0];
          code.textContent = item[1];
          pre.append(code);
          row.append(pre);
        });
        main.append(row);
        registry.renderAnswerBlocks(row);
      }
    };
  });
  return page;
}

function gridSource() {
  return JSON.stringify({ title:'A', columns:['col'], rows:[[1]] });
}

test('a blocked grid import does not block later ASCII previews', async function (t) {
  var page = await setup(t);
  var release;
  var gate = new Promise(function (resolve) { release = resolve; });
  await page.route('**/modules/answer-grid.js', async function (route) {
    await gate;
    await route.continue();
  });
  try {
    await page.evaluate(function (grid) {
      return renderBlocks([['clay-grid',grid],['ascii','Saved 1'],['ascii','Saved 2'],['ascii','Saved 3']], true);
    }, gridSource());
    await page.waitForFunction(function () { return document.querySelectorAll('.answer-view').length >= 3; });
    assert.equal(await page.locator('.answer-view').count(),3);
    assert.deepEqual(await page.locator('.answer-content').allTextContents(),['Saved 1','Saved 2','Saved 3']);
    release();
    await page.waitForFunction(function () { return document.querySelectorAll('.answer-view').length === 4; });
    assert.equal(await page.locator('.answer-view').count(),4);
  } finally { release(); }
});

test('one message admits the first six previews in source order', async function (t) {
  var page = await setup(t);
  await page.evaluate(function (grid) {
    return renderBlocks([['ascii','Saved 0'],['clay-grid',grid],['ascii','Saved 2'],['ascii','Saved 3'],['ascii','Saved 4'],['ascii','Saved 5'],['ascii','Saved 6']], false);
  }, gridSource());
  await page.waitForFunction(function () { return document.querySelectorAll('.answer-view').length === 6; });
  assert.deepEqual(await page.locator('.msg-assistant > *').evaluateAll(function (items) {
    return items.map(function (item) { return item.tagName; });
  }), ['SECTION','SECTION','SECTION','SECTION','SECTION','SECTION','PRE']);
  assert.equal(await page.locator('.msg-assistant > pre > code').last().textContent(),'Saved 6');
});
