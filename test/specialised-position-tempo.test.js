var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

test('chess occupancy follows moves, scrubbing and variation selection', async function (t) {
  var {page,show} = await setup(t,true);
  await show({kind:'pgn', pgn:'1. e4 e5 (1... c5) 2. Nf3'});
  var board = page.locator('main canvas');
  var label = async function () { return board.getAttribute('aria-label'); };
  assert.match(await label(), /e2 White pawn/);
  await page.getByText('Next',{exact:true}).click();
  assert.match(await label(), /e4 White pawn/);
  assert.doesNotMatch(await label(), /e2 White pawn/);
  await page.getByText('Variation 1').click();
  assert.match(await label(), /c5 Black pawn/);
  await page.getByText('Main line').click();
  assert.match(await label(), /e5 Black pawn/);
  assert.doesNotMatch(await label(), /c5 Black pawn/);
  await page.getByLabel('Move',{exact:true}).press('End');
  assert.match(await label(), /f3 White knight/);
  await page.getByText('Board position',{exact:true}).click();
  assert.match(await page.locator('main details p').innerText(), /f3 White knight/);
});

test('Go occupancy tracks captures and alternatives and rejects duplicate sizes', async function (t) {
  var {page,show} = await setup(t);
  for (var size of [9,19]) await show({kind:'sgf',sgf:'(;SZ[9]FF[4]SZ['+size+'];B[aa])'},true);
  await show({kind:'sgf',sgf:'(;SZ[9];B[ab];W[aa](;B[ba])(;B[cc]))'});
  var board = page.locator('main canvas');
  assert.match(await board.getAttribute('aria-label'), /Empty board/);
  await page.getByLabel('Move',{exact:true}).press('End');
  assert.match(await board.getAttribute('aria-label'), /ba Black stone/);
  assert.doesNotMatch(await board.getAttribute('aria-label'), /aa White stone/);
  await page.getByText('Variation 1').click();
  assert.match(await board.getAttribute('aria-label'), /aa White stone.*cc Black stone/);
  await page.getByText('Previous',{exact:true}).click();
  assert.doesNotMatch(await board.getAttribute('aria-label'), /cc Black stone/);
});

function midi(tracks) {
  var bytes = [77,84,104,100,0,0,0,6,0,tracks.length > 1 ? 1 : 0,0,tracks.length,0,96];
  tracks.forEach(function (track) {
    bytes.push(77,84,114,107,0,0,0,track.length,...track);
  });
  return Buffer.from(bytes).toString('base64');
}

test('same-tick MIDI tempo conflicts fall back independent of track order', async function (t) {
  var {page,show} = await setup(t);
  var slow = [0,255,81,3,15,66,64], fast = [0,255,81,3,7,161,32], end = [96,255,47,0];
  for (var tracks of [[slow.concat(fast,end)], [slow.concat(end),fast.concat(end)], [fast.concat(end),slow.concat(end)]]) {
    await show({kind:'midi',smf:midi(tracks)},true);
  }
  await show({kind:'midi',smf:midi([slow.concat(end),slow.concat(end)])});
  assert.match(await page.locator('main small').innerText(), /Rests/);
  await checkLoop(page,1,[]);
});

async function checkLoop(page,seconds,ranges) {
  await page.evaluate(function () {
    window.AudioContext = class extends AudioContext {
      createBufferSource() { window.sourceNode = super.createBufferSource(); return window.sourceNode; }
    };
  });
  await page.getByLabel('Loop').check();
  await page.getByText('Play',{exact:true}).click();
  await page.getByText('Playing',{exact:true}).waitFor();
  var result = await page.evaluate(function (intervals) {
    var buffer = window.sourceNode.buffer;
    var samples = buffer.getChannelData(0);
    var audible = intervals.map(function (pair) {
      var start = pair[0]*buffer.sampleRate, end = pair[1]*buffer.sampleRate;
      var sound = samples.slice(start,end).some(function (v) { return Math.abs(v) > .01; });
      samples.fill(0,start,end);
      return sound;
    });
    return [buffer.duration,audible,samples.every(function (v) { return v === 0; })];
  },ranges);
  await page.getByText('Stop',{exact:true}).click();
  assert.deepEqual(result,[seconds,ranges.map(function () { return true; }),true]);
}

test('MusicXML integrates mid-note tempo changes, repeats and leading and trailing rests', async function (t) {
  var {page,show} = await setup(t);
  var rest = '<note><rest/><duration>2</duration></note>';
  var xml = '<score-partwise><part><measure><attributes><divisions>2</divisions></attributes>' +
    '<direction><sound tempo="60"/></direction>' + rest +
    '<direction><sound tempo="120"><offset>2</offset></sound></direction>' +
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note>' +
    '<sound tempo="240"/>' + rest + '<barline><repeat direction="backward"/></barline>' +
    '</measure></part></score-partwise>';
  await show({kind:'musicxml',xml:xml,bpm:90});
  assert.match(await page.locator('main small').last().innerText(), /8 beats/);
  await checkLoop(page,5.5,[[1,2],[2,2.5],[3.75,4.75],[4.75,5.25]]);
  await show({kind:'musicxml',xml:xml.replace('tempo="60"','tempo="0"')},true);
  await show({kind:'musicxml',xml:xml.replace('<sound tempo="240"/>','<sound tempo="240"/><sound tempo="100"/>')},true);
});

test('MusicXML uses the supplied BPM until a later measure changes the tempo', async function (t) {
  var {page,show} = await setup(t);
  var rest = '<note><rest/><duration>1</duration></note>';
  var xml = '<score-partwise><part><measure><attributes><divisions>1</divisions></attributes>' +
    rest + '</measure><measure><direction><sound tempo="60"/></direction>' +
    '<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration></note>' +
    rest + '</measure></part></score-partwise>';
  await show({kind:'musicxml',xml:xml,bpm:240});
  await checkLoop(page,2.25,[[.25,1.25]]);
});
