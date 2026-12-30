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

test('long ABC rests never expose engraver error artwork', async function (t) {
  var page = await openPage(t);
  var result = await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    try {
      (await import('/modules/answer-abc.js')).render(root, 'X:1\nL:1/16\nK:C\nz32 |');
    } catch (error) {
      return {refused:true, content:root.textContent, svg:!!root.querySelector('svg')};
    }
    return {refused:false, content:root.textContent, svg:!!root.querySelector('svg')};
  });
  assert.doesNotMatch(result.content, /undefined|error/i);
  assert.equal(result.svg, !result.refused);
});

test('MusicXML long rest preserves its silent duration without error artwork', async function (t) {
  var page = await openPage(t);
  var result = await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    var xml = '<score-partwise><part><measure><attributes><divisions>1</divisions></attributes><note><rest/><duration>8</duration></note><note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note></measure></part></score-partwise>';
    var playback = (await import('/modules/specialised-score.js')).score(root, xml);
    return {playback:playback, text:root.textContent};
  });
  assert.doesNotMatch(result.text, /undefined|error/i);
  assert.deepEqual(result.playback, {events:[[60, 8, 1]], beats:9});
});
