import { renderAbc } from '../vendor/answer-abc.js';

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
      notes += (line.match(/[a-gA-GxzZ]/g) || []).length;
    }
  });
  if (!notes || notes > (generated ? 900 : 400)) throw new Error('Invalid score');
  var stage = document.createElement('div');
  var tunes = renderAbc(stage, source.trim(), { staffwidth: 660, foregroundColor: 'currentColor' });
  var score = stage.querySelector('svg');
  if (!score || !score.querySelector('path') || tunes.length !== 1 || tunes[0].warnings?.length) throw new Error('Incomplete score');
  score.setAttribute('role', 'img');
  score.setAttribute('aria-label', title);
  score.setAttribute('viewBox', '0 0 ' + parseFloat(score.getAttribute('width')) + ' ' + parseFloat(score.getAttribute('height')));
  root.appendChild(score);
  return title;
}
