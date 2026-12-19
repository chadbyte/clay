import { BoxGeometry, SphereGeometry, CylinderGeometry, Mesh, Vector3 } from '../vendor/answer-three.js';
import { node } from './answer-view.js';
import { add, figure, slider } from './engineering-utils.js';

function decimal(value) {
  var parts = String(value).split('e');
  var places = (parts[0].split('.')[1] || '').length - Number(parts[1] || 0);
  var digits = BigInt(parts[0].replace('.', ''));
  return { places: places, scaled: function (scale) {
    return digits * 10n ** BigInt(scale - places);
  } };
}

// Add the integer height's half-offset in decimal before rounding once.
// A tolerance at the cut would also admit genuinely exterior slices.
function verticalBounds(centre, height) {
  var position = decimal(centre);
  var scale = Math.max(1, position.places);
  var middle = position.scaled(scale);
  var half = BigInt(height) * 10n ** BigInt(scale) / 2n;
  return [Number(String(middle - half) + 'e-' + scale), Number(String(middle + half) + 'e-' + scale)];
}

// The slider has 10,000 steps. Weight both decimal endpoints before
// converting back to the same numeric height used by direct entry.
function sliderHeight(min, max, percent) {
  var low = decimal(min);
  var high = decimal(max);
  var scale = Math.max(0, low.places, high.places);
  var step = BigInt(Math.round(percent * 100));
  var sum = low.scaled(scale) * (10000n - step) + high.scaled(scale) * step;
  return Number(String(sum) + 'e-' + (scale + 4));
}

// Intersect the same tessellated primitives used in the 3D view
// with a horizontal plane. Use model coordinates, independent of view rotation.
function surface(part) {
  var geometry = part.type === 'box' ? new BoxGeometry() :
    part.type === 'sphere' ? new SphereGeometry(0.5, 16, 10) : new CylinderGeometry(0.5, 0.5, 1, 20);
  var object = new Mesh(geometry, null);
  object.position.fromArray(part.position || [0, 0, 0]);
  object.scale.fromArray(part.size);
  object.rotation.set.apply(object.rotation, part.rotation || [0, 0, 0]);
  object.updateMatrix();
  var matrix = object.matrix.elements;
  var faces = matrix[1] === 0 && matrix[9] === 0 && matrix[5] === part.size[1]
    ? verticalBounds(object.position.y, part.size[1]) : null;
  var points = [];
  for (var i = 0; i < geometry.attributes.position.count; i++) {
    var point = new Vector3().fromBufferAttribute(geometry.attributes.position, i);
    var localY = point.y;
    point.applyMatrix4(object.matrix);
    // On a sphere only the poles reach the half-height bounds.
    if (faces && Math.abs(localY) === 0.5) point.y = faces[localY > 0 ? 1 : 0];
    points.push(point);
  }
  var top = Math.max(...points.map(function (point) { return point.y; }));
  return { top: top, points: points, indices: geometry.index.array, colour: part.color || '#548bdd' };
}

function contour(item, y) {
  // At the upper face count edges arriving from below, mirroring the
  // lower face. Each solid has its own extrema in a multi-part cut.
  var upper = y === item.top;
  function above(point) { return upper ? point.y >= y : point.y > y; }
  var d = '';
  var indices = item.indices;
  for (var i = 0; i < indices.length; i += 3) {
    var prefix = 'M';
    for (var j = 0; j < 3; j++) {
      var a = item.points[indices[i + j]];
      var b = item.points[indices[i + (j + 1) % 3]];
      if (above(a) === above(b)) continue;
      var t = (y - a.y) / (b.y - a.y);
      d += prefix + (a.x + t * (b.x - a.x)) + ',' + (a.z + t * (b.z - a.z));
      prefix = 'L';
    }
  }
  return d;
}

export function section(root, parts) {
  var holder = node('div');
  holder.className = 'answer-content';
  var wrap = node('details');
  wrap.append(node('summary', 'Horizontal section · XZ'), holder);
  root.appendChild(wrap);
  var fraction = 50;
  var height = null;
  function rebuild() {
    if (!wrap.open) return;
    var surfaces = parts.map(surface);
    var min = new Vector3(Infinity, Infinity, Infinity);
    var max = new Vector3(-Infinity, -Infinity, -Infinity);
    surfaces.forEach(function (item) {
      item.points.forEach(function (p) { min.min(p); max.max(p); });
    });
    var scale = Math.min(600 / (max.x - min.x), 260 / (max.z - min.z));
    holder.replaceChildren();
    var svg = figure(holder, 'Horizontal section · XZ', 300);
    var g = add(svg, 'g', { transform: 'translate(320 150) scale(' + scale + ') translate(' +
      (-(max.x + min.x) / 2) + ' ' + (-(max.z + min.z) / 2) + ')' });
    var out = node('output');
    function draw() {
      var y = height;
      if (y === null) {
        y = sliderHeight(min.y, max.y, fraction);
      } else {
        fraction = (y - min.y) * 100 / (max.y - min.y);
      }
      control.value = fraction;
      exact.value = y;
      g.replaceChildren();
      surfaces.forEach(function (item) {
        var d = contour(item, y);
        if (d) add(g, 'path', { d: d, fill: 'none', stroke: item.colour,
          'stroke-width': 2, 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' });
      });
      var fixed = y.toFixed(2);
      out.textContent = (Number(fixed) === y ? fixed : String(y)) + ' mm' + (g.childElementCount ? '' : ' · No intersection');
    }
    // Fine enough to reach even a 1 mm part across the maximum model span.
    var control = slider(holder, 'Section Y', 0, 100, fraction, function (value) {
      height = null;
      fraction = value;
      draw();
    });
    control.step = '0.01';
    control.value = fraction;
    var label = node('label', 'Cut at (mm) ');
    var exact = node('input');
    exact.type = 'number';
    exact.step = 'any';
    exact.onchange = function () {
      if (Number.isFinite(exact.valueAsNumber)) height = exact.valueAsNumber;
      draw();
    };
    label.className = 'engineering-range';
    label.appendChild(exact);
    holder.appendChild(label);
    holder.appendChild(out);
    draw();
  }
  wrap.addEventListener('toggle', rebuild);
  return rebuild;
}
