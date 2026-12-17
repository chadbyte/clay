import { BoxGeometry, SphereGeometry, CylinderGeometry, Mesh, Vector3 } from '../vendor/answer-three.js';
import { node } from './answer-view.js';
import { add, figure, slider } from './engineering-utils.js';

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
  var points = [];
  for (var i = 0; i < geometry.attributes.position.count; i++) {
    points.push(new Vector3().fromBufferAttribute(geometry.attributes.position, i).applyMatrix4(object.matrix));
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
        y = fraction === 100 ? max.y : min.y + fraction / 100 * (max.y - min.y);
      } else {
        fraction = (y - min.y) * 100 / (max.y - min.y);
      }
      control.value = fraction;
      exact.value = height === null ? Number(y.toFixed(8)) : height;
      g.replaceChildren();
      surfaces.forEach(function (item) {
        var d = contour(item, y);
        if (d) add(g, 'path', { d: d, fill: 'none', stroke: item.colour,
          'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' });
      });
      out.textContent = y.toFixed(2) + ' mm' + (g.childElementCount ? '' : ' · No intersection');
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
