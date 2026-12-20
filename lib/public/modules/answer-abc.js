import { renderAbc } from '../vendor/answer-abc.js';
import { node } from './answer-view.js';

function scoreData(tune) {
  var details = node('details');
  details.appendChild(node('summary', 'Score data'));
  details.appendChild(node('p', 'Written order; durations are fractions of a whole note.'));
  var list = node('ol');
  var carried = new Map();
  var tied = new Map();
  var tuplet = '';
  tune.lines.forEach(function (line) {
    (line.staff || []).forEach(function (staff) {
      var key = new Map();
      (staff.key?.accidentals || []).forEach(function (item) {
        key.set(item.note.toUpperCase(), item.acc);
      });
      staff.voices.forEach(function (voice) {
        voice.forEach(function (item) {
          if (item.el_type === 'bar') carried.clear();
          if (item.el_type !== 'note') return;
          if (item.startTriplet) {
            tuplet = ' × ' + Math.round(item.tripletMultiplier * item.startTriplet) + '/' + item.startTriplet;
          }
          var reading = item.rest ? (item.rest.type === 'spacer' ? 'Silent spacer' : 'Rest') : '';
          if (!item.rest) {
            var pitches = (item.pitches || []).map(function (pitch) {
              var letter = 'CDEFGAB'[((pitch.pitch % 7) + 7) % 7];
              var octave = 4 + Math.floor(pitch.pitch / 7);
              if (pitch.accidental) carried.set(pitch.pitch, pitch.accidental);
              var accidental = carried.get(pitch.pitch) || key.get(letter) || 'natural';
              if (pitch.endTie && tied.has(pitch.pitch)) accidental = tied.get(pitch.pitch);
              tied.delete(pitch.pitch);
              if (pitch.startTie) tied.set(pitch.pitch, accidental);
              var names = {dblsharp:'double sharp', dblflat:'double flat'};
              return letter + ' ' + (names[accidental] || accidental) + octave +
                (pitch.startTie ? ' (tie starts)' : '') + (pitch.endTie ? ' (tie ends)' : '');
            });
            reading = (pitches.length > 1 ? 'Chord: ' : '') + pitches.join(', ');
          }
          list.appendChild(node('li', reading + ' · ' + item.duration + tuplet + ' whole notes'));
          if (item.endTriplet) tuplet = '';
        });
      });
    });
  });
  details.appendChild(list);
  return details;
}

// The engraver keeps only the first member's duration. Compare written
// multipliers before parsing, leaving any shared suffix after ] untouched.
function checkChordLengths(line) {
  for (var chord of line.matchAll(/\[([^\[\]|]+)\]/g)) {
    var first = null;
    for (var member of chord[1].matchAll(/[A-Ga-g][,']*(\d*)(?:(\/+)(\d*))?/g)) {
      var numerator = Number(member[1] || 1);
      var denominator = member[3] ? Number(member[3]) : 2 ** (member[2] || '').length;
      var length = numerator / denominator;
      if (first !== null && length !== first) throw Error('Unequal chord durations');
      first = length;
    }
  }
}

// Restrict the notation before passing it to the engraver. No directives or macros.
export function render(root, source) {
  return engrave(root, source, false);
}

export function engraveVoice(root, source) {
  return engrave(root, source, true);
}

function engrave(root, source, generated) {
  var lines = source.trim().split(/\r?\n/);
  if (source.length > (generated ? 6000 : 2000) || lines.length > 32 || !/^X:\s*\d{1,6}$/.test(lines[0])) throw new Error('Expected one tune');
  var title = 'Sheet music';
  var key = false, notes = 0;
  lines.slice(1).forEach(function (line) {
    if (!key) {
      if (/^T:[\p{L}\p{N} ,.'()–-]{1,80}$/u.test(line)) title = line.slice(2).trim() || title;
      else if (/^K:\s*[A-G][b#]?(?:m|min|maj|minor|major)?\s*$/.test(line)) key = true;
      else if (!/^(?:M:\s*(?:C\|?|[1-9]\d?\/(?:1|2|4|8|16|32))|L:\s*1\/(?:1|2|4|8|16|32|64)|Q:\s*(?:1\/[248]=)?\d{1,3})\s*$/.test(line)) {
        throw new Error('Unsupported header');
      }
    } else {
      var checked = generated ? line.replace(/\{(?:[=^_][A-G][,']{0,3}){1,16}\}/g,'') : line;
      if (!/^[a-gA-GxzZ0-9=^_,'/\s|:[\]()-]+$/.test(checked) || /\d{3}|\/{4}|\/0/.test(line)) throw new Error('Unsupported notation');
      checkChordLengths(checked);
      notes += (line.match(/[a-gA-GxzZ]/g) || []).length;
    }
  });
  if (!notes || notes > (generated ? 900 : 400)) throw new Error('Invalid score');
  var stage = document.createElement('div');
  var tunes = renderAbc(stage, source.trim(), { staffwidth: 660, foregroundColor: 'currentColor' });
  // ABC allows arbitrary multipliers. The engraver rounds up to the next
  // dotted glyph, so keep source if the written duration would change.
  function unsupportedDuration(item) {
    if (item.el_type !== 'note') return false;
    var duration = item.duration;
    var base = 2 ** Math.floor(Math.log2(duration));
    if (!(base >= (item.rest ? 1 / 128 : 1 / 64)) || (item.rest ? duration > 1 : base > 2)) return true;
    // For a base with n dots the gap to twice the base is base / 2^n.
    return !Number.isInteger(Math.log2(2 * base - duration));
  }
  if (tunes.some(function (tune) {
    return tune.lines.some(function (line) {
      return (line.staff || []).some(function (staff) {
        return staff.voices.some(function (voice) {
          return voice.some(unsupportedDuration);
        });
      });
    });
  })) throw new Error('Unsupported written duration');
  var score = stage.querySelector('svg');
  if (!score || !score.querySelector('path') || tunes.length !== 1 || tunes[0].warnings?.length) throw new Error('Incomplete score');
  score.setAttribute('role', 'img');
  score.setAttribute('aria-label', title);
  score.setAttribute('viewBox', '0 0 ' + parseFloat(score.getAttribute('width')) + ' ' + parseFloat(score.getAttribute('height')));
  root.appendChild(score);
  if (!generated) root.appendChild(scoreData(tunes[0]));
  return title;
}
