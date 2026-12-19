import { encodedValues, validateEncodedRow } from './answer-registry/fields.js';
import { node } from './answer-view.js';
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
      (channel.title !== undefined && (typeof channel.title !== 'string' || channel.title.length > 120))) throw new Error('Unsupported axis');
  return channel.title?.trim() ? channel.title : channel.field;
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
  // Vega keys tooltip and accessibility readings by title. Distinguish
  // colliding names before compilation, including in the data table.
  if (xTitle.trim().replace(/\s+/g, ' ') === yTitle.trim().replace(/\s+/g, ' ')) {
    xTitle = 'X · ' + xTitle;
    yTitle = 'Y · ' + yTitle;
  }
  var values = spec.data.values;
  if (!Array.isArray(values) || !values.length || values.length > 500) throw new Error('Invalid series');
  var categories = new Map();
  var rows = values.map(function (row) {
    validateEncodedRow(row, spec.encoding, encodedValues);
    var a = row[x.field], b = row[y.field];
    if (x.type !== 'quantitative') {
      var visible = String(a).replace(/\s+/g, ' ').trim();
      if (categories.has(visible) && categories.get(visible) !== a) throw new Error('Ambiguous category');
      categories.set(visible, a);
    }
    return { x: a, y: b };
  });
  var title = await drawChart(root, spec.title, rows, {
    mark: { type: spec.mark, color: '#5685cf', tooltip: true, clip: true },
    encoding: { x: { field: 'x', type: x.type, title: xTitle, sort: x.type === 'quantitative' ? 'ascending' : null },
      y: { field: 'y', type: 'quantitative', title: yTitle } },
  });
  if (spec.mark === 'line' || spec.mark === 'area') {
    var details = node('details'), wrap = node('div'), table = node('table');
    details.appendChild(node('summary', 'Chart data'));
    wrap.className = 'answer-table';
    table.setAttribute('aria-label', spec.title + ' data');
    var head = table.createTHead().insertRow();
    [xTitle, yTitle].forEach(function (label) {
      var cell = node('th', label);
      cell.scope = 'col';
      head.appendChild(cell);
    });
    var body = table.createTBody();
    rows.forEach(function (row) {
      var line = body.insertRow();
      line.insertCell().textContent = row.x;
      line.insertCell().textContent = row.y;
    });
    wrap.appendChild(table);
    details.appendChild(wrap);
    root.appendChild(details);
  }
  return title;
}

// Vega formats marks (including bin edges) and scale captions separately.
// Keep its usual punctuation and precision whenever the reading still
// represents the actual value. Only customise this view's locale.
function chartLocale(locale) {
  function preserve(formatter) {
    return function (value) {
      var text = formatter(value);
      if (Number.isFinite(value) && (text.length > 10 ||
          Number(text.replace(/,/g, '').replace('−', '-')) !== value)) return String(value);
      return text;
    };
  }
  return Object.assign({}, locale, {
    format: function (specifier) { return preserve(locale.format(specifier)); },
    formatSpan: function (start, end, count, specifier) {
      return preserve(locale.formatSpan(start, end, count, specifier));
    }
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
    view.locale(chartLocale(view.locale()));
    await view.initialize(root).runAsync();
    var svg = root.querySelector('svg');
    if (!svg || !svg.querySelector('.role-mark > *')) throw new Error('Chart unavailable');
    svg.setAttribute('aria-label', title);
    svg.setAttribute('viewBox', '0 0 ' + svg.getAttribute('width') + ' ' + svg.getAttribute('height'));
    svg.setAttribute('width', '100%');
    svg.removeAttribute('height');
  } finally { view.finalize(); }
  return title;
}
