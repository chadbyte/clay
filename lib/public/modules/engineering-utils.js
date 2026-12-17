import { node } from './answer-view.js';

export function check(condition) {
  if (!condition) throw new Error('Invalid engineering data');
}

export function list(items, max) {
  check(Array.isArray(items) && items.length && items.length <= max);
  return items;
}

export function name(value) {
  check(typeof value === 'string' && value.trim() && value.length <= 60);
  return value;
}

export function number(value, min, max) {
  check(Number.isFinite(value) && value >= min && value <= max);
  return value;
}

export function add(parent, tag, attrs, text) {
  var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.keys(attrs).forEach(function (key) { el.setAttribute(key, attrs[key]); });
  if (text !== undefined) el.textContent = text;
  parent.appendChild(el);
  return el;
}

export function figure(root, title, height) {
  return add(root, 'svg', { viewBox: '0 0 640 ' + height, width: 640, role: 'img',
    'aria-label': title, fill: 'currentColor', 'font-size': 16 });
}

export function slider(root, label, min, max, initial, draw) {
  var wrap = node('label', label + ' ');
  var input = node('input');
  input.type = 'range';
  input.min = min;
  input.max = max;
  input.value = initial;
  input.addEventListener('input', function () { draw(input.valueAsNumber); });
  wrap.appendChild(input);
  root.appendChild(wrap);
  return input;
}
