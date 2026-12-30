var assert = require('node:assert/strict');
var fixture = require('./a2ui-server.cjs');

async function setup(t, mobile) {
  var app = await fixture.start(0, {auth:true});
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({viewport:{width:mobile ? 360 : 1280,height:800},hasTouch:!!mobile});
  page.setDefaultTimeout(6000);
  var errors = [];
  page.on('pageerror', function (error) { errors.push(error.message); });
  page.on('request', function (req) {
    if (new URL(req.url()).origin !== app.url) errors.push(req.url());
  });
  t.after(function () { assert.deepEqual(errors, []); });
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  if (mobile) await page.locator('#theme').tap();
  async function show(spec, invalid) {
    await page.evaluate(async function (data) {
      var api = await import('/modules/answer-renderers.js');
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-clay-specialised';
      code.textContent = typeof data === 'string' ? data : JSON.stringify(data);
      pre.appendChild(code);
      row.appendChild(pre);
      document.querySelector('main').replaceChildren(row);
      api.renderAnswerBlocks(row);
    }, spec);
    await page.locator(invalid ? 'main pre[data-answer="unavailable"]' : 'main .specialised-view').waitFor();
    assert.ok(await page.evaluate(function () { return document.documentElement.scrollWidth <= innerWidth; }));
  }
  return {page:page,show:show,requests:app.requests};
}

module.exports = setup;
