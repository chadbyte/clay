var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  return page;
}

test('data headings and accessible chart axes keep trailing units', async function (t) {
  var page = await openPage(t);
  var prefix = 'Distance '.repeat(9);
  var titles = [prefix+'m',prefix+'km'];
  var readings = await page.evaluate(async function (titles) {
    var root = document.querySelector('main');
    root.replaceChildren();
    await (await import('/modules/answer-chart.js')).render(root,JSON.stringify({
      title:'Positions',mark:'line',data:{values:[{x:1,y:2},{x:2,y:4}]},
      encoding:{x:{field:'x',type:'quantitative',title:titles[0]},y:{field:'y',type:'quantitative',title:titles[1]}}
    }));
    return {headers:Array.from(root.querySelectorAll('th'),function (th) { return th.textContent; }),
      axes:Array.from(root.querySelectorAll('svg [aria-label]'),function (el) { return el.getAttribute('aria-label'); })};
  },titles);
  assert.deepEqual(readings.headers,titles);
  titles.forEach(function (title) { assert.ok(readings.axes.some(function (label) { return label.includes(title); })); });
});

test('the catalogue accepts a complete axis title or rejects it before drawing',async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'vega-lite'; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function validate(size) {
    var source = JSON.stringify({title:'Line',mark:'line',data:{values:[{x:0,y:1},{x:1,y:2}]},
      encoding:{x:{field:'x',type:'quantitative',title:'x'.repeat(size)},y:{field:'y',type:'quantitative'}}});
    api.validateSource(source,entry.schema,entry.constraints,entry.version);
  }
  validate(120);
  assert.throws(function () { validate(121); });
});
