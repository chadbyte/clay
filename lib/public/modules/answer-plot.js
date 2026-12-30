import { histogram } from './answer-histogram.js';
import { node } from './answer-view.js';

function check(value) {
  if (!value) throw new Error('Invalid plot');
}
function number(value) {
  check(Number.isFinite(value) && Math.abs(value) <= 1e9);
  return value;
}
function label(value) {
  check(typeof value === 'string' && value.trim() && value.length <= 64);
  return value;
}
// Repeated observations may share a category, but distinct spellings must
// not collapse into the same visible or spoken label.
function category(names, value) {
  var text = label(value);
  var visible = text.replace(/\s+/g, ' ').trim();
  check(!names.has(visible) || names.get(visible) === text);
  names.set(visible, text);
  return text;
}
function list(items, limit) {
  check(Array.isArray(items) && items.length && items.length <= limit);
  return items;
}
function tuple(row, size) {
  check(Array.isArray(row) && row.length === size);
}
function element(parent, tag, attributes, title) {
  var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.keys(attributes).forEach(function (key) { el.setAttribute(key, attributes[key]); });
  if (title) element(el, 'title', {}).textContent = title;
  parent.appendChild(el);
  return el;
}

export async function render(root, source) {
  var spec = JSON.parse(source);
  check(typeof spec.title === 'string' && spec.title.trim() && spec.title.length <= 120);
  var fields = spec.kind === 'function' ? ['expression', 'min', 'max', 'parameters'] : ['values'];
  check(Object.keys(spec).every(function (key) {
    return key === 'kind' || key === 'title' || fields.includes(key);
  }));
  if (['vector', 'sankey', 'contour'].includes(spec.kind)) {
    var svg = element(root, 'svg', { viewBox: '0 0 600 340', width: 600, role: 'img', 'aria-label': spec.title });
    if (spec.kind === 'vector') vectors(svg, spec);
    else if (spec.kind === 'contour') await contour(svg, spec);
    else await flow(svg, spec);
    return spec.title;
  }
  if (spec.kind === 'surface' || spec.kind === 'scatter3d') return scene(root, spec);
  var rows = [], mark, encoding;
  var x = { field: 'x', type: 'nominal', title: null };
  var y = { field: 'y', type: 'quantitative', title: null };
  switch (spec.kind) {
    case 'function':
      if (spec.parameters !== undefined) {
        check(spec.parameters && typeof spec.parameters === 'object' && !Array.isArray(spec.parameters));
        check(!Object.hasOwn(spec.parameters, 'pi') && !Object.hasOwn(spec.parameters, 'e'));
        check(Object.keys(spec.parameters).length <= 32);
        Object.values(spec.parameters).forEach(number);
      }
      // Send the bounded formula to the worker. Its adaptive samples can
      // exceed the message budget even when the original expression is tiny.
      var a = number(spec.min), b = number(spec.max);
      check(a < b);
      var positions = curvePositions(a, b);
      rows = { expression: spec.expression, parameters: spec.parameters, min: a, max: b };
      mark = 'line';
      encoding = { x: { field: 'x', type: 'quantitative', scale: { zero: false } }, y: y };
      break;
    case 'histogram':
      rows = histogram(list(spec.values, 500).map(number));
      mark = 'bar';
      encoding = {
        x: { field: 'x', type: 'quantitative', bin: 'binned', scale: { zero: false } },
        x2: { field: 'end' },
        y: { field: 'count', type: 'quantitative', title: 'Count of Records', axis: { tickMinStep: 1 } },
        description: { field: 'reading', type: 'nominal' }
      };
      break;
    case 'box':
      var boxLabels = new Map();
      rows = list(spec.values, 500).map(function (v) {
        tuple(v, 2);
        return { x: category(boxLabels, v[0]), y: number(v[1]) };
      });
      mark = 'boxplot';
      encoding = { x: x, y: y };
      break;
    case 'interval':
      var intervalLabels = new Set();
      rows = list(spec.values, 100).map(function (v) {
        tuple(v, 3);
        var intervalLabel = label(v[0]);
        var visibleLabel = intervalLabel.replace(/\s+/g, ' ').trim();
        check(!intervalLabels.has(visibleLabel));
        intervalLabels.add(visibleLabel);
        check(number(v[1]) <= number(v[2]));
        return { x: intervalLabel, y: v[1], high: v[2] };
      });
      // Round caps keep a zero-length interval visible as a dot.
      mark = { type: 'rule', strokeWidth: 4, strokeCap: 'round', color: 'currentColor' };
      encoding = { x: x, y: y, y2: { field: 'high' } };
      break;
    case 'heatmap':
      var cells = new Set();
      var categories = [new Map(), new Map()];
      rows = list(spec.values, 500).map(function (v) {
        tuple(v, 3);
        var pair = [label(v[0]), label(v[1])];
        pair.forEach(function (value, axis) {
          var visibleLabel = value.replace(/\s+/g, ' ').trim();
          check(!categories[axis].has(visibleLabel) || categories[axis].get(visibleLabel) === value);
          categories[axis].set(visibleLabel, value);
        });
        var key = JSON.stringify(pair);
        check(!cells.has(key));
        cells.add(key);
        return { x: v[0], y: v[1], value: number(v[2]) };
      });
      mark = 'rect';
      encoding = { x: x, y: { field: 'y', type: 'nominal', title: null }, color: { field: 'value', type: 'quantitative' } };
      break;
    default: throw new Error('Unknown plot');
  }
  var chart = await import('./answer-chart.js');
  var title = await chart.drawChart(root, spec.title, rows, { mark: mark, encoding: encoding });
  if (spec.kind === 'box') {
    // An untitled axis gives Vega's aggregate names a literal "of null".
    // Read the plotted statistics directly, keeping the quartile field names.
    root.querySelectorAll('.role-mark > [aria-label]').forEach(function (el) {
      var box = el.__data__?.datum;
      if (!box || !Object.hasOwn(box, 'mid_box_y')) return;
      el.setAttribute('aria-label', 'x: ' + box.x + '; lower_box_y: ' + box.lower_box_y +
        '; upper_box_y: ' + box.upper_box_y + '; Max of value: ' + box.max_y +
        '; Q3 of value: ' + box.upper_box_y + '; Median of value: ' + box.mid_box_y +
        '; Q1 of value: ' + box.lower_box_y + '; Min of value: ' + box.min_y);
    });
  }
  if (spec.kind === 'function') await curveReadings(root, spec, positions);
  return title;
}

// Interpolate the supplied decimals in eighths before rounding to Number.
// Reject collapsed stops before starting chart work or attaching a preview.
function curvePositions(min, max) {
  function decimal(value) {
    var parts = String(value).split('e');
    var power = Number(parts[1] || 0) - (parts[0].split('.')[1] || '').length;
    return { digits:BigInt(parts[0].replace('.', '')), power };
  }
  var left = decimal(min), right = decimal(max);
  var power = Math.min(left.power, right.power);
  var a = left.digits * 10n ** BigInt(left.power - power);
  var b = right.digits * 10n ** BigInt(right.power - power);
  var positions = [];
  for (var i = 0; i <= 8; i++) {
    var weighted = a * BigInt(8 - i) + b * BigInt(i);
    // Dividing by eight is exactly multiplying by 125 thousandths.
    var x = Number(String(weighted * 125n) + 'e' + (power - 3));
    check(!i || x > positions[i - 1]);
    check(x !== 0 || weighted === 0n);
    positions.push(x);
  }
  return positions;
}

async function curveReadings(root, spec, positions) {
  // The worker has validated and sampled the complete curve. Evaluate only
  // nine bounded readings here with the same expression implementation.
  var compile = (await import('./answer-expression.js')).compile;
  var evaluate = compile(spec.expression);
  var parameters = spec.parameters || {};
  var description = 'y = ' + spec.expression + '; x from ' + spec.min + ' to ' + spec.max;
  Object.keys(parameters).forEach(function (key) {
    description += '; ' + key + ' = ' + parameters[key];
  });
  root.querySelector('svg').setAttribute('aria-description', description);
  root.appendChild(node('p', description));
  var readings = positions.map(function (x) {
    return [x, evaluate(Object.assign({}, parameters, { x: x }))];
  });
  sampleTable(root, 'Curve readings (nine evenly spaced samples)', ['x', 'y'], readings);
}

function grid(spec) {
  var rows = list(spec.values, 30);
  var width = list(rows[0], 30).length;
  check(rows.length >= 2 && width >= 2);
  rows.forEach(function (row) {
    check(Array.isArray(row) && row.length === width);
    row.forEach(number);
  });
  return rows;
}

// Keep exact supplied samples in a compact, keyboard-accessible disclosure.
function sampleTable(root, title, headings, rows) {
  var details = node('details'), scroll = node('div'), table = node('table');
  details.append(node('summary', title), scroll);
  scroll.className = 'answer-table';
  scroll.tabIndex = 0;
  scroll.appendChild(table);
  table.setAttribute('aria-label', title);
  var header = table.createTHead().insertRow();
  headings.forEach(function (heading) {
    var cell = node('th', heading);
    cell.scope = 'col';
    header.appendChild(cell);
  });
  var body = table.createTBody();
  rows.forEach(function (values) {
    var row = body.insertRow();
    values.forEach(function (value, index) {
      var cell = node(index ? 'td' : 'th', value);
      if (!index) cell.scope = 'row';
      row.appendChild(cell);
    });
  });
  root.appendChild(details);
}

function gridTable(root, rows, surface) {
  var headings = [surface ? 'Z / X' : 'Row / Column'].concat(rows[0].map(function (_, index) {
    return (surface ? 'X ' : 'Column ') + index;
  }));
  sampleTable(root, surface ? 'Surface heights (Y)' : 'Contour samples', headings, rows.map(function (row, index) {
    return [(surface ? 'Z ' : 'Row ') + index].concat(row);
  }));
}

async function scene(root, spec) {
  var objects = [];
  if (spec.kind === 'scatter3d') {
    list(spec.values, 24).forEach(function (point) {
      check(Array.isArray(point) && point.length === 3);
      objects.push({ type: 'sphere', position: point, size: [0.15, 0.15, 0.15] });
    });
  } else {
    var rows = grid(spec), triangles = [];
    function point(x, z) { return [x, rows[z][x], z]; }
    for (var z = 1; z < rows.length; z++) {
      for (var x = 1; x < rows[0].length; x++) {
        var a = point(x - 1, z - 1), b = point(x, z - 1), c = point(x, z), d = point(x - 1, z);
        triangles.push(a.concat(d, c), a.concat(c, b));
      }
    }
    objects.push({ type: 'mesh', triangles: triangles });
  }
  var title = (await import('./answer-three.js')).render(root, JSON.stringify({ title: spec.title, objects: objects }), { hasSampleTable: true });
  var description = node('small');
  if (spec.kind === 'scatter3d') {
    description.textContent = objects.length + ' points · ' + ['X','Y','Z'].map(function (axis,i) {
      var values = objects.map(function (item) { return item.position[i]; });
      return axis + ' ' + Math.min.apply(null,values) + ' to ' + Math.max.apply(null,values);
    }).join(' · ');
  } else {
    var heights = rows.flat();
    description.textContent = rows.length + ' × ' + rows[0].length + ' · Height ' +
      Math.min.apply(null,heights) + ' to ' + Math.max.apply(null,heights);
  }
  root.append(description);
  if (spec.kind === 'scatter3d') {
    sampleTable(root, '3D point coordinates', ['Point', 'X', 'Y', 'Z'], spec.values.map(function (point, index) {
      return [index + 1].concat(point);
    }));
  } else gridTable(root, rows, true);
  return title;
}

async function contour(svg, spec) {
  var rows = grid(spec);
  var layout = await import('../vendor/answer-layouts.js');
  var values = rows.flat();
  if (values.every(function (value) { return value === values[0]; })) {
    var label = 'Uniform value: ' + values[0];
    element(svg, 'rect', { x:20, y:10, width:510, height:320, fill:'#548bdd', 'fill-opacity':0.15 }, label);
    svg.after(node('small', label));
    gridTable(svg.parentNode, rows, false);
    return;
  }
  var contouring = layout.contours().size([rows[0].length, rows.length]);
  var low = Math.min(...values), high = Math.max(...values);
  // Keep D3's conventional tick spacing on ordinary grids. At the
  // precision limit use actual sample bands without interpolation.
  var span = high - low;
  var precision = Math.max(Number.MIN_VALUE, Number.EPSILON * Math.max(Math.abs(low), Math.abs(high)));
  var levels = span <= Math.max(1e-305, 32 * precision) ? [] : contouring.thresholds(8)(values);
  if (levels.length < 2 || levels.some(function (level, i) {
    return !Number.isFinite(level.value) || (i && level.value <= levels[i - 1].value);
  })) {
    var thresholds = Array.from(new Set(values)).sort(function (a,b) { return a-b; });
    if (thresholds.length > 8) {
      thresholds = Array.from({length:8}, function (_, i) {
        return thresholds[Math.round(i * (thresholds.length - 1) / 7)];
      });
    }
    levels = contouring.smooth(false).thresholds(thresholds)(values);
  }
  check(levels.length);
  levels.forEach(function (level) {
    var d = '';
    level.coordinates.forEach(function (polygon) {
      polygon.forEach(function (ring) {
        d += 'M' + ring.map(function (p) {
          return [20 + p[0] * 510 / rows[0].length, 10 + p[1] * 320 / rows.length];
        }).join('L') + 'Z';
      });
    });
    element(svg, 'path', { d: d, fill: '#548bdd', 'fill-opacity': 0.15, stroke: 'currentColor', 'stroke-opacity': 0.35, 'fill-rule': 'evenodd' }, String(level.value));
  });
  svg.after(node('small', 'Stronger blue indicates higher values. Levels: ' + levels.map(function (l) { return l.value; }).join(', ')));
  gridTable(svg.parentNode, rows, false);
}

function vectors(svg, spec) {
  var rows = list(spec.values, 400);
  var extent = 0;
  rows.forEach(function (v) {
    check(Array.isArray(v) && v.length === 4);
    v.forEach(number);
    extent = Math.max(extent, Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[0] + v[2]), Math.abs(v[1] + v[3]));
  });
  var details = node('details'), scroll = node('div'), table = node('table');
  details.append(node('summary', 'Vector values'), scroll);
  scroll.className = 'answer-table';
  scroll.tabIndex = 0;
  scroll.appendChild(table);
  table.setAttribute('aria-label', 'Vector values');
  var header = table.createTHead().insertRow();
  ['Start X', 'Start Y', 'Change in X', 'Change in Y'].forEach(function (name) {
    var th = node('th', name);
    th.scope = 'col';
    header.appendChild(th);
  });
  var body = table.createTBody();
  svg.after(details);
  // Divide first so subnormal extents cannot overflow a scale factor.
  function scale(value) { return extent ? value / extent * 150 : 0; }
  element(svg, 'path', { d: 'M10 170H590M300 5V335', stroke: 'currentColor', opacity: 0.35 });
  rows.forEach(function (v) {
    var row = body.insertRow();
    v.forEach(function (value) { row.insertCell().textContent = value; });
    var len = Math.hypot(scale(v[2]), scale(v[3])), size = Math.min(6, len / 2);
    var angle = Math.atan2(-v[3], v[2]) * 180 / Math.PI;
    element(svg, 'path', { transform: 'translate(' + (300 + scale(v[0])) + ' ' + (170 - scale(v[1])) + ')rotate(' + angle + ')',
      d: 'M0 0H' + len + 'm-' + size + ' -' + size / 2 + 'L' + len + ' 0l-' + size + ' ' + size / 2,
      fill: 'none', stroke: '#548bdd', 'stroke-width': 2 }, v.join(', '));
  });
}

async function flow(svg, spec) {
  var layout = await import('../vendor/answer-layouts.js');
  var names = new Set();
  var categories = new Map();
  var links = list(spec.values, 100).map(function (v) {
    tuple(v, 3);
    check(number(v[2]) >= 0.000001);
    names.add(category(categories, v[0]));
    names.add(category(categories, v[1]));
    return { source: v[0], target: v[1], value: v[2] };
  });
  check(names.size <= 40);
  var nodes = Array.from(names, function (name) { return { name: name }; });
  // Measure the graph first so even a column of tiny flows reserves
  // a complete text line per node. Keep link widths proportional.
  var size = nodes.length <= 10 ? 19 : 16;
  var padding = size + 8;
  var arrange = layout.sankey().nodeId(function (n) { return n.name; }).nodeWidth(12).nodePadding(padding);
  var graph = { nodes, links };
  arrange.extent([[8,20],[592,20+nodes.length*padding]])(graph);
  var columns = new Map();
  nodes.forEach(function (n) { columns.set(n.x0,(columns.get(n.x0)||0)+1); });
  var height = Math.max(340,40+Math.max(...columns.values())*(padding+4));
  var width = Math.max(600,28+82*(columns.size-1));
  arrange.extent([[8,20],[width-8,height-20]])(graph);
  svg.setAttribute('viewBox','0 0 '+width+' '+height);
  svg.setAttribute('width',width);
  var viewport = node('div');
  viewport.style.overflowX = 'auto';
  viewport.style.maxWidth = '100%';
  svg.before(viewport);
  viewport.append(svg);
  svg.style.minWidth = Math.ceil(width*0.75)+'px';
  var room = (width-28)/(columns.size-1)/2-10;
  var metrics = document.createElement('canvas').getContext('2d');
  metrics.font = size+'px sans-serif';
  var numbered = nodes.some(function (n) {
    return n.name.length > 18 || metrics.measureText(n.name).width > room;
  });
  nodes.forEach(function (n,index) {
    n.reading = numbered ? (index+1)+'. '+n.name : n.name;
    n.caption = n.reading.trim().replace(/\s+/g,' ');
    if (numbered && metrics.measureText(n.caption).width > room) n.caption = String(index+1);
  });
  var path = layout.sankeyLinkHorizontal();
  var details = node('details');
  details.append(node('summary', 'Flow values'));
  var listElement = node('ul');
  details.append(listElement);
  viewport.after(details);
  links.forEach(function (link) {
    var name = link.source.reading + ' → ' + link.target.reading + ' · ' + link.value;
    if (link.source.name.includes('→') || link.target.name.includes('→')) {
      name = 'Source ' + JSON.stringify(link.source.reading) + ', destination ' + JSON.stringify(link.target.reading) + ' · ' + link.value;
    }
    listElement.append(node('li', name));
    check(Number.isFinite(link.width) && link.width > 0);
    element(svg, 'path', { d: path(link), stroke: '#548bdd', 'stroke-width': link.width, opacity: 0.4, fill: 'none' },
      name);
  });
  nodes.forEach(function (n) {
    var left = n.x0 < width/2;
    element(svg, 'rect', { x: n.x0, y: n.y0, width: 12, height: n.y1 - n.y0, fill: '#548bdd' });
    element(svg, 'text', { x: left ? n.x1 + 4 : n.x0 - 4, y: (n.y0 + n.y1) / 2 + 4,
      'text-anchor': left ? 'start' : 'end', fill: 'currentColor', 'font-size': size, 'font-family':'sans-serif' }, n.reading).appendChild(document.createTextNode(n.caption));
  });
}
