var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function setup(t) {
  var app = await fixture.start(0, { auth:true, mate:true });
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch(process.env.CHROME_PATH ? { executablePath:process.env.CHROME_PATH } : {});
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ viewport:{ width:390, height:800 } });
  page.setDefaultTimeout(4000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  async function show(spec, invalid) {
    await page.evaluate(async function (data) {
      var registry = await import('/modules/answer-renderers.js');
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-clay-academic';
      code.textContent = JSON.stringify(data);
      pre.appendChild(code);
      row.appendChild(pre);
      document.querySelector('main').replaceChildren(row);
      registry.renderAnswerBlocks(row);
    }, spec);
    var view = page.locator(invalid ? 'main pre[data-answer="unavailable"]' : 'main .answer-content');
    await view.waitFor();
    return view.textContent();
  }
  return { page:page, show:show };
}

async function startLookup(page, show) {
  await page.evaluate(function () {
    window.fetch = function (url, options) {
      window.pending = options.signal;
      return new Promise(function (resolve, reject) {
        options.signal.addEventListener('abort',function () { reject(new DOMException('Aborted','AbortError')); });
      });
    };
  });
  await show({kind:'citation',doi:'10.1234/demo'});
  await page.getByRole('button',{name:'Look up on Crossref'}).click();
  await page.waitForFunction(function () { return !!window.pending; });
}

test('pending DOI request survives synchronous reparent, then aborts on removal', async function (t) {
  var env = await setup(t), page = env.page;
  await startLookup(page,env.show);
  await page.evaluate(function () {
    var view = document.querySelector('.answer-view');
    var main = document.querySelector('main');
    var wrapper = document.createElement('div');
    main.appendChild(wrapper);
    wrapper.appendChild(view);
  });
  await page.evaluate(function () { return new Promise(function (resolve) { requestAnimationFrame(resolve); }); });
  assert.equal(await page.evaluate(function () { return window.pending.aborted; }),false);
  await page.locator('.answer-view').evaluate(function (view) { view.remove(); });
  await page.waitForFunction(function () { return window.pending.aborted; });
  assert.equal(await page.locator('.answer-content').count(),0);
});

test('Reset aborts a pending DOI request without stale failure UI', async function (t) {
  var env = await setup(t), page = env.page;
  await startLookup(page,env.show);
  await page.getByRole('button',{name:'Reset'}).click();
  await page.waitForFunction(function () { return window.pending.aborted; });
  await page.waitForFunction(function () { return document.querySelector('.answer-view') && !document.querySelector('.answer-view').textContent.includes('Crossref lookup failed'); });
  assert.equal(await page.locator('.answer-view').count(),1);
});
