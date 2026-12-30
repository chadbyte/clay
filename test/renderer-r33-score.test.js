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

test('ambiguous MusicXML pitch or rest retains the source', async function (t) {
  var {show} = await setup(t,true);
  await show(score(note('C') + note(null)));
  for (var other of ['<rest/>','<pitch><step>D</step><octave>4</octave></pitch>','<unpitched/>']) {
    await show(score(note('C',other)),true);
  }
  await show(score(note('C').replace('</step>','</step><step>D</step>')),true);
});
