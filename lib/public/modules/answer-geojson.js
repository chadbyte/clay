import { selectable } from './answer-selection.js';
import { node } from './answer-view.js';

function svg(tag, attrs) {
  var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.keys(attrs).forEach(function (key) { el.setAttribute(key, attrs[key]); });
  return el;
}

function check(ok) {
  if (!ok) throw new Error('Invalid geometry');
}

// Keep multipart and ring boundaries without creating a DOM node per vertex.
function describePart(type, part) {
  if (type === 'Point') return part.join(', ');
  function path(points) {
    return points.map(function (p) { return p.join(', '); }).join(' → ');
  }
  if (type === 'LineString') return path(part);
  return part.map(function (ring, i) {
    return (i ? 'Hole ' + i : 'Boundary') + ' · ' + path(ring);
  }).join(' / ');
}

export function render(root, source) {
  var data = JSON.parse(source);
  var features = data.type === 'FeatureCollection' ? data.features :
    [data.type === 'Feature' ? data : { type: 'Feature', geometry: data }];
  check(Array.isArray(features) && features.length && features.length <= 200);
  var shapes = [], values = [], layerNames = new Set();
  var layerReadings = new Map();
  var coordinates = node('details');
  coordinates.append(node('summary', 'Map coordinates'),node('p', 'Longitude, latitude and optional altitude'));
  var west = 180, east = -180, south = 90, north = -90, count = 0;
  function point(p) {
    check(++count <= 5000 && Array.isArray(p) && p.length >= 2 && p.length <= 3 && p.every(Number.isFinite) &&
      Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90);
    west = Math.min(west, p[0]); east = Math.max(east, p[0]);
    south = Math.min(south, p[1]); north = Math.max(north, p[1]);
  }
  features.forEach(function (feature, index) {
    check(feature.type === 'Feature');
    var g = feature.geometry, props = feature.properties || {};
    var layer = typeof props.layer === 'string' ? props.layer : '';
    if (typeof props.layer === 'string') {
      layer = layer.trim();
      check(layer.length >= 1 && layer.length <= 64);
      layerNames.add(layer);
    }
    var multi = g.type.startsWith('Multi');
    var type = multi ? g.type.slice(5) : g.type;
    check(['Polygon', 'LineString', 'Point'].includes(type));
    var parts = multi ? g.coordinates : [g.coordinates];
    check(Array.isArray(parts) && parts.length);
    if (type === 'Polygon' && Number.isFinite(props.value)) values.push(props.value);
    parts.forEach(function (part) {
      var rings = type === 'Polygon' ? part : [type === 'Point' ? [part] : part];
      check(Array.isArray(rings) && rings.length && shapes.length < 500);
      rings.forEach(function (ring) {
        check(Array.isArray(ring) && ring.length >= (type === 'Polygon' ? 4 : type === 'Point' ? 1 : 2));
        ring.forEach(point);
        if (type === 'Polygon') check(ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]);
      });
      shapes.push({ index: index, type: type, rings: rings, props: props, layer:layer });
    });
    var description = ['Feature ' + (index + 1)];
    if (typeof props.name === 'string' && props.name.trim()) description.push(props.name.trim().slice(0,120));
    description.push(g.type);
    parts.forEach(function (part, i) {
      description.push((multi ? 'Part ' + (i + 1) + ' · ' : '') + describePart(type, part));
    });
    if (Number.isFinite(props.value)) description.push('Value ' + props.value);
    else if (type === 'Polygon') description.push('No data');
    var reading = node('p', description.join(' · '));
    reading.style.overflowWrap = 'anywhere';
    coordinates.appendChild(reading);
    if (!layerReadings.has(layer)) layerReadings.set(layer, []);
    layerReadings.get(layer).push(reading);
  });
  check(layerNames.size + (features.some(function (feature) { return !feature.properties || typeof feature.properties.layer !== 'string'; }) ? 1 : 0) <= 12);

  var low = Math.min.apply(null, values), high = Math.max.apply(null, values);
  var map = svg('svg', { viewBox: '0 0 640 340', width: 640, role: 'img', 'aria-label': 'GeoJSON map' });
  var ratio = Math.cos((south + north) * Math.PI / 360);
  var scale = Math.min(600 / ((east - west) * ratio), 300 / (north - south), 1e12);
  function project(p) {
    return [320 + (p[0] - (west + east) / 2) * ratio * scale, 170 - (p[1] - (south + north) / 2) * scale];
  }
  var order = ['Polygon', 'LineString', 'Point'];
  shapes.sort(function (a, b) { return order.indexOf(a.type) - order.indexOf(b.type); });
  var missing = false;
  var layerElements = new Map();
  var choices = new Map();
  shapes.forEach(function (shape) {
    var value = shape.props.value;
    var noData = shape.type === 'Polygon' && values.length > 0 && !Number.isFinite(value);
    if (noData) missing = true;
    var opacity = 0.45;
    if (shape.type === 'Polygon' && high > low && Number.isFinite(value)) {
      // Halve before subtraction only when the finite endpoints overflow their span.
      var span = high - low;
      var position = Number.isFinite(span) ? (value - low) / span :
        (value / 2 - low / 2) / (high / 2 - low / 2);
      opacity = 0.18 + 0.72 * position;
    }
    var el;
    if (shape.type === 'Point') {
      var p = project(shape.rings[0][0]);
      el = svg('circle', { cx: p[0], cy: p[1], r: 6, fill: '#df7738', stroke: 'white' });
    } else {
      var polygon = shape.type === 'Polygon';
      var d = shape.rings.map(function (ring) {
        return 'M' + ring.map(project).join('L') + (polygon ? 'Z' : '');
      }).join(' ');
      el = svg('path', { d: d, stroke: '#5283c8', 'stroke-width': polygon ? 1 : 3,
        fill: noData ? '#888888' : polygon ? '#5283c8' : 'none', 'fill-opacity': opacity, 'fill-rule': 'evenodd' });
    }
    var title = svg('title', {});
    title.textContent = (typeof shape.props.name === 'string' ? shape.props.name.slice(0, 120) : shape.type) +
      (noData ? ' · No data' : Number.isFinite(value) ? ' · ' + value : '');
    el.appendChild(title);
    if (root.selectItem) {
      map.setAttribute('role', 'group');
      var name = title.textContent + ', feature ' + (shape.index + 1);
      selectable(root, el, shape.index, name);
      if (!choices.has(shape.index)) {
        var choice = node('button', name);
        choice.type = 'button';
        choice.style.minHeight = '24px';
        selectable(root, choice, shape.index, name);
        choices.set(shape.index, { button: choice, layer: shape.layer });
      }
    }
    if (layerNames.size) {
      var layerGroup = shape.layer || '';
      var groups = layerElements.get(layerGroup);
      var previousGroup = map.lastElementChild;
      if (!groups || !previousGroup || previousGroup.getAttribute('data-layer') !== layerGroup) {
        var group = svg('g', {});
        group.setAttribute('data-layer', layerGroup);
        map.appendChild(group);
        if (!groups) { groups = []; layerElements.set(layerGroup, groups); }
        groups.push(group);
      }
      groups[groups.length - 1].appendChild(el);
    } else map.appendChild(el);
  });
  root.appendChild(map);
  if (choices.size) {
    var list = node('details');
    list.append(node('summary', 'Select a map feature'));
    features.forEach(function (_, i) { list.append(choices.get(i).button); });
    root.append(list);
  }
  if (layerNames.size) {
    var controls = node('fieldset');
    controls.appendChild(node('legend', 'Map layers'));
    var layers = Array.from(layerElements.keys());
    var names = layers.map(function (layer) { return layer.replace(/\s+/g, ' ').trim(); });
    var duplicateNames = new Set(names).size !== names.length;
    layers.forEach(function (layer, index) {
      var label = node('label');
      var input = node('input');
      input.type = 'checkbox';
      input.checked = true;
      var controlName = layer ? 'Layer ' + layer : 'Ungrouped (no layer)';
      if (duplicateNames) controlName = 'Layer ' + (index + 1) + ': ' + (names[index] || 'Ungrouped (no layer)');
      input.setAttribute('aria-label', controlName);
      input.addEventListener('change', function () {
        choices.forEach(function (choice) {
          if (choice.layer === layer) choice.button.hidden = !input.checked;
        });
        layerReadings.get(layer).forEach(function (reading) { reading.hidden = !input.checked; });
        layerElements.get(layer).forEach(function (group) { group.style.display = input.checked ? '' : 'none'; });
      });
      label.append(input, document.createTextNode(' ' + controlName));
      controls.appendChild(label);
    });
    root.appendChild(controls);
  }
  if (high > low || missing) {
    var scaleLabel = high > low ? 'faint ' + low + ' to strong ' + high : 'blue ' + low;
    root.appendChild(node('small', 'Polygon values · ' + scaleLabel + (missing ? ' · Grey: No data' : '')));
  }
  root.appendChild(coordinates);
  return 'GeoJSON';
}
