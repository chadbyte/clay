var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('small function plot labels stay distinct on both axes', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var axes = await page.evaluate(async function () {
    var root = document.querySelector('main');
    var plot = await import('/modules/answer-plot.js');
    await plot.render(root,JSON.stringify({kind:'function',title:'Tiny',expression:'x',min:0,max:1e-12}));
    return Array.from(root.querySelectorAll('.role-axis-label'),function (axis) {
      return Array.from(axis.querySelectorAll('text')).filter(function (label) {
        return getComputedStyle(label).opacity !== '0';
      }).map(function (label) { return label.textContent; });
    });
  });
  assert.equal(axes.length,2);
  axes.forEach(function (labels) {
    assert.ok(labels.length >= 2);
    assert.equal(new Set(labels).size,labels.length);
    assert.ok(labels.every(function (s) { return !s.includes('…'); }));
  });
});
