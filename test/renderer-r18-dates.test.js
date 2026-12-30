var test = require('node:test');
var assert = require('node:assert/strict');

test('timeline catalogue enforces calendar days, filter years and event order', async function () {
  var entry = (await require('../lib/answer-renderer-reference').reference('catalog')).entries.find(function (item) {
    return item.id === 'clay-timeline';
  });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function dates(start,end) {
    api.validateSource(JSON.stringify({title:'Dates',events:[{label:'A',start,end}]}),entry.schema,entry.constraints,entry.version);
  }
  dates('2000-02-29','2000-02-29');
  dates('0001-01-01','9999-12-31');
  for (var day of ['0000-01-01','1900-02-29','2025-02-29','2025-13-01','2025-04-31']) {
    assert.throws(function () { dates(day); });
    assert.throws(function () { dates('0001-01-01',day); });
  }
  assert.throws(function () { dates('2025-01-02','2025-01-01'); });
});

test('timeline filters retain the first and last supported date', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var values = await page.evaluate(async function () {
    var render = (await import('/modules/answer-timeline.js')).render;
    var root = document.querySelector('main');
    render(root,JSON.stringify({title:'Dates',events:[{label:'A',start:'0001-01-01',end:'9999-12-31'}]}));
    return Array.from(root.querySelectorAll('input[type=date]'),function (input) { return input.value; });
  });
  assert.deepEqual(values,['0001-01-01','9999-12-31']);
});
