var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

function score(notes, shift) {
  var transpose = shift ? '<transpose><chromatic>' + shift + '</chromatic></transpose>' : '';
  return {kind:'musicxml',xml:'<score-partwise><part><measure><attributes><divisions>1</divisions>' +
    transpose + '</attributes>' + notes + '</measure></part></score-partwise>'};
}

function note(step, extra, alter) {
  var pitch = step ? '<pitch><step>' + step + '</step>' + (alter ? '<alter>' + alter + '</alter>' : '') +
    '<octave>4</octave></pitch>' : '<rest/>';
  return '<note>' + (extra || '') + pitch + '<duration>1</duration></note>';
}

test('a grace note takes its sounding time from the following rest',async function (t) {
  var {page,show} = await setup(t,true);
  var grace = note('C','<grace/>').replace('<duration>1</duration>','');
  await show(score(grace+note(null)));
  await page.getByText('Note timing',{exact:true}).click();
  var details = await page.locator('main .specialised-view details').innerText();
  assert.match(details,/C4/);
  assert.match(details,/Rest at beat 0\.125 for 0\.875 beats/);
});
