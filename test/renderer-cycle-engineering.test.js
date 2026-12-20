var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

function image(blank) {
  var data = Buffer.alloc(5760);
  data.fill(32, 0, 2880);
  ['SIMPLE  = T', 'BITPIX  = 8', 'NAXIS   = 2', 'NAXIS1  = 2', 'NAXIS2  = 1', 'BLANK   = 0', 'END'].forEach(function (card, i) {
    data.write(card.padEnd(80), i * 80);
  });
  data[2881] = blank ? 0 : 1;
  return data.toString('base64');
}

test('all-blank FITS stays inspectable with transparent pixels and disabled range controls', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var blank of [true, false]) {
    var result = await page.evaluate(async function (base64) {
      var root = document.querySelector('main');
      root.replaceChildren();
      await (await import('/modules/engineering-fits.js')).fits(root, {source:'Exposure', base64:base64});
      var canvas = root.querySelector('canvas');
      return {
        text:root.textContent,
        pixels:Array.from(canvas.getContext('2d').getImageData(0, 0, 2, 1).data),
        disabled:Array.from(root.querySelectorAll('input')).slice(0, 4).map(function (input) { return input.disabled; })
      };
    }, image(blank));
    assert.equal(result.pixels[3], 0);
    assert.equal(result.pixels[7], blank ? 0 : 255);
    assert.deepEqual(result.disabled, Array(4).fill(blank));
    assert.match(result.text, blank ? /All pixels are blank/ : /1 to 1/);
    assert.match(result.text, /Pixel \(1, 1\) · Blank/);
  }
});
