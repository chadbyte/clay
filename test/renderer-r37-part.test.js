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

test('score labels preserve the end of a long part name', async function (t) {
  var {page,show} = await setup(t,true);
  for (var suffix of ['A','B','X'.repeat(54),'X'.repeat(55)]) {
    var title = 'Instrument '.repeat(6) + suffix;
    var doc = score(note('C'));
    doc.xml = doc.xml.replace('<part>','<part-list><score-part id="p"><part-name>'+title+'</part-name></score-part></part-list><part id="p">');
    if (title.length > 120) { await show(doc,true); continue; }
    await show(doc);
    assert.equal(await page.locator('main svg').getAttribute('aria-label'),title+' · Staff 1 · Voice 1');
  }
});
