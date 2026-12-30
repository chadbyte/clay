import { encodedValues, validateEncodedRow } from './answer-registry/fields.js';
import { selectable } from './answer-selection.js';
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
  var numberCategories = false;
  var rows = values.map(function (row) {
    validateEncodedRow(row, spec.encoding, encodedValues);
    var a = row[x.field], b = row[y.field];
    if (x.type !== 'quantitative') {
      var visible = String(a).replace(/\s+/g, ' ').trim();
      if (categories.has(visible)) {
        if (root.selectItem) numberCategories = true;
        else if (categories.get(visible) !== a) throw new Error('Ambiguous category');
      }
      categories.set(visible, a);
    }
    return { x: a, y: b };
  });
  // Prefix every row when linked categories collide, including literal
  // labels resembling generated names. Original row order keeps selection
  // indices stable and gives repeated observations separate chart positions.
  if (numberCategories) rows.forEach(function (row, index) {
    row.x = 'Category ' + (index + 1) + ': ' + String(row.x).replace(/\s+/g, ' ').trim();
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
    if (root.selectItem) {
      svg.setAttribute('role', 'group');
      var positions = new Map(rows.map(function (row, i) { return [row.x, i]; }));
      var labels = rows.map(function (row) { return String(row.x).trim().replace(/\s+/g, ' '); });
      var numberAll = new Set(labels).size !== labels.length || labels.includes('');
      var handlers = new Map();
      svg.querySelectorAll('.role-mark > path, .role-mark > rect').forEach(function (mark) {
        var datum = mark.__data__?.datum;
        if (!datum || !positions.has(datum.x)) throw Error('Missing chart selection');
        var index = positions.get(datum.x);
        var label = labels[index];
        if (numberAll) label = 'row ' + (index + 1) + ', ' + label;
        var reading = mark.getAttribute('aria-label') || 'X ' + rows[index].x + ', Y ' + rows[index].y;
        handlers.set(mark, selectable(root, mark, index, label));
        mark.setAttribute('aria-description', reading);
      });
      if (['bar', 'point'].includes(options.mark.type)) enhanceSmallMarks(svg, handlers, root, rows);
    }
    svg.setAttribute('viewBox', '0 0 ' + svg.getAttribute('width') + ' ' + svg.getAttribute('height'));
    svg.setAttribute('width', '100%');
    svg.removeAttribute('height');
  } finally { view.finalize(); }
  return title;
}

function enhanceSmallMarks(svg, handlers, root, rows) {
  var signal = root.previewController?.signal;
  var choices, signature = '';
  function alternatives(indices) {
    var ordered = Array.from(indices).sort(function (a, b) { return a - b; });
    var next = ordered.join(',');
    if (next === signature) return;
    signature = next;
    if (!choices) {
      choices = document.createElement('details');
      var summary = document.createElement('summary');
      summary.textContent = 'Select overlapping data';
      choices.appendChild(summary);
      root.appendChild(choices);
    }
    choices.hidden = !ordered.length;
    while (choices.children.length > 1) choices.lastElementChild.remove();
    ordered.forEach(function (index) {
      var row = rows[index];
      var label = 'row ' + (index + 1) + ', X ' + row.x + ', Y ' + row.y;
      var control = document.createElement('button');
      control.type = 'button';
      control.textContent = label;
      control.style.cssText = 'display:block;min-height:44px;width:100%;text-align:left;white-space:normal';
      selectable(root, control, index, label);
      var mark = targets.find(function (target) { return Number(target.mark.dataset.answerIndex) === index; }).mark;
      control.setAttribute('aria-pressed', mark.getAttribute('aria-pressed'));
      choices.appendChild(control);
    });
  }
  svg.querySelectorAll('path.background').forEach(function (path) { path.style.pointerEvents = 'none'; });
  var namespace = 'http://www.w3.org/2000/svg';
  var targets = [];
  function measure() {
    var matrix = svg.getScreenCTM();
    if (!matrix) return;
    var scale = Math.abs(matrix.a) || 1;
    var svgBox = svg.getBoundingClientRect();
    var boxes = [];
    targets.forEach(function (target) {
      var bounds = target.mark.getBoundingClientRect();
      var left = (bounds.left - Math.max(0, 24 - bounds.width) / 2 - svgBox.left) / scale;
      var top = (bounds.top - Math.max(0, 24 - bounds.height) / 2 - svgBox.top) / scale;
      target.hit.setAttribute('x', String(left));
      target.hit.setAttribute('y', String(top));
      target.hit.setAttribute('width', String(Math.max(24, bounds.width) / scale));
      target.hit.setAttribute('height', String(Math.max(24, bounds.height) / scale));
      boxes.push({index:Number(target.mark.dataset.answerIndex), left:left, top:top,
        right:left + Math.max(24, bounds.width) / scale, bottom:top + Math.max(24, bounds.height) / scale});
    });
    // A dense plot cannot give every nearby mark an unambiguous touch target.
    // Offer only the overlapping rows as independent, full-width controls.
    boxes.sort(function (a, b) { return a.left - b.left; });
    var overlaps = new Set();
    boxes.forEach(function (box, i) {
      for (var j = i + 1; j < boxes.length && boxes[j].left < box.right; j++) {
        var other = boxes[j];
        if (box.top < other.bottom && other.top < box.bottom) {
          overlaps.add(box.index);
          overlaps.add(other.index);
        }
      }
    });
    alternatives(overlaps);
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
