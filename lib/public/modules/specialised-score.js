import { check, node } from './specialised-controls.js';
import { engraveVoice as engrave } from './answer-abc.js';

function field(el, name) {
  return el.querySelector(':scope > ' + name)?.textContent.trim();
}

function pitch(note,part) {
  var el = note.querySelector(':scope > pitch');
  check(el);
  var step = field(el,'step'), octave = Number(field(el,'octave'));
  var alter = Number(field(el,'alter') || 0);
  check(step && /^[A-G]$/.test(step) && Number.isInteger(octave) && octave >= 1 && octave <= 7 && [-1,0,1].includes(alter));
  var key = (octave+1)*12 + [0,2,4,5,7,9,11]['CDEFGAB'.indexOf(step)] + alter;
  var sign = ['_','=','^'][alter+1];
  var suffix = octave >= 4 ? "'".repeat(octave-4) : ','.repeat(4-octave);
  key += part.shift;
  check(key >= 0 && key <= 127);
  var start = false, stop = false;
  note.querySelectorAll(':scope > tie, :scope > notations > tied').forEach(function (tie) {
    var type = tie.getAttribute('type');
    check(['start','stop','continue'].includes(type));
    if (type !== 'stop') start = true;
    if (type !== 'start') stop = true;
  });
  return {key:key, symbol:sign + step + suffix, start:start, stop:stop};
}

// Keep exact sixteenth-note offsets within each measure. A chord shares the
// preceding note's onset and never advances the MusicXML time cursor.
function measureOf(measure, part) {
  var cursor = 0, width = 0, previous = null;
  var voices = new Map(), tempos = [];
  for (var el of measure.children) {
    if (el.tagName === 'attributes') {
      var transpose = el.querySelector(':scope > transpose');
      if (transpose) {
        check(!transpose.hasAttribute('number') && !transpose.querySelector('double'));
        var shift = Number(field(transpose,'chromatic'));
        var octaves = Number(field(transpose,'octave-change') || 0);
        check(Number.isInteger(shift) && Math.abs(shift)<=24 && Number.isInteger(octaves) && Math.abs(octaves)<=4);
        part.shift = shift + 12*octaves;
      }
      var divisions = field(el,'divisions');
      if (divisions !== undefined) {
        part.divisions = Number(divisions);
        check(Number.isSafeInteger(part.divisions) && part.divisions > 0);
      }
      continue;
    }
    if (el.tagName === 'direction' || el.tagName === 'sound') {
      var sound = el.tagName === 'direction' ? el.querySelector(':scope > sound[tempo]') : el;
      if (sound?.hasAttribute('tempo')) {
        var raw = sound.getAttribute('tempo').trim();
        var bpm = Number(raw);
        check(/^\+?\d+(?:\.\d*)?$/.test(raw) && bpm >= 40 && bpm <= 240);
        var offset = field(sound,'offset') ?? field(el,'offset[sound="yes"]');
        var at = cursor;
        if (offset !== undefined) {
          check(offset && Number.isSafeInteger(Number(offset)));
          at += Number(offset)*4/part.divisions;
        }
        check(Number.isInteger(at) && at >= 0 && at <= 64);
        tempos.push([at,bpm]);
      }
      continue;
    }
    if (!['backup','forward','note'].includes(el.tagName)) continue;
    var grace = el.tagName === 'note' && el.querySelector(':scope > grace');
    var duration = grace ? 0 : Number(field(el,'duration'));
    var length = duration * 4 / part.divisions;
    check(Number.isSafeInteger(duration) && Number.isInteger(length) && length >= (grace ? 0 : 1) && length <= 32);
    if (el.tagName !== 'note') {
      cursor += el.tagName === 'backup' ? -length : length;
      check(cursor >= 0 && cursor <= 64);
      width = Math.max(width,cursor);
      previous = null;
      continue;
    }
    var voice = field(el,'voice') || '1', staff = field(el,'staff') || '1';
    check(/^[\w-]{1,16}$/.test(voice) && /^\d{1,2}$/.test(staff));
    var id = staff + '/' + voice;
    part.ids.add(id);
    check(part.ids.size <= 12);
    if (!voices.has(id)) voices.set(id,[]);
    var rest = el.querySelector(':scope > rest');
    if (grace) {
      check(!rest && !el.querySelector('chord,tie,tied'));
      var group = part.pending.get(id) || [];
      check(group.length < 16);
      group.push(pitch(el,part));
      part.pending.set(id,group);
      previous = null;
      continue;
    }
    if (el.querySelector(':scope > chord')) {
      check(!rest && previous && previous.id === id && previous.length === length &&
        previous.pitches.length > 0 && previous.pitches.length < 12);
      previous.pitches.push(pitch(el,part));
    } else {
      previous = {id:id, start:cursor, length:length, pitches:rest ? [] : [pitch(el,part)], grace:part.pending.get(id) || []};
      part.pending.delete(id);
      voices.get(id).push(previous);
      cursor += length;
      check(cursor <= 64);
      width = Math.max(width,cursor);
    }
  }
  return {width:width, voices:voices, tempos:tempos};
}

function voiceOf(part, id, widths, events) {
  var abc = 'X:1\nL:1/16\nK:C\n', time = 0;
  var held = new Map();
  part.bars.forEach(function (bar,index) {
    var notes = bar.voices.get(id) || [];
    notes.sort(function (a,b) { return a.start - b.start; });
    var cursor = 0;
    notes.forEach(function (note) {
      check(note.start >= cursor);
      if (cursor < note.start) abc += 'z' + (note.start-cursor) + ' ';
      var onset = (time+note.start)/4, length = note.length/4;
      var lead = note.grace.length ? Math.min(length/4, note.grace.length/8) : 0;
      if (lead) {
        var unit = lead/note.grace.length;
        abc += '{' + note.grace.map(function (tone,i) {
          events.push([tone.key,onset+i*unit,unit]);
          return tone.symbol;
        }).join('') + '}';
      }
      var symbols = note.pitches.map(function (tone) {
        var event = held.get(tone.key);
        if (tone.stop) {
          check(event && !lead && event[1]+event[2] === onset);
          event[2] += length;
          held.delete(tone.key);
        } else {
          check(!event);
          event = [tone.key,onset+lead,length-lead];
          events.push(event);
        }
        if (tone.start) held.set(tone.key,event);
        return tone.symbol + (tone.start && note.pitches.length>1 ? '-' : '');
      });
      var entry = symbols.length > 1 ? '[' + symbols.join('') + ']' : symbols[0] || 'z';
      abc += entry + note.length + (symbols.length===1 && note.pitches[0].start ? '- ' : ' ');
      cursor = note.start + note.length;
    });
    if (cursor < widths[index]) abc += 'z' + (widths[index]-cursor) + ' ';
    abc += (index+1)%4 ? '| ' : '|\n';
    time += widths[index];
  });
  check(!held.size);
  return abc;
}

// Repeat bar numbers, not XML, so all parts follow one bounded timeline.
function playbackOrder(doc, count) {
  check(!doc.querySelector('ending, sound[dal-segno], sound[dalsegno], sound[dacapo], sound[tocoda], sound[fine]'));
  var forward = new Set(), backward = new Map();
  doc.querySelectorAll('repeat').forEach(function (repeat) {
    var barline = repeat.parentElement, measure = barline.parentElement;
    check(barline.tagName === 'barline' && measure?.tagName === 'measure');
    var at = Array.from(measure.parentElement.querySelectorAll(':scope > measure')).indexOf(measure);
    check(at >= 0 && at < count && !repeat.hasAttribute('after-jump'));
    var direction = repeat.getAttribute('direction'), location = barline.getAttribute('location');
    if (direction === 'forward') {
      check(!location || location === 'left');
      forward.add(at);
    } else {
      check(direction === 'backward' && (!location || location === 'right'));
      var times = Number(repeat.getAttribute('times') ?? 2);
      check(Number.isInteger(times) && times >= 2 && times <= 8);
      check(!backward.has(at) || backward.get(at) === times);
      backward.set(at,times);
    }
  });
  var order = [], start = null, previous = -1;
  for (var i = 0; i < count; i++) {
    if (forward.has(i)) {
      check(start === null);
      start = i;
    }
    order.push(i);
    if (backward.has(i)) {
      check(start !== null || previous === -1);
      for (var pass = 1; pass < backward.get(i); pass++) {
        for (var j = start ?? 0; j <= i; j++) order.push(j);
      }
      previous = i;
      start = null;
    }
    check(order.length <= 64);
  }
  check(start === null);
  return order;
}

export function score(root, xml) {
  check(typeof xml === 'string' && xml.length <= 24000 && !/<!|<\?|&|xmlns|<\w+:/i.test(xml));
  var doc = new DOMParser().parseFromString(xml, 'application/xml');
  check(doc.documentElement.tagName === 'score-partwise' && !doc.querySelector('parsererror,unpitched'));
  var list = doc.documentElement.querySelectorAll(':scope > part');
  check(list.length >= 1 && list.length <= 8 && doc.querySelectorAll('note').length <= 384);
  var names = new Map();
  doc.querySelectorAll('part-list > score-part').forEach(function (el) {
    names.set(el.getAttribute('id'),field(el,'part-name')?.slice(0,60));
  });
  var widths = [], count = 0;
  var parts = Array.from(list,function (el,index) {
    var id = el.getAttribute('id');
    var part = {name:names.get(id) || 'Part ' + (index+1), ids:new Set(),shift:0,pending:new Map()};
    var bars = el.querySelectorAll(':scope > measure');
    check(bars.length && bars.length <= 64 && (!index || bars.length === widths.length));
    part.bars = Array.from(bars,function (measure,i) {
      var bar = measureOf(measure,part);
      widths[i] = Math.max(widths[i] || 0,bar.width);
      return bar;
    });
    count += part.ids.size;
    check(count <= 12 && part.ids.size && !part.pending.size);
    return part;
  });
  var marks = parts.reduce(function (total,part) {
    return total + part.bars.reduce(function (sum,bar) { return sum + bar.tempos.length; },0);
  },0);
  check(marks === doc.querySelectorAll('sound[tempo]').length);
  var order = playbackOrder(doc,widths.length);
  widths = order.map(function (i) { return widths[i]; });
  parts.forEach(function (part) {
    part.bars = order.map(function (i) { return part.bars[i]; });
  });
  var beats = widths.reduce(function (sum,w) { check(w); return sum+w; },0)/4;
  check(beats <= 256);
  var tempos = new Map(), start = 0;
  widths.forEach(function (width,index) {
    parts.forEach(function (part) {
      part.bars[index].tempos.forEach(function (mark) {
        check(mark[0] <= width);
        var beat = (start + mark[0])/4;
        check(!tempos.has(beat) || tempos.get(beat) === mark[1]);
        tempos.set(beat,mark[1]);
      });
    });
    start += width;
  });
  var events = [];
  parts.forEach(function (part) {
    part.ids.forEach(function (id) {
      var abc = voiceOf(part,id,widths,events);
      check(events.length <= 384);
      var label = part.name + ' · Staff ' + id.split('/')[0] + ' · Voice ' + id.split('/')[1];
      if (count > 1) root.append(node('strong',label));
      engrave(root,abc);
      root.lastElementChild.setAttribute('aria-label',label);
    });
  });
  var result = {events:events, beats:beats};
  if (tempos.size) result.tempos = Array.from(tempos);
  return result;
}
