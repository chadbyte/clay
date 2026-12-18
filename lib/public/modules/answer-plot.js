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
      var fn = (await import('./answer-expression.js')).compile(spec.expression);
      var a = number(spec.min), b = number(spec.max);
      check(a < b);
      for (var i = 0; i <= 200; i++) {
        var value = a + (b - a) * i / 200;
        rows.push({ x: value, y: number(fn({ ...spec.parameters, x: value })) });
      }
      mark = 'line';
      encoding = { x: { field: 'x', type: 'quantitative', scale: { zero: false } }, y: y };
      break;
    case 'histogram':
      rows = list(spec.values, 500).map(function (v) { return { x: number(v) }; });
      mark = 'bar';
      encoding = { x: { bin: true, field: 'x', type: 'quantitative' }, y: { aggregate: 'count', type: 'quantitative' } };
      break;
    case 'box':
      rows = list(spec.values, 500).map(function (v) {
        tuple(v, 2);
        return { x: label(v[0]), y: number(v[1]) };
      });
      mark = 'boxplot';
      encoding = { x: x, y: y };
      break;
    case 'interval':
      rows = list(spec.values, 100).map(function (v) {
        tuple(v, 3);
        check(number(v[1]) <= number(v[2]));
        return { x: label(v[0]), y: v[1], high: v[2] };
      });
      mark = { type: 'rule', strokeWidth: 4, color: 'currentColor' };
      encoding = { x: x, y: y, y2: { field: 'high' } };
      break;
    case 'heatmap':
      rows = list(spec.values, 500).map(function (v) {
        tuple(v, 3);
        return { x: label(v[0]), y: label(v[1]), value: number(v[2]) };
      });
      mark = 'rect';
      encoding = { x: x, y: { field: 'y', type: 'nominal', title: null }, color: { field: 'value', type: 'quantitative' } };
      break;
    default: throw new Error('Unknown plot');
  }
  var chart = await import('./answer-chart.js');
  return chart.drawChart(root, spec.title, rows, { mark: mark, encoding: encoding });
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
  var title = (await import('./answer-three.js')).render(root, JSON.stringify({ title: spec.title, objects: objects }));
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
  return title;
}

async function contour(svg, spec) {
  var rows = grid(spec);
  var layout = await import('../vendor/answer-layouts.js');
  var levels = layout.contours().size([rows[0].length, rows.length]).thresholds(8)(rows.flat());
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
  svg.after(node('small', 'Darker bands indicate higher values. Levels: ' + levels.map(function (l) { return l.value; }).join(', ')));
}

function vectors(svg, spec) {
  var rows = list(spec.values, 400);
  var extent = 1;
  rows.forEach(function (v) {
    check(Array.isArray(v) && v.length === 4);
    v.forEach(number);
    extent = Math.max(extent, Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[0] + v[2]), Math.abs(v[1] + v[3]));
  });
  var k = 150 / extent;
  element(svg, 'path', { d: 'M10 170H590M300 5V335', stroke: 'currentColor', opacity: 0.35 });
  rows.forEach(function (v) {
    var len = Math.hypot(v[2], v[3]) * k, size = Math.min(6, len / 2);
    var angle = Math.atan2(-v[3], v[2]) * 180 / Math.PI;
    element(svg, 'path', { transform: 'translate(' + (300 + k * v[0]) + ' ' + (170 - k * v[1]) + ')rotate(' + angle + ')',
      d: 'M0 0H' + len + 'm-' + size + ' -' + size / 2 + 'L' + len + ' 0l-' + size + ' ' + size / 2,
      fill: 'none', stroke: '#548bdd', 'stroke-width': 2 }, v.join(', '));
  });
}

async function flow(svg, spec) {
  var layout = await import('../vendor/answer-layouts.js');
  var names = new Set();
  var links = list(spec.values, 100).map(function (v) {
    tuple(v, 3);
    check(number(v[2]) >= 0.000001);
    names.add(label(v[0])); names.add(label(v[1]));
    return { source: v[0], target: v[1], value: v[2] };
  });
  check(names.size <= 40);
  var nodes = Array.from(names, function (name) { return { name: name }; });
  layout.sankey().nodeId(function (n) { return n.name; }).nodeWidth(12).nodePadding(8)
    .extent([[8, 8], [592, 332]])({ nodes: nodes, links: links });
  var path = layout.sankeyLinkHorizontal();
  var details = node('details');
  details.append(node('summary', 'Flow values'));
  var listElement = node('ul');
  details.append(listElement);
  svg.after(details);
  links.forEach(function (link) {
    var name = link.source.name + ' → ' + link.target.name + ' · ' + link.value;
    listElement.append(node('li', name));
    check(Number.isFinite(link.width) && link.width > 0);
    element(svg, 'path', { d: path(link), stroke: '#548bdd', 'stroke-width': Math.max(1, link.width), opacity: 0.4, fill: 'none' },
      name);
  });
  nodes.forEach(function (n) {
    var left = n.x0 < 300;
    element(svg, 'rect', { x: n.x0, y: n.y0, width: 12, height: n.y1 - n.y0, fill: '#548bdd' });
    var size = nodes.length <= 10 ? 19 : 13;
    element(svg, 'text', { x: left ? n.x1 + 4 : n.x0 - 4, y: (n.y0 + n.y1) / 2 + 4,
      'text-anchor': left ? 'start' : 'end', fill: 'currentColor', 'font-size': size }, n.name).textContent = n.name.length > 18 ? n.name.slice(0, 17) + '…' : n.name;
  });
}
