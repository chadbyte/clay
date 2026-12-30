var test = require('node:test');
var assert = require('node:assert/strict');

test('standalone ABC exposes pitch, effective accidentals, chords, rests and durations', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  async function score(body, key) {
    await page.evaluate(async function (spec) {
      var root = document.querySelector('main');
      root.replaceChildren();
      (await import('/modules/answer-abc.js')).render(root, 'X:1\nL:1/4\nK:' + spec.key + '\n' + spec.body);
    }, {body:body, key:key || 'C'});
    await page.getByText('Score data', {exact:true}).click();
    return page.locator('main details').innerText();
  }
  assert.match(await score('C |'), /C natural4.*0.25 whole notes/);
  assert.match(await score('G2 |'), /G natural4.*0.5 whole notes/);
  var reading = await score('F =F ^C C | [CEG]2 z/2 G, |', 'G');
  assert.match(reading, /F sharp4/);
  assert.match(reading, /F natural4/);
  assert.equal((reading.match(/C sharp4/g) || []).length, 2);
  assert.match(reading, /Chord: C natural4, E natural4, G natural4.*0.5 whole notes/);
  assert.match(reading, /Rest.*0.125 whole notes/);
  assert.match(reading, /G natural3/);
  var tieReading = await score('=F- | F F |', 'G');
  assert.match(tieReading, /F natural4 \(tie starts\)/);
  assert.match(tieReading, /F natural4 \(tie ends\)/);
  assert.match(tieReading, /F sharp4/);
  var tupletReading = await score('(3CDE F |');
  assert.equal((tupletReading.match(/0.25 × 2\/3 whole notes/g) || []).length, 3);
  assert.match(tupletReading, /F natural4 · 0.25 whole notes/);
  await score(Array(400).fill('C').join(' ') + ' |');
  assert.equal(await page.locator('main details li').count(), 400);
  await score('z/2 |');
  var session = await page.context().newCDPSession(page);
  var tree = await session.send('Accessibility.getFullAXTree');
  assert.ok(tree.nodes.some(function (item) { return item.name?.value.includes('0.125 whole notes'); }));
});
