import { node } from './answer-view.js';
import { add, check, figure, list, name, number, slider } from './engineering-utils.js';

import { featureLayers, polygonContains, validatePolygons } from './engineering-spatial.js';

var rad = Math.PI / 180;
var earth = 6371.0088;

function mercator(p) {
  return [6378137 * p[0] * rad, 6378137 * Math.asinh(Math.tan(p[1] * rad))];
}

function measure(points, polygon) {
  var sum = 0;
  for (var i = 1; i < points.length + Number(polygon); i++) {
    var p = points[i - 1], q = points[i % points.length];
    var dx = rad * (p[0] - q[0]), dy = rad * (p[1] - q[1]);
    var a = p[1] * rad, b = q[1] * rad;
    if (polygon) sum += dx * (Math.sin(a) + Math.sin(b)) / 2;
    else sum += 2 * Math.asin(Math.sqrt(Math.min(1,
      Math.sin(dy / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(dx / 2) ** 2)));
  }
  return polygon ? Math.abs(sum) * earth * earth : sum * earth;
}

function projection(code) {
  if (code === 'EPSG:4326' || code === 'EPSG:3857') return code;
  check(typeof code === 'string');
  var match = /^EPSG:32([67])(0[1-9]|[1-5][0-9]|60)$/.exec(code);
  check(match);
  return '+proj=utm +zone=' + Number(match[2]) + (match[1] === '7' ? ' +south' : '') + ' +datum=WGS84 +units=m';
}

function checkZone(crs, point, inverse) {
  var south = crs.includes('+south');
  var centre = Number(/zone=(\d+)/.exec(crs)[1]) * 6 - 183;
  // Displayed UTM metres are rounded to centimetres. Allow the diagonal
  // half-cell error only on inverse conversion, including near the poles.
  var tolerance = inverse ? 0.008 / 110000 : 0;
  var low = south ? -80 : 0, high = south ? 0 : 84;
  var lat = number(point[1], low - tolerance, high + tolerance);
  var offset = (point[0] - centre + 540) % 360 - 180;
  check(Math.abs(offset) <= 3 + tolerance / Math.cos(lat * rad));
  if (inverse) {
    point[0] = centre + Math.max(-3, Math.min(3, offset));
    point[1] = Math.max(low, Math.min(high, lat));
  }
}

function checkGrid(pair) {
  number(pair[0], 100000, 900000);
  number(pair[1], 0, 10000000);
}

export async function gis(root, spec) {
  if (spec.geojson !== undefined) {
    check(spec.layers === undefined && (spec.crs === undefined || spec.crs === 'EPSG:4326'));
    spec.layers = featureLayers(spec.geojson);
  }
  var convert;
  if (spec.crs !== undefined || spec.outputCrs !== undefined) {
    var proj4 = (await import('../vendor/answer-projection.js')).default;
    var input = projection(spec.crs === undefined ? 'EPSG:4326' : spec.crs);
    var output = projection(spec.outputCrs === undefined ? 'EPSG:3857' : spec.outputCrs);
    var toDegrees = proj4(input, 'EPSG:4326');
    var fromDegrees = proj4('EPSG:4326', output);
    convert = function (point) {
      if (output.startsWith('+proj=utm')) checkZone(output, point);
      var result = fromDegrees.forward(point);
      if (output.startsWith('+proj=utm')) checkGrid(result);
      check(result.every(Number.isFinite));
      return result.map(function (v) {
        var digits = output === 'EPSG:4326' ? 6 : 2;
        var rounded = v.toFixed(digits);
        return Number(rounded) === 0 ? (0).toFixed(digits) : rounded;
      }).join(', ');
    };
    spec.layers = list(spec.layers, 12).map(function (layer) {
      var points = list(layer.points, 300).map(function (pair) {
        check(Array.isArray(pair) && pair.length === 2);
        if (input === 'EPSG:4326') return pair;
        if (input === 'EPSG:3857') {
          // Reject coordinates outside the map before Proj4 wraps longitude.
          var edge = Math.PI * 6378137;
          pair.forEach(function (n) { number(n, -edge, edge); });
        } else checkGrid(pair);
        var degrees = toDegrees.forward(pair);
        if (input === 'EPSG:3857') {
          // The validated edge can invert to 180.00000000000003 degrees.
          degrees[0] = Math.max(-180, Math.min(180, degrees[0]));
        } else checkZone(input, degrees, true);
        return degrees;
      });
      return Object.assign({}, layer, { points: points });
    });
  }
  var svg = figure(root, 'Web Mercator layers', 340);
  var all = [];
  list(spec.layers, 12).forEach(function (layer) {
    name(layer.name);
    check(['line', 'polygon', 'points'].includes(layer.type));
    var pts = list(layer.points, 300);
    check(pts.length >= (layer.type === 'polygon' ? 3 : layer.type === 'line' ? 2 : 1));
    if (layer.type === 'polygon' && !layer.polygons && pts.length > 3 && Array.isArray(pts[0]) && Array.isArray(pts.at(-1)) &&
        pts[0].length === 2 && pts.at(-1).length === 2 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) {
      pts.pop();
    }
    pts.forEach(function (p) {
      check(Array.isArray(p) && p.length === 2);
      number(p[0], -180, 180);
      number(p[1], -85.05112878, 85.05112878);
      all.push(mercator(p));
    });
  });
  var xs = all.map(function (p) { return p[0]; }), ys = all.map(function (p) { return p[1]; });
  var left = Math.min(...xs), bottom = Math.min(...ys);
  var dx = Math.max(...xs) - left, dy = Math.max(...ys) - bottom;
  check(dx <= Math.PI * 6378137);
  var scale = Math.min(600 / dx, 300 / dy, 1e8);
  function project(p) {
    var xy = mercator(p);
    return [320 + (xy[0] - left - dx / 2) * scale, 170 - (xy[1] - bottom - dy / 2) * scale];
  }
  root.appendChild(node('small', 'Web Mercator · approximate spherical measurements'));
  var projected = spec.layers.map(function (layer) { return layer.points.map(project); });
  var visible = [];
  var comparisons = [];
  function updateCounts() {
    comparisons.forEach(function (item) {
      item.output.hidden = !visible[item.index];
      item.output.textContent = item.counts.filter(function (count) { return visible[count.index]; })
        .map(function (count) { return count.label; }).join(' · ');
    });
  }
  spec.layers.forEach(function (layer, index) {
    visible.push(true);
    var colour = ['#548bdd', '#cd7932', '#229682', '#bc5c91'][index % 4];
    var g = add(svg, 'g', { stroke: colour, fill: colour });
    var points = projected[index];
    var label = layer.name;
    var polygons = (layer.polygons || [ [layer.points.map(function (_,i) { return i; })] ]).map(function (rings) {
      return rings.map(function (ring) { return ring.map(function (i) { return points[i]; }); });
    });
    if (layer.type === 'points') {
      points.forEach(function (p, i) {
        var dot = add(g, 'circle', { cx: p[0], cy: p[1], r: 5 });
        add(dot, 'title', {}, mercator(layer.points[i]).map(Math.round).join(', ') + ' m');
      });
    } else {
      var polygon = layer.type === 'polygon';
      var total = 0;
      if (polygon) {
        validatePolygons(polygons);
        polygons.forEach(function (rings, i) {
          var path = rings.map(function (ring) { return 'M'+ring.join('L')+'Z'; }).join('');
          add(g,'path',{d:path,'fill-rule':'evenodd','stroke-width':2,'fill-opacity':0.2});
          var indices = layer.polygons ? layer.polygons[i] : [layer.points.map(function (_,j) { return j; })];
          indices.forEach(function (ring,j) { total += (j ? -1 : 1)*measure(ring.map(function (k) { return layer.points[k]; }),true); });
        });
      } else {
        (layer.lines || [layer.points.map(function (_,i) { return i; })]).forEach(function (line) {
          add(g,'polyline',{points:line.map(function (i) { return points[i]; }).join(' '),'stroke-width':2,'fill-opacity':0});
          total += measure(line.map(function (i) { return layer.points[i]; }),false);
        });
      }
      label += ' · ' + total.toFixed(3) + (polygon ? ' km²' : ' km');
    }
    var toggle = node('input');
    toggle.type = 'checkbox';
    toggle.checked = true;
    toggle.addEventListener('change', function () {
      visible[index] = toggle.checked;
      g.setAttribute('display', toggle.checked ? 'inline' : 'none');
      updateCounts();
    });
    var wrap = node('label', label);
    wrap.prepend(toggle);
    root.appendChild(node('br'));
    root.appendChild(wrap);
    if (layer.type === 'polygon') {
      var out = node('output');
      var counts = [];
      spec.layers.forEach(function (other, i) {
        if (other.type !== 'points') return;
        var total = projected[i].filter(function (point) { return polygons.some(function (rings) { return polygonContains(rings,point); }); }).length;
        counts.push({ index:i, label:other.name + ' inside or on boundary: ' + total + '/' + projected[i].length });
      });
      if (counts.length) {
        comparisons.push({ output:out, index:index, counts:counts });
        root.appendChild(out);
      }
    }
    if (convert) {
      var coordinates = node('details');
      coordinates.append(node('summary', layer.name + ' · ' + (spec.outputCrs || 'EPSG:3857')),
        node('pre', layer.points.map(convert).join('\n')));
      root.appendChild(coordinates);
    }
  });
  updateCounts();
  return 'Map layers';
}

export function sky(root, spec, centre = 180) {
  var objects = list(spec.objects, 200);
  objects.forEach(function (obj) {
    name(obj.name);
    number(obj.ra, 0, 360);
    number(obj.dec, -90, 90);
    number(obj.mag, -30, 40);
  });
  var edges = spec.lines === undefined ? [] : list(spec.lines, 240);
  edges.forEach(function (pair) {
    check(Array.isArray(pair) && pair.length === 2 && pair.every(function (i) {
      return Number.isInteger(i) && i >= 0 && i < objects.length;
    }));
  });
  var chart = figure(root, 'Equatorial sky chart', 340);
  function draw(centre) {
    chart.replaceChildren();
    function xy(o) { return [320 - ((o.ra - centre + 540) % 360 - 180) * 5 / 3, 170 - o.dec * 5 / 3]; }
    add(chart, 'rect', { x: 20, y: 20, width: 600, height: 300, fill: '#12213a' });
    edges.forEach(function (pair) {
      var p = xy(objects[pair[0]]), q = xy(objects[pair[1]]);
      function line(a,b) { add(chart, 'line', { x1:a[0], y1:a[1], x2:b[0], y2:b[1], stroke:'#548bdd' }); }
      if (Math.abs(p[0]-q[0]) <= 300) return line(p,q);
      var left = p[0] < q[0] ? p : q, right = left === p ? q : p;
      var span = left[0] + 600 - right[0];
      if (!span) return line(p,q);
      var seam = left[1] + (right[1]-left[1]) * (left[0]-20)/span;
      line(left,[20,seam]);
      line([620,seam],right);
    });
    objects.forEach(function (o) {
      var p = xy(o);
      var dot = add(chart, 'circle', { cx: p[0], cy: p[1], r: Math.max(2, Math.min(8, 5 - o.mag / 2)), fill: '#fff' });
      add(dot, 'title', {}, o.name + ' · RA ' + o.ra + '° · Dec ' + o.dec + '°');
      if (objects.length <= 20) add(chart, 'text', { x:p[0] + (p[0] > 320 ? -10 : 10),
        y:Math.max(38, Math.min(314, p[1])), fill:'white', 'text-anchor':p[0] > 320 ? 'end' : 'start' },
        o.name.length > 16 ? o.name.slice(0,15) + '…' : o.name);
    });
    add(chart, 'text', { x: 320, y: 336, 'text-anchor': 'middle' }, 'RA ' + centre + '°');
  }
  draw(centre);
  slider(root, 'Centre RA', 0, 360, centre, draw);
  root.appendChild(node('small', name(spec.epoch) + ' · ' + name(spec.source) + ' · North up, east left'));
  if (spec.kind === 'sky' && !spec.frame) {
    var catalogue = node('details');
    catalogue.appendChild(node('summary', 'Object coordinates'));
    objects.forEach(function (o) {
      catalogue.appendChild(node('div', o.name + ' · RA ' + o.ra + '° · Dec ' + o.dec + '° · magnitude ' + o.mag));
    });
    root.appendChild(catalogue);
  }
  return 'Equatorial sky';
}
