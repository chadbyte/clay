export { node, button } from './answer-view.js';

export function check(condition) {
  if (!condition) throw new Error('Unsupported response data');
}

export function number(value, min, max) {
  check(Number.isFinite(value) && value >= min && value <= max);
  return value;
}

export function range(label, max, value, action) {
  var input = document.createElement('input');
  input.type = 'range';
  input.min = 0;
  input.max = max;
  input.value = value;
  input.setAttribute('aria-label', label);
  input.oninput = function () { action(input.valueAsNumber); };
  return input;
}

export function plot(root, label, width, height) {
  var canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.style.maxWidth = '100%';
  canvas.style.display = 'block';
  canvas.setAttribute('aria-label', label);
  canvas.setAttribute('role', 'img');
  root.append(canvas);
  return canvas.getContext('2d');
}
