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

test('MusicXML keeps written pitches distinct when two scores sound identical', async function (t) {
  var {page,show} = await setup(t,true);
  for (var step of ['C','D']) {
    await show(score(note(step),step === 'C' ? 0 : -2));
    assert.equal(await page.locator('main .specialised-view details').count(),1);
    assert.equal(await page.locator('main svg').getAttribute('aria-label'),'Part 1 · Staff 1 · Voice 1');
    await page.getByText('Note timing',{exact:true}).click();
    var table = page.getByRole('table',{name:'Note timing'});
    assert.match(await table.ariaSnapshot(),/Written pitch/);
    assert.equal(await table.getByRole('rowheader').innerText(),step+'4');
    assert.equal(await table.locator('tbody td').first().innerText(),'60');
  }
});

test('chords retain accidentals, rests have no MIDI event and silent scores remain readable', async function (t) {
  var {page,show} = await setup(t);
  await show(score(note(null)+note('D')+note('F','<chord/>',1),-2));
  await page.getByText('Note timing',{exact:true}).click();
  var table = page.getByRole('table',{name:'Note timing'});
  assert.deepEqual(await table.getByRole('rowheader').allTextContents(),['D4','F sharp 4']);
  assert.deepEqual(await table.locator('tbody tr td:first-of-type').allTextContents(),['60','64']);
  assert.match(await page.locator('main .specialised-view details').innerText(),/Rest.*beat 0.*1 beat/);
  await show(score('<sound tempo="60"/>' + note('B','',-1) + '<sound tempo="120"/>' + note('D'),-2));
  await page.getByText('Note timing',{exact:true}).click();
  assert.deepEqual(await table.getByRole('rowheader').allTextContents(),['B flat 4','D4']);
  assert.deepEqual(await table.locator('tbody td').allTextContents(),['68','0','1','0','1','60','1','1','1','0.5']);
  await show(score(note(null),-2));
  await page.getByText('Rest timing',{exact:true}).click();
  assert.match(await page.locator('main .specialised-view details').innerText(),/Rest at beat 0 for 1 beat/);
  assert.match(await page.locator('main .specialised-view').innerText(),/Rests · 1 beats/);
  assert.equal(await page.locator('main tbody tr').count(),0);
});
