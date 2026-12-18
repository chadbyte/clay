import { selectable } from './answer-selection.js';
import { runCalculation } from './answer-calculation.js';
import { View, expressionInterpreter } from '../vendor/answer-charts.js';

// Project onto fixed fields. No URLs, expressions, transforms or arbitrary Vega options.
function fields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(function (key) { return !allowed.includes(key); })) throw new Error('Unsupported chart option');
}
function axis(channel, types) {
  fields(channel, ['field', 'type', 'title']);
  if (!types.includes(channel.type) || typeof channel.field !== 'string' || !channel.field || channel.field.length > 80 ||
      (channel.title !== undefined && typeof channel.title !== 'string')) throw new Error('Unsupported axis');
  return (channel.title || channel.field).slice(0, 80);
}
export async function render(root, source) {
  var spec = JSON.parse(source);
  fields(spec, ['title', 'data', 'mark', 'encoding', '$schema']);
  fields(spec.data, ['values']);
  fields(spec.encoding, ['x', 'y']);
  if (!['bar', 'point', 'line', 'area'].includes(spec.mark) || typeof spec.title !== 'string' ||
      !spec.title.trim() || spec.title.length > 120) throw new Error('Unsupported chart');
  var x = spec.encoding.x, y = spec.encoding.y;
  var xTitle = axis(x, ['nominal', 'ordinal', 'quantitative']);
  var yTitle = axis(y, ['quantitative']);
  var values = spec.data.values;
  if (!Array.isArray(values) || !values.length || values.length > 500) throw new Error('Invalid series');
  var rows = values.map(function (row) {
    if (!row || typeof row !== 'object' || !Object.hasOwn(row, x.field) || !Object.hasOwn(row, y.field)) throw new Error('Missing value');
    var a = row[x.field], b = row[y.field];
    if (!Number.isFinite(b) || Math.abs(b) > 1e100 ||
        !(Number.isFinite(a) && Math.abs(a) <= 1e100 || x.type !== 'quantitative' && typeof a === 'string' && a.length <= 100)) throw new Error('Invalid value');
    return { x: a, y: b };
  });
  return drawChart(root, spec.title, rows, {
    mark: { type: spec.mark, color: '#5685cf', tooltip: true, clip: true },
    encoding: { x: { field: 'x', type: x.type, title: xTitle, sort: x.type === 'quantitative' ? 'ascending' : null },
      y: { field: 'y', type: 'quantitative', title: yTitle } },
  });
}

// Only application-owned chart builders may supply the mark and encodings.
export async function drawChart(root, title, rows, options) {
  var runtime = await runCalculation('chart', { rows:rows, options:options }, root.previewController?.signal);
  var view = new View(runtime, {
    expr: expressionInterpreter, renderer: 'svg', logLevel: 0,
    loader: { load: deny, sanitize: deny }
  });
  function deny() { return Promise.reject(new Error('External loading disabled')); }
  try {
    await view.initialize(root).runAsync();
    var svg = root.querySelector('svg');
    if (!svg || !svg.querySelector('.role-mark > *')) throw new Error('Chart unavailable');
    svg.setAttribute('aria-label', title);
    if (root.selectItem) {
      svg.setAttribute('role', 'group');
      var positions = new Map(rows.map(function (row, i) { return [row.x, i]; }));
      var handlers = new Map();
      svg.querySelectorAll('.role-mark > path, .role-mark > rect').forEach(function (mark) {
        var datum = mark.__data__?.datum;
        if (!datum || !positions.has(datum.x)) throw Error('Missing chart selection');
        var index = positions.get(datum.x);
        var label = String(datum.x);
        if (rows.some(function (row, i) { return i !== index && String(row.x) === label; })) label += ', row ' + (index + 1);
        handlers.set(mark, selectable(root, mark, index, label));
      });
      if (['bar', 'point'].includes(options.mark.type)) enhanceSmallMarks(svg, handlers, root.previewController?.signal);
    }
    svg.setAttribute('viewBox', '0 0 ' + svg.getAttribute('width') + ' ' + svg.getAttribute('height'));
    svg.setAttribute('width', '100%');
    svg.removeAttribute('height');
  } finally { view.finalize(); }
  return title;
}

function enhanceSmallMarks(svg, handlers, signal) {
  svg.querySelectorAll('path.background').forEach(function (path) { path.style.pointerEvents = 'none'; });
  var namespace = 'http://www.w3.org/2000/svg';
  var targets = [];
  function measure() {
    var matrix = svg.getScreenCTM();
    if (!matrix) return;
    var scale = Math.abs(matrix.a) || 1;
    var svgBox = svg.getBoundingClientRect();
    targets.forEach(function (target) {
      var bounds = target.mark.getBoundingClientRect();
      var left = (bounds.left - Math.max(0, 24 - bounds.width) / 2 - svgBox.left) / scale;
      var top = (bounds.top - Math.max(0, 24 - bounds.height) / 2 - svgBox.top) / scale;
      target.hit.setAttribute('x', String(left));
      target.hit.setAttribute('y', String(top));
      target.hit.setAttribute('width', String(Math.max(24, bounds.width) / scale));
      target.hit.setAttribute('height', String(Math.max(24, bounds.height) / scale));
    });
  }
  svg.querySelectorAll('.role-mark > path, .role-mark > rect').forEach(function (mark) {
    if (!handlers.has(mark)) return;
    var hit = document.createElementNS(namespace, 'rect');
    hit.dataset.hitIndex = mark.dataset.answerIndex;
    hit.setAttribute('fill', 'transparent'); hit.setAttribute('pointer-events', 'all');
    hit.setAttribute('aria-hidden', 'true'); hit.style.cursor = 'pointer';
    hit.addEventListener('click', handlers.get(mark));
    targets.push({ mark:mark, hit:hit });
    svg.insertBefore(hit, svg.firstChild);
  });
  measure();
  if (typeof ResizeObserver === 'function') {
    var observer = new ResizeObserver(measure);
    observer.observe(svg);
    if (signal) signal.addEventListener('abort', function () { observer.disconnect(); }, { once:true });
  }
}
