var test = require('node:test');
var assert = require('node:assert/strict');

function vlq(value) {
  var bytes = [value & 127];
  value = Math.floor(value / 128);
  while (value) { bytes.unshift((value & 127) | 128); value = Math.floor(value / 128); }
  return bytes;
}
function chunk(name, data) { return Array.from(Buffer.concat([Buffer.from(name), Buffer.from([data.length >>> 24, data.length >>> 16 & 255, data.length >>> 8 & 255, data.length & 255]), Buffer.from(data)])); }
function track(events) { return chunk('MTrk', events); }
function smf(format, tracks) {
  var head = Array.from(Buffer.from([77,84,104,100,0,0,0,6,format >> 8,format & 255,tracks.length >> 8,tracks.length & 255,0,96]));
  return Buffer.from(head.concat.apply(head, tracks)).toString('base64');
}
function tempo(micros) { return [0,255,81,3,micros >> 16 & 255,micros >> 8 & 255,micros & 255]; }
function end() { return [0,255,47,0]; }

test('formats 0 and 1 integrate tempo changes and retain note velocities', async function () {
  var midi = await import('../lib/public/modules/specialised-midi.js');
  var f0 = smf(0,[track(tempo(500000).concat(vlq(96),[144,60,64],vlq(96),[255,81,3,15,66,64],vlq(96),[128,60,0],end()))]);
  var a = midi.parseMidi(f0);
  assert.equal(a.events.length,1);
  assert.ok(Math.abs(a.events[0][1] - .5) < 1e-9);
  assert.ok(Math.abs(a.events[0][2] - 1.5) < 1e-9);
  assert.ok(Math.abs(a.events[0][3] - 64/127) < 1e-9);
  assert.equal(a.seconds, 2);
  var f1 = smf(1,[track(tempo(500000).concat([96,255,81,3,15,66,64],end())),track([0,144,67,100].concat(vlq(96),[128,67,0],end()))]);
  var b = midi.parseMidi(f1);
  assert.ok(Math.abs(b.events[0][2] - .5) < 1e-9);
  assert.ok(Math.abs(b.events[0][3] - 100/127) < 1e-9);
  assert.equal(b.seconds, .5);
  var f1Span = smf(1,[track(tempo(500000).concat([96,255,81,3,15,66,64],end())),track([0,144,67,100].concat(vlq(192),[128,67,0],end()))]);
  var c = midi.parseMidi(f1Span);
  assert.equal(c.seconds, 1.5);
});

test('program, volume, expression and sustain apply across tracks on the same channel', async function () {
  var midi = await import('../lib/public/modules/specialised-midi.js');
  var control=track([0,192,65,0,176,7,64,0,176,11,32,0,176,64,127].concat(vlq(192),[176,64,0],end()));
  var keys=track([0,144,60,127,0,145,67,127,96,128,60,0,0,129,67,0].concat(end()));
  var result=midi.parseMidi(smf(1,[control,keys]));
  var first=result.events.find(function(e){return e[0]===60;});
  assert.equal(first[2],1);
  assert.ok(Math.abs(first[3]-64*32/(127*127))<1e-8);
  assert.equal(first[4],65);
  assert.deepEqual(result.events.find(function(e){return e[0]===67;}),[67,0,.5,1,0]);
});
