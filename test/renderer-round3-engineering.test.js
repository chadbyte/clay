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

test('Galactic coordinate columns keep their original order with magnitude last', async function (t) {
  var page = await openPage(t);
  var result = await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    (await import('/modules/engineering-planets.js')).galactic(root, [{name:'Pole', ra:192.85948, dec:27.12825, mag:2.5}]);
    return {
      headings:Array.from(root.querySelectorAll('th')).map(function (el) { return el.textContent; }),
      cells:Array.from(root.querySelectorAll('td')).map(function (el) { return el.textContent; })
    };
  });
  assert.deepEqual(result.headings, ['Object', 'RA (°)', 'Dec (°)', 'Galactic l (°)', 'Galactic b (°)', 'Magnitude']);
  assert.ok(Math.abs(Number(result.cells[4]) - 90) < 0.001);
  assert.equal(result.cells[5], '2.5');
});
