var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

test('chess rejects plain and annotated null moves while legal repetition and Go passes replay', async function (t) {
  var {page,show} = await setup(t);
  for (var pgn of ['1. -- -- 2. -- --','1. e4 (1. --!) e5']) {
    await show({kind:'pgn',pgn:pgn},true);
    assert.ok((await page.locator('main pre code').textContent()).includes(pgn));
  }
  await show({kind:'pgn',pgn:'1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8'});
  var move = page.getByRole('slider',{name:'Move'});
  await move.press('End');
  assert.match(await page.locator('main').innerText(),/Draw by threefold repetition/);
  await show({kind:'sgf',sgf:'(;SZ[9];B[aa];W[];B[])'});
  await move.press('End');
  assert.match(await page.locator('main').innerText(),/3 \/ 3 · B\[\]/);
  assert.match(await page.locator('main canvas').getAttribute('aria-label'),/aa Black stone/);
});

async function openTable(page, name) {
  var summary = page.getByText(name,{exact:true});
  assert.equal(await summary.count(),1);
  await summary.press('Enter');
  var table = page.getByRole('table',{name:name});
  await table.waitFor();
  assert.equal(await page.evaluate(function () { return document.documentElement.scrollWidth <= innerWidth; }),true);
  return table;
}

test('note table exposes playback timing for chords, rests and changes of tempo', async function (t) {
  var {page,show} = await setup(t,true);
  await show({kind:'midi',bpm:120,events:[[64,1,2],[60,0,1],[67,1,.5]]});
  var table = await openTable(page,'Note timing');
  assert.deepEqual(await table.getByRole('columnheader').allTextContents(),
    ['MIDI note','Start (beats)','Duration (beats)','Start (s)','Duration (s)']);
  assert.deepEqual(await table.locator('tbody tr').first().locator('td').allTextContents(),['60','0','1','0','0.5']);
  assert.deepEqual(await table.locator('tbody tr').last().locator('td').allTextContents(),['67','1','0.5','0.5','0.25']);
  var track = [96,144,60,100,96,255,81,3,15,66,64,96,128,60,0,96,255,47,0];
  var smf = Buffer.from([77,84,104,100,0,0,0,6,0,0,0,1,0,96,77,84,114,107,0,0,0,track.length].concat(track));
  await show({kind:'midi',smf:smf.toString('base64')});
  table = await openTable(page,'Note timing');
  assert.deepEqual(await table.locator('tbody td').allTextContents(),['60','1','2','0.5','1.5']);
  assert.match(await page.locator('main details p').innerText(),/3 s, including rests/);
  await show({kind:'tab',instrument:'bass',frets:[[null,null,null,null],[0,null,null,null]]});
  table = await openTable(page,'Note timing');
  assert.deepEqual(await table.locator('tbody td').allTextContents(),['43','1','1','0.5','0.5']);
  await show({kind:'musicxml',xml:'<score-partwise><part><measure><attributes><divisions>1</divisions></attributes>' +
    '<sound tempo="60"/><note><rest/><duration>1</duration></note>' +
    '<sound tempo="240"/><note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration></note>' +
    '</measure></part></score-partwise>'});
  table = await openTable(page,'Note timing');
  assert.deepEqual(await table.locator('tbody td').allTextContents(),['60','1','2','1','0.5']);
});

test('waveform and spectrum table describes amplitude, changing peaks and silence within 160 rows', async function (t) {
  var {page,show} = await setup(t,true);
  var samples = Array.from({length:8000},function (_,i) {
    return i < 4000 ? Math.sin(Math.PI*i/4) : 0;
  });
  await show({kind:'audio',rate:8000,samples:samples});
  var table = await openTable(page,'Waveform and spectrum');
  var rows = table.locator('tbody tr');
  assert.equal(await rows.count(),160);
  assert.deepEqual(await table.getByRole('columnheader').allTextContents(),
    ['Time (ms)','Minimum','Maximum','Peak bin (Hz)','Magnitude']);
  var first = await rows.nth(1).locator('td').allTextContents();
  assert.deepEqual(first.slice(0,4),['6.25–12.5','-1','1','1000']);
  assert.ok(Number(first[4]) > 15);
  assert.deepEqual(await rows.last().locator('td').allTextContents(),['993.75–1000','0','0','None','0']);
  await show({kind:'audio',rate:8000,samples:Array(64).fill(0)});
  assert.match(await page.locator('main small').innerText(),/Silence/);
});
