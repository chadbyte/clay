import { check } from './specialised-controls.js';

// Standard MIDI File formats 0 and 1. Extract note intervals across tempo changes.
// No MIDI hardware or system-exclusive messages are used.
export function parseMidi(base64) {
  check(typeof base64 === 'string' && base64.length <= 64000);
  var bytes = atob(base64), offset = 0, limit = bytes.length;
  function uint(count) {
    check(offset + count <= limit);
    var value = 0;
    while (count--) value = value * 256 + bytes.charCodeAt(offset++);
    return value;
  }
  function variable() {
    var value = 0;
    for (var i = 0; i < 4; i++) {
      var byte = uint(1);
      value = value*128 + (byte & 127);
      if (byte < 128) return value;
    }
    throw new Error('Invalid MIDI length');
  }
  check(uint(4) === 0x4d546864 && uint(4) === 6);
  var format = uint(2), tracks = uint(2), division = uint(2);
  check(format <= 1 && tracks >= 1 && tracks <= (format ? 16 : 1) && division > 0 && division <= 32767);
  var messages = [], lastTickOfFile = 0;
  var notes = [], tempos = new Map(), count = 0;
  for (var track = 0; track < tracks; track++) {
    check(uint(4) === 0x4d54726b);
    var length = uint(4);
    check(length <= bytes.length - offset);
    limit = offset + length;
    var tick = 0, running = 0, ended = false;
    while (offset < limit) {
      check(++count <= 4096);
      tick += variable();
      var status = uint(1);
      if (status < 128) {
        check(running);
        status = running;
        offset--;
      }
      if (status === 255) {
        running = 0;
        var meta = uint(1), size = variable();
        check(offset + size <= limit);
        if (meta === 47) {
          check(!size && offset === limit);
          ended = true;
        } else if (meta === 81) {
          check(size === 3);
          var micros = uint(3);
          check(micros >= 250000 && micros <= 1500000);
          // Conflicting simultaneous tempos have no unambiguous playback order.
          check(!tempos.has(tick) || tempos.get(tick) === micros);
          tempos.set(tick, micros);
        } else offset += size;
        continue;
      }
      check(status < 240);
      running = status;
      var channel = status & 15, type = status >> 4;
      var key = uint(1), velocity = type === 12 || type === 13 ? 0 : uint(1);
      check(key < 128 && velocity < 128);
      messages.push({tick:tick,channel:channel,type:type,key:key,value:velocity});
    }
    check(ended);
    lastTickOfFile = Math.max(lastTickOfFile,tick);
    limit = bytes.length;
  }
  check(offset === limit);
  // Format 1 tracks share channels. Apply controls in stable tick order.
  var channels = Array.from({length:16},function () {
    return {program:0,volume:127,expression:127,pedal:false,held:[],keys:new Map()};
  });
  function finish(note,tick) {
    check(tick > note.start && notes.length < 384);
    notes.push([note.key,note.start/division,(tick-note.start)/division,note.velocity,note.program]);
  }
  function lift(channel,tick) {
    channel.held.forEach(function (note) { finish(note,tick); });
    channel.held = [];
  }
  messages.sort(function (a,b) { return a.tick-b.tick; });
  messages.forEach(function (message) {
    var channel = channels[message.channel], key = message.key, value = message.value;
    if (message.type === 12) channel.program = key;
    if (message.type === 11) {
      if (key === 7) channel.volume = value;
      if (key === 11) channel.expression = value;
      if (key === 64) {
        channel.pedal = value >= 64;
        if (!channel.pedal) lift(channel,message.tick);
      }
    }
    if (message.type === 9 && value) {
      if (!channel.keys.has(key)) channel.keys.set(key,[]);
      channel.keys.get(key).push({key:key,start:message.tick,program:channel.program,
        velocity:value*channel.volume*channel.expression/(127*127)});
    } else if (message.type === 8 || message.type === 9) {
      var queue = channel.keys.get(key);
      check(queue && queue.length);
      var note = queue.shift();
      if (!queue.length) channel.keys.delete(key);
      if (channel.pedal) channel.held.push(note);
      else finish(note,message.tick);
    }
  });
  channels.forEach(function (channel) {
    check(!channel.keys.size);
    lift(channel,lastTickOfFile);
  });
  notes.sort(function (a,b) { return a[1]-b[1]; });
  if (!tempos.size) tempos.set(0,500000);
  var changes = Array.from(tempos, function (entry) { return [entry[0]/division, 60000000/entry[1]]; });
  var secondsAt = beatClock(changes, 120);
  var roll = notes.map(function (n) { return [n[0],n[1],n[2]]; });
  notes = notes.map(function (n) { return [n[0],secondsAt(n[1]),secondsAt(n[1]+n[2])-secondsAt(n[1]),n[3]/127,n[4]]; });
  var bpm = changes[0]?.[0] === 0 ? changes[0][1] : 120;
  var beats = lastTickOfFile/division;
  var seconds = secondsAt(beats);
  check(seconds > 0 && seconds <= 480);
  return { events: notes, roll: roll, beats: beats, bpm: bpm, tempoChanges: changes.map(function (c) { return [secondsAt(c[0]), c[1]]; }), seconds: seconds, timeUnit: 'seconds' };
}

// Each tempo applies from its beat onwards. Integrate both endpoints of
// sustained notes and the end of the score, including any final silence.
export function beatClock(changes, bpm) {
  changes.sort(function (a,b) { return a[0]-b[0]; });
  var segments = [[0,0,60/bpm]];
  changes.forEach(function (change) {
    segments.push([change[0],secondsAt(change[0]),60/change[1]]);
  });
  function secondsAt(beat) {
    var lo = 0, hi = segments.length;
    while (hi-lo > 1) {
      var mid = Math.floor((lo+hi)/2);
      if (segments[mid][0] <= beat) lo = mid;
      else hi = mid;
    }
    var segment = segments[lo];
    return segment[1] + (beat-segment[0])*segment[2];
  }
  return secondsAt;
}
