import { node } from './answer-view.js';

var colours = ['#20242b', '#da5555', '#55af67', '#c69834', '#5687dc', '#b969cf', '#3ca5ac', '#dedede',
  '#858585', '#ff7777', '#80db92', '#efc763', '#84adff', '#dd97f1', '#77d5da', '#fff'];

function rgb(values) {
  if (values.length !== 3 || values.some(function (v) { return !(v >= 0 && v <= 255); })) {
    throw new Error('Invalid colour');
  }
  return 'rgb(' + values.join(',') + ')';
}

function indexed(i) {
  if (i < 16) return colours[i];
  if (i >= 232 && i < 256) return rgb(Array(3).fill(8 + (i - 232) * 10));
  var n = i - 16;
  var levels = [0, 95, 135, 175, 215, 255];
  return rgb([levels[Math.floor(n / 36)], levels[Math.floor(n / 6) % 6], levels[n % 6]]);
}

function apply(style, codes) {
  while (codes.length) {
    var code = codes.shift();
    if (code === 0) style = {};
    else if (code === 1 || code === 22) style.fontWeight = code === 1 ? 'bold' : '';
    else if (code === 4 || code === 24) style.textDecoration = code === 4 ? 'underline' : '';
    else if (code === 39) style.color = '';
    else if (code === 49) style.backgroundColor = '';
    else if (code === 38 || code === 48) {
      var mode = codes.shift();
      if (mode !== 5 && mode !== 2) throw new Error('Unknown colour mode');
      style[code === 38 ? 'color' : 'backgroundColor'] = mode === 5 ? indexed(codes.shift()) : rgb(codes.splice(0, 3));
    } else {
      var offset = code >= 90 ? 60 : 0;
      var index = code - offset;
      if (index >= 30 && index <= 37) style.color = colours[index - 30 + (offset ? 8 : 0)];
      if (index >= 40 && index <= 47) style.backgroundColor = colours[index - 40 + (offset ? 8 : 0)];
    }
  }
  return style;
}

export function render(root, source) {
  var pre = node('pre');
  pre.style.whiteSpace = 'pre';
  pre.style.fontVariantLigatures = 'none';
  pre.style.lineHeight = '1.15';
  var style = {};
  var parts = source.replace(/\\(?:x1b|u001b)(?=\[)/gi, '\x1b').replace(/\r\n/g, '\n').split(/\x1b\[([\d;]{0,64})m/);
  if (parts.length > 4097) throw new Error('Too many colour changes');
  parts.forEach(function (part, i) {
    if (i % 2) style = apply(style, part.split(';').map(Number));
    else if (part) {
      if (/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(part)) throw new Error('Unsupported control');
      var span = node('span', part);
      Object.assign(span.style, style);
      pre.appendChild(span);
    }
  });
  root.appendChild(pre);
  return parts.length > 1 ? 'ANSI art' : 'ASCII art';
}
