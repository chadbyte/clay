import { preciseArea, mapOrdinate } from './engineering-area.js';
import { ticks } from './answer-binary.js';
import { withinSpan } from './answer-registry/map-span.js';
import { node } from './answer-view.js';
import { add, check, figure, list, name, number, slider } from './engineering-utils.js';

import { featureLayers, polygonContains, validatePolygons } from './engineering-spatial.js';

var rad = Math.PI / 180;
var earth = 6371.0088;

function mercator(p) {
  var y = Math.abs(p[1]) < 1e-7 ? p[1] * (6378137 * rad) : 6378137 * Math.asinh(Math.tan(p[1] * rad));
  return [p[0] * (6378137 * rad), y];
}

function measure(points) {
  var sum = 0;
  for (var i = 1; i < points.length; i++) {
    var p = points[i - 1], q = points[i % points.length];
    var dx = rad * (p[0] - q[0]), dy = rad * (p[1] - q[1]);
    var a = p[1] * rad, b = q[1] * rad;
    var longitudeScale = Math.sqrt(Math.cos(a) * Math.cos(b));
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 1e-8) {
      // The linear limit is accurate to machine precision here. Scale
      // degrees before conversion so even subnormal deltas survive.
      sum += Math.hypot((p[1] - q[1]) * (earth * rad),
        (p[0] - q[0]) * (longitudeScale * earth * rad));
    } else {
      var chord = Math.hypot(Math.sin(dy / 2), longitudeScale * Math.sin(dx / 2));
      sum += earth * 2 * Math.asin(Math.min(1, chord));
    }
  }
  return sum;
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
  // A full-turn offset can round a point just outside the zone onto its edge.
  if (!inverse) {
    var longitude = point[0];
    if (longitude === -180 && centre === 177) longitude = 180;
    if (longitude === 180 && centre === -177) longitude = -180;
    check(longitude >= centre - 3 && longitude <= centre + 3);
    return;
  }
  var longitudeInZone = point[0];
  if (longitudeInZone - centre > 180) longitudeInZone -= 360;
  if (longitudeInZone - centre < -180) longitudeInZone += 360;
  var offset = longitudeInZone - centre;
  check(Math.abs(offset) <= 3 + tolerance / Math.cos(lat * rad));
  point[0] = Math.max(centre - 3, Math.min(centre + 3, longitudeInZone));
  point[1] = Math.max(low, Math.min(high, lat));
}

function checkGrid(pair) {
  number(pair[0], 100000, 900000);
  number(pair[1], 0, 10000000);
}

function geographicReadings(layer, convert) {
  var pairs = layer.points.map(function (point) { return convert ? convert(point) : point.join(', '); });
  function section(label, indices) {
    return label + '\n' + indices.map(function (i) { return pairs[i]; }).join('\n');
  }
  if (layer.lines?.length > 1) {
    return layer.lines.map(function (line,i) { return section('Line ' + (i+1),line); }).join('\n\n');
  }
  if (layer.polygons) {
    return layer.polygons.map(function (polygon,i) {
      return polygon.map(function (ring,j) {
        return section('Polygon ' + (i+1) + (j ? ' · Hole ' + j : ' · Outer ring'),ring);
      }).join('\n\n');
    }).join('\n\n');
  }
  return pairs.join('\n');
}

export async function gis(root, spec) {
  if (spec.geojson !== undefined) {
    check(spec.layers === undefined && (spec.crs === undefined || spec.crs === 'EPSG:4326'));
    spec.layers = featureLayers(spec.geojson);
  } else {
    // Only the GeoJSON parser may create multipart indices.
    list(spec.layers, 12).forEach(function (layer) {
      check(!Object.hasOwn(layer, 'lines') && !Object.hasOwn(layer, 'polygons'));
    });
  }
  check(withinSpan(spec, 180));
  var convert;
  if (spec.crs !== undefined || spec.outputCrs !== undefined) {
    var proj4 = (await import('../vendor/answer-projection.js')).default;
    var input = projection(spec.crs === undefined ? 'EPSG:4326' : spec.crs);
    var output = projection(spec.outputCrs === undefined ? 'EPSG:3857' : spec.outputCrs);
    var toDegrees = proj4(input, 'EPSG:4326');
    var fromDegrees = proj4('EPSG:4326', output);
    var positions = new Map(), readingsByPoint = new Map();
    var inverse = new Map(), forward = new Map();
    // For nearby UTM points the grid scale and spherical approximation
    // differ by less than one percent within the nominal zone. Refuse
    // conversions whose rounding error overwhelms the actual separation.
    var inputGrid = [], outputGrid = [];
    function checkSeparation(grid, pair, point, web) {
      for (var other of grid) {
        var dx = pair[0]-other.pair[0], dy = pair[1]-other.pair[1];
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) continue;
        var metres = Math.hypot(dx,dy);
        // Mercator grid distances use the local latitude scale and
        // a different reference radius from the measurement sphere.
        if (web) metres *= Math.cos((point[1]+other.point[1])*rad/2) * (earth*1000/6378137);
        var estimate = measure([point,other.point])*1000;
        check(Math.abs(estimate-metres) <= metres*0.01);
      }
      grid.push({pair,point});
    }
    // Never let two different locations acquire the same converted pair.
    function distinct(seen, source, result) {
      var key = result.join(','), original = source.join(',');
      check(!seen.has(key) || seen.get(key) === original);
      seen.set(key, original);
      return result;
    }
    var recordPosition = function (point) {
      if (output.startsWith('+proj=utm')) checkZone(output, point);
      var result = output === 'EPSG:3857' ? mercator(point) : fromDegrees.forward(point);
      distinct(forward, point, result);
      if (output === 'EPSG:3857') checkSeparation(outputGrid,result,point,true);
      if (output.startsWith('+proj=utm')) {
        checkGrid(result);
        checkSeparation(outputGrid,result,point);
      }
      check(result.every(Number.isFinite));
      var reading = result.map(function (v) {
        var digits = output === 'EPSG:4326' ? 6 : 2;
        var rounded = v.toFixed(digits);
        return Number(rounded) === 0 ? (0).toFixed(digits) : rounded;
      }).join(', ');
      var exact = result.join(', ');
      if (!positions.has(reading)) positions.set(reading, exact);
      else if (positions.get(reading) !== exact) positions.set(reading, null);
      readingsByPoint.set(point, { reading:reading, exact:exact });
    };
    // Keep the usual precision unless it merges distinct positions on this map.
    convert = function (point) {
      var entry = readingsByPoint.get(point);
      return positions.get(entry.reading) === null ? entry.exact : entry.reading;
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
        var degrees = input === 'EPSG:3857' ?
          [pair[0] / (6378137 * rad), Math.atan(Math.sinh(pair[1] / 6378137)) / rad] :
          toDegrees.forward(pair);
        if (input === 'EPSG:3857') {
          // The validated edge can invert to 180.00000000000003 degrees.
          degrees[0] = Math.max(-180, Math.min(180, degrees[0]));
          checkSeparation(inputGrid,pair,degrees,true);
        } else {
          checkZone(input, degrees, true);
          checkSeparation(inputGrid,pair,degrees);
        }
        return distinct(inverse, pair, degrees);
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
      if (convert) recordPosition(p);
      all.push(mercator(p));
    });
  });
  var xs = all.map(function (p) { return p[0]; }), ys = all.map(function (p) { return p[1]; });
  var left = Math.min(...xs), bottom = Math.min(...ys);
  var dx = Math.max(...xs) - left, dy = Math.max(...ys) - bottom;
  var scale = Math.min(600 / dx, 300 / dy, 1e8);
  function project(p) {
    var xy = mercator(p);
    return [320 + (xy[0] - left - dx / 2) * scale, 170 - (xy[1] - bottom - dy / 2) * scale];
  }
  root.appendChild(node('small', 'Web Mercator · approximate spherical measurements'));
  // Screen rounding and viewport changes must never affect containment.
  var ordinates = new Map();
  function local(point) {
    if (!ordinates.has(point[1])) ordinates.set(point[1],mapOrdinate(point[1]));
    return [ticks(point[0]),ordinates.get(point[1])];
  }
  var projected = spec.layers.map(function (layer) { return layer.points.map(project); });
  var visible = [];
  var comparisons = [];
  var layerControls = [], coordinateSummaries = [];
  var coordinateLabel = convert ? (spec.outputCrs || 'EPSG:3857') : 'EPSG:4326 · Longitude, latitude';
  function updateCounts() {
    comparisons.forEach(function (item) {
      item.output.hidden = !visible[item.index];
      item.output.textContent = item.counts.filter(function (count) { return visible[count.index]; })
        .map(function (count) { return layerNames[count.index] + ' inside or on boundary: ' + count.total + '/' + count.size; }).join(' · ');
    });
  }
  var layerNames = spec.layers.map(function (layer) { return layer.name.replace(/\s+/g, ' ').trim(); });
  if (new Set(layerNames).size !== layerNames.length) {
    layerNames = layerNames.map(function (label, index) { return 'Layer ' + (index + 1) + ': ' + label; });
  }
  spec.layers.forEach(function (layer, index) {
    visible.push(true);
    var colour = ['#548bdd', '#cd7932', '#229682', '#bc5c91'][index % 4];
    var g = add(svg, 'g', { stroke: colour, fill: colour });
    var points = projected[index];
    var label = layerNames[index];
    var parts = layer.polygons || [[layer.points.map(function (_,i) { return i; })]];
    var polygons = parts.map(function (rings) {
      return rings.map(function (ring) { return ring.map(function (i) { return points[i]; }); });
    });
    var geometry;
    if (layer.type === 'points') {
      points.forEach(function (p, i) {
        var dot = add(g, 'circle', { cx: p[0], cy: p[1], r: 5 });
        add(dot, 'title', {}, mercator(layer.points[i]).map(Math.round).join(', ') + ' m');
      });
    } else {
      var polygon = layer.type === 'polygon';
      var total = 0;
      if (polygon) {
        geometry = parts.map(function (rings) {
          return rings.map(function (ring) { return ring.map(function (k) { return local(layer.points[k]); }); });
        });
        validatePolygons(geometry);
        polygons.forEach(function (rings, i) {
          var path = rings.map(function (ring) { return 'M'+ring.join('L')+'Z'; }).join('');
          add(g,'path',{d:path,'fill-rule':'evenodd','stroke-width':2,'fill-opacity':0.2});
          var coordinates = parts[i].map(function (ring) {
            return ring.map(function (k) { return layer.points[k]; });
          });
          var area = preciseArea(coordinates[0],coordinates.slice(1));
          check(area > 0);
          total += area;
        });
      } else {
        (layer.lines || [layer.points.map(function (_,i) { return i; })]).forEach(function (line) {
          add(g,'polyline',{points:line.map(function (i) { return points[i]; }).join(' '),'stroke-width':2,'fill-opacity':0});
          total += measure(line.map(function (i) { return layer.points[i]; }));
        });
      }
      var reading = total > 0 && total < 0.001 ? String(Number(total.toPrecision(6))) : total.toFixed(3);
      label += ' · ' + reading + (polygon ? ' km²' : ' km');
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
    layerControls.push({ wrap:wrap, label:label });
    wrap.prepend(toggle);
    root.appendChild(node('br'));
    root.appendChild(wrap);
    if (layer.type === 'polygon') {
      var out = node('output');
      var counts = [];
      spec.layers.forEach(function (other, i) {
        if (other.type !== 'points') return;
        var total = other.points.filter(function (point) {
          var location = local(point);
          return geometry.some(function (rings) { return polygonContains(rings,location); });
        }).length;
        counts.push({ index:i, total:total, size:projected[i].length });
      });
      if (counts.length) {
        comparisons.push({ output:out, index:index, counts:counts });
        root.appendChild(out);
      }
    }
    var coordinates = node('details');
    var summary = node('summary', layerNames[index] + ' · ' + coordinateLabel);
    coordinateSummaries[index] = summary;
    var readings = geographicReadings(layer, convert);
    coordinates.append(summary, node('pre', readings));
    root.appendChild(coordinates);
  });
  // Measurements are part of the control name and can imitate a literal layer name.
  if (new Set(layerControls.map(function (item) { return item.label; })).size !== layerControls.length) {
    layerNames = layerNames.map(function (name, index) { return 'Layer ' + (index + 1) + ': ' + name; });
    layerControls.forEach(function (item, index) {
      item.wrap.lastChild.textContent = 'Layer ' + (index + 1) + ': ' + item.label;
      coordinateSummaries[index].textContent = layerNames[index] + ' · ' + coordinateLabel;
    });
  }
  updateCounts();
  return 'Map layers';
}

export function skyLabels(objects) {
  var labels = objects.map(function (o) { return o.name.trim().replace(/\s+/g, ' '); });
  var numbered = new Set(labels).size !== labels.length ||
    labels.some(function (label) { return Array.from(label).length > 16; });
  return objects.map(function (o, i) { return numbered ? (i + 1) + ': ' + o.name : o.name; });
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
  var labels = skyLabels(objects);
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
    objects.forEach(function (o, i) {
      var p = xy(o);
      var letters = Array.from(labels[i].trim().replace(/\s+/g, ' '));
      var dot = add(chart, 'circle', { cx: p[0], cy: p[1], r: Math.max(2, Math.min(8, 5 - o.mag / 2)), fill: '#fff' });
      add(dot, 'title', {}, labels[i] + ' · RA ' + o.ra + '° · Dec ' + o.dec + '°');
      if (objects.length <= 20) add(chart, 'text', { x:p[0] + (p[0] > 320 ? -10 : 10),
        y:Math.max(38, Math.min(314, p[1])), fill:'white', 'text-anchor':p[0] > 320 ? 'end' : 'start' },
        letters.length > 16 ? letters.slice(0,15).join('') + '…' : letters.join(''));
    });
    add(chart, 'text', { x: 320, y: 336, 'text-anchor': 'middle' }, 'RA ' + centre + '°');
  }
  draw(centre);
  if (edges.length) {
    var connections = node('details'), entries = node('ul');
    connections.append(node('summary', 'Sky connections'), entries);
    edges.forEach(function (pair) {
      var endpoints = pair.map(function (index) {
        var object = objects[index];
        return (index + 1) + ': ' + object.name + ' (RA ' + object.ra + '°, Dec ' + object.dec + '°)';
      });
      entries.appendChild(node('li', endpoints.join(' ↔ ')));
    });
    root.appendChild(connections);
  }
  slider(root, 'Centre RA', 0, 360, centre, draw);
  root.appendChild(node('small', name(spec.epoch) + ' · ' + name(spec.source) + ' · North up, east left'));
  if (spec.kind === 'sky' && !spec.frame) {
    var catalogue = node('details');
    catalogue.appendChild(node('summary', 'Object coordinates'));
    objects.forEach(function (o, i) {
      catalogue.appendChild(node('div', labels[i] + ' · RA ' + o.ra + '° · Dec ' + o.dec + '° · magnitude ' + o.mag));
    });
    root.appendChild(catalogue);
  }
  return 'Equatorial sky';
}
