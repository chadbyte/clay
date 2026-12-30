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

test('circuit equivalents include junctions and timing names identify each signal', async function (t) {
  var page = await openPage(t);
  var result = await page.evaluate(async function () {
    var api = await import('/modules/engineering-circuits.js');
    var root = document.querySelector('main');
    root.replaceChildren();
    api.circuit(root, {wires:[[90,80,160,80], [120,40,120,120]], junctions:[[120,80]], parts:[{type:'resistor', x:60, y:80}]});
    var connected = root.querySelector('details').textContent;
    root.replaceChildren();
    api.circuit(root, {wires:[[90,80,160,80], [120,40,120,120]], parts:[{type:'resistor', x:60, y:80}]});
    var crossing = root.querySelector('details').textContent;
    root.replaceChildren();
    api.timing(root, {signals:[{name:'A', bits:'01'}, {name:' A ', bits:'10'}]});
    var first = root.querySelector('output').textContent;
    var input = root.querySelector('input');
    input.value = '2';
    input.dispatchEvent(new Event('input'));
    return {connected:connected, crossing:crossing, first:first, second:root.querySelector('output').textContent};
  });
  assert.match(result.first, /A 0 \(Signal 1\), A 1 \(Signal 2\)/);
  assert.match(result.second, /A 1 \(Signal 1\), A 0 \(Signal 2\)/);
  assert.match(result.connected, /Junction \(120, 80\)/);
  assert.doesNotMatch(result.crossing, /Junction/);
});
