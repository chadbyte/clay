var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

function score(divisions, duration, extra) {
  return '<score-partwise><part><measure><attributes><divisions>' + divisions + '</divisions></attributes>' +
    (extra || '') + '<note><pitch><step>C</step><octave>4</octave></pitch><duration>' + duration +
    '</duration></note></measure></part></score-partwise>';
}

test('fractional MusicXML units normalise exactly, including offsets, backup and forward', async function (t) {
  var view = await setup(t);
  for (var pair of [['2', '.5'], ['.1', '.025'], ['0.3', '0.075']]) {
    var xml = score(pair[0], pair[1]);
    await view.show({kind:'musicxml', xml:xml});
    var result = await view.page.evaluate(async function (xml) {
      return (await import('/modules/specialised-score.js')).score(document.createElement('div'), xml);
    }, xml);
    assert.deepEqual(result, {events:[[60, 0, .25]], beats:.25});
  }
  var motions = '<forward><duration>.1</duration></forward><backup><duration>.05</duration></backup>';
  var sound = '<direction><offset sound="yes">-.025</offset><sound tempo="60"/></direction>';
  var xml = score('.1', '.05', motions + sound);
  await view.show({kind:'musicxml', xml:xml});
  var result = await view.page.evaluate(async function (xml) {
    return (await import('/modules/specialised-score.js')).score(document.createElement('div'), xml);
  }, xml);
  assert.deepEqual(result, {events:[[60, .5, .5]], beats:1, tempos:[[.25, 60]]});
  for (var attribute of ['', ' sound="no"']) {
    var xml = score('1', '1', '<direction><offset' + attribute + '>.25</offset><sound tempo="60"/></direction>');
    var result = await view.page.evaluate(async function (xml) {
      return (await import('/modules/specialised-score.js')).score(document.createElement('div'), xml);
    }, xml);
    assert.deepEqual(result.tempos, [[0, 60]]);
  }
  await view.show({kind:'musicxml', xml:score('1', '.25000000000000001')}, true);
  await view.show({kind:'musicxml', xml:score('0', '1')}, true);
});
