var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

function note(step, length, extra) {
  var pitch = step ? '<pitch><step>' + step + '</step><octave>4</octave></pitch>' : '<rest/>';
  return '<note>' + (extra || '') + pitch + '<duration>' + length + '</duration></note>';
}

function score(content, divisions) {
  return '<score-partwise><part><measure><attributes><divisions>' + (divisions || 4) +
    '</divisions></attributes>' + content + '</measure></part></score-partwise>';
}

async function read(page, xml) {
  return page.evaluate(async function (xml) {
    var root = document.createElement('div');
    var playback = (await import('/modules/specialised-score.js')).score(root,xml);
    return {
      playback:playback,
      ties:root.querySelectorAll('[data-name="tie"]').length,
      heads:root.querySelectorAll('[data-name="=C"]').length,
      dots:root.querySelectorAll('[data-name="dots.dot"]').length,
      flags:root.querySelectorAll('[data-name="flags.u16th"]').length,
      rests:Array.from(root.querySelectorAll('[data-name^="rests."]'),function (el) { return el.dataset.name; })
    };
  },xml);
}

test('MusicXML uses distinct written durations for 17 and 24 sixteenths with one sounding onset', async function (t) {
  var view = await setup(t);
  await view.show({kind:'musicxml',xml:score(note('C',17))});
  var svg = view.page.locator('main .specialised-view svg');
  assert.equal(await svg.locator('[data-name="=C"]').count(),2);
  assert.equal(await svg.locator('[data-name="tie"]').count(),1);
  assert.equal(await svg.locator('[data-name="dots.dot"]').count(),0);
  var timing = view.page.locator('main tbody tr');
  assert.deepEqual(await timing.locator('td').allTextContents(),['60','0','4.25','0','2.125']);
  var dotted = await read(view.page,score(note('C',24)));
  assert.deepEqual(dotted.playback.events,[[60,0,6]]);
  assert.equal(dotted.dots,1);
  assert.equal(dotted.heads,1);
});

test('decimal durations, rests and implicit gaps use exact note and rest glyphs', async function (t) {
  var view = await setup(t);
  for (var length of [5,9,17]) {
    var result = await read(view.page,score(note('C',length/10),'.4'));
    assert.deepEqual(result.playback,{beats:length/4,events:[[60,0,length/4]]});
    assert.deepEqual([result.heads,result.flags,result.ties,result.dots],[2,1,1,0]);
  }
  var rests = await read(view.page,score(note(null,5) + '<forward><duration>9</duration></forward>' + note('C',4)));
  assert.deepEqual(rests.rests,['rests.quarter','rests.16th','rests.half','rests.16th']);
  assert.deepEqual(rests.playback.events,[[60,3.5,1]]);
});

test('split chords sustain all pitches internally and only the original tied pitch across bars', async function (t) {
  var view = await setup(t);
  var xml = score(note('C',5,'<tie type="start"/>') + note('E',5,'<chord/>') +
    '</measure><measure>' + note('C',9,'<tie type="stop"/>'));
  var result = await read(view.page,xml);
  assert.deepEqual(result.playback,{beats:3.5,events:[[60,0,3.5],[64,0,1.25]]});
  assert.equal(result.heads,4);
  assert.equal(result.ties,4);
});

test('all supported sixteenth counts preserve sounding events, ties and silence', async function (t) {
  var view = await setup(t);
  for (var ticks = 1; ticks <= 32; ticks++) {
    var beats = ticks / 4;
    for (var type of ['note','chord','rest']) {
      var source = note(type === 'rest' ? null : 'C', ticks);
      var events = type === 'rest' ? [] : [[60,0,beats]];
      if (type === 'chord') {
        source += note('E', ticks, '<chord/>');
        events.push([64,0,beats]);
      }
      var result = await read(view.page,score(source));
      assert.deepEqual(result.playback,{beats:beats,events:events},type + ' ' + ticks);
      if (events.length) {
        assert.ok(result.heads > 0);
        assert.equal(result.ties,events.length * (result.heads - 1));
      } else {
        assert.ok(result.rests.length > 0);
        assert.equal(result.ties,0);
      }
    }
  }
});
