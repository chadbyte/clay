import { ticks } from './answer-binary.js';
import { selectable } from './answer-selection.js';
import * as T from '../vendor/answer-three.js';
import { node, button } from './answer-view.js';

function vector(value, fallback, min) {
  if (value === undefined) return fallback;
  if (!Array.isArray(value) || value.length !== 3 ||
      !value.every(function (n) { return Number.isFinite(n) && n >= min && n <= 1000; })) throw new Error('Invalid vector');
  return value;
}

function worldAnchor(item, anchor) {
  var frame = new T.Group();
  frame.scale.fromArray(vector(item.size, [1,1,1], 0.001));
  frame.rotation.set.apply(frame.rotation, vector(item.rotation, [0,0,0], -1000));
  frame.updateMatrix();
  var matrix = frame.matrix.elements;
  var point = vector(item.position, [0,0,0], -1000);
  return point.map(function (v, row) {
    var total = ticks(v) << 1074n;
    for (var i = 0; i < 3; i++) total += ticks(matrix[row + i*4]) * ticks(anchor[i]);
    return total;
  });
}

function meshUnits(objects) {
  if (!objects.every(function (item) { return item.type === 'mesh'; })) return null;
  var frames = new Map();
  var origin;
  var extent = 0;
  objects.forEach(function (item) {
    var anchor = vector(item.triangles[0].slice(0,3),null,-1000);
    var world = worldAnchor(item,anchor);
    if (!origin) origin = world;
    var offset = world.map(function (v,i) {
      var delta = v - origin[i];
      // Choose a power-of-two scene scale before converting products.
      // A world offset can be smaller than the smallest binary64 value.
      if (delta) {
        var magnitude = delta < 0n ? -delta : delta;
        extent = Math.max(extent,Math.pow(2,Math.max(-1074,magnitude.toString(2).length-2149)));
      }
      return delta;
    });
    frames.set(item,{anchor,offset});
    item.triangles.forEach(function (face) {
      face.forEach(function (v,i) { extent = Math.max(extent,Math.abs(v-anchor[i%3])); });
    });
  });
  if (!extent || extent >= 0.001) return null;
  var power = Math.floor(Math.log2(extent));
  frames.forEach(function (frame) {
    frame.offset = frame.offset.map(function (delta) {
      var magnitude = delta < 0n ? -delta : delta;
      var shift = Math.max(0,magnitude.toString(2).length - 54);
      var scaled = Number(magnitude >> BigInt(shift)) * Math.pow(2,shift-2148-power);
      return delta < 0n ? -scaled : scaled;
    });
  });
  return {frames,scale:Math.pow(2,power)};
}

function position(item, units) {
  if (!units) return vector(item.position,[0,0,0],-1000);
  return units.frames.get(item).offset;
}

function mesh(item, units) {
  var shape;
  // Keep some subdivisions for SVG depth sorting across overlapping solids.
  if (item.type === 'box') shape = new T.BoxGeometry(1, 1, 1, 4, 4, 4);
  else if (item.type === 'sphere') shape = new T.SphereGeometry(0.5, 16, 10);
  else if (item.type === 'cylinder') shape = new T.CylinderGeometry(0.5, 0.5, 1, 20);
  else if (item.type === 'mesh') {
    if (!Array.isArray(item.triangles) || !item.triangles.length || item.triangles.length > 1800 ||
        item.triangles.some(function (face) {
          return !Array.isArray(face) || face.length !== 9 || face.some(function (n) { return !Number.isFinite(n) || Math.abs(n) > 1000; });
        })) throw new Error('Invalid mesh');
    shape = new T.BufferGeometry();
    var vertices = new Float64Array(item.triangles.flat());
    if (units) for (var i = 0; i < vertices.length; i++) vertices[i] = (vertices[i] - units.frames.get(item).anchor[i % 3]) / units.scale;
    shape.setAttribute('position', new T.BufferAttribute(vertices, 3));
    shape.computeVertexNormals();
  } else throw new Error('Unsupported shape');
  var colour = item.color === undefined ? '#548bdd' : item.color;
  if (typeof colour !== 'string' || !/^#[0-9a-f]{6}$/i.test(colour)) throw new Error('Invalid colour');
  // Closed primitives hide their back faces. User meshes can be open sheets.
  var material = new T.MeshLambertMaterial({ color: colour });
  if (item.type === 'mesh') material.side = T.DoubleSide;
  var object = new T.Mesh(shape, material);
  object.position.fromArray(position(item, units));
  object.scale.fromArray(vector(item.size, [1, 1, 1], 0.001));
  object.rotation.set.apply(object.rotation, vector(item.rotation, [0, 0, 0], -1000));
  return object;
}

export function render(root, source, options) {
  var spec = JSON.parse(source);
  var resize = renderScene(root, spec);
  if (root.selectItem) spec.objects.forEach(function (item, i) {
    var label = 'Object ' + (i + 1) + ' · ' + item.type;
    var choice = node('button', label);
    choice.type = 'button';
    selectable(root, choice, i, label);
    root.appendChild(choice);
  });
  if (options?.hasSampleTable !== true) {
    var updateData = sceneData(root, spec.objects);
    if (root.boundParameters) {
      root.updateBoundParameters = function (next) {
        resize(next.objects);
        updateData(next.objects);
      };
    }
  }
  return spec.title;
}

// Keep the camera, controls and scene alive across dimension edits.
export function renderScene(root, spec) {
  if (typeof spec.title !== 'string' || !spec.title.trim() || !Array.isArray(spec.objects) ||
      !spec.objects.length || spec.objects.length > 24) throw new Error('Invalid scene');
  if (spec.objects.reduce(function (sum, item) { return sum + (item.type === 'mesh' ? item.triangles.length : 0); }, 0) > 1800) throw new Error('Too many triangles');
  var scene = new T.Scene();
  var pivot = new T.Group();
  var group = new T.Group();
  var units = meshUnits(spec.objects);
  spec.objects.forEach(function (item) { group.add(mesh(item, units)); });
  var camera = new T.OrthographicCamera();
  function fit() {
    // Fit in model coordinates. The parent pivot already carries the
    // reader's camera rotation when a dimension changes.
    var bounds = new T.Box3();
    group.children.forEach(function (part) {
      part.updateMatrix();
      if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
      bounds.union(part.geometry.boundingBox.clone().applyMatrix4(part.matrix));
    });
    group.position.copy(bounds.getCenter(new T.Vector3())).negate();
    var radius = bounds.getSize(new T.Vector3()).length() * 0.55;
    if (!Number.isFinite(radius) || radius <= 0) throw new Error('Empty bounds');
    camera.left = -1.5 * radius;
    camera.right = 1.5 * radius;
    camera.top = radius;
    camera.bottom = -radius;
    camera.near = 0;
    camera.far = 6 * radius;
    camera.updateProjectionMatrix();
    camera.position.z = 3 * radius;
  }
  fit();
  var light = new T.DirectionalLight(0xffffff, 2.1);
  light.position.set(2, 4, 3);
  pivot.add(group);
  scene.add(pivot, light, new T.AmbientLight(0xffffff, 1.3));
  var renderer = new T.SVGRenderer();
  renderer.setSize(600, 400);
  renderer.setPrecision(2);
  var svg = renderer.domElement;
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', spec.title);
  root.appendChild(svg);
  function draw() {
    renderer.render(scene, camera);
    svg.style.backgroundColor = 'transparent';
  }
  var tools = node('div');
  tools.className = 'answer-camera';
  root.appendChild(tools);
  function slider(label, min, max, initial, update) {
    var input = node('input');
    input.type = 'range';
    input.min = min;
    input.max = max;
    var wrapper = node('label', label);
    var reading = node('span');
    reading.setAttribute('aria-hidden', 'true');
    input.setAttribute('aria-label', label);
    wrapper.append(reading, input);
    tools.appendChild(wrapper);
    function sync() {
      var text = input.value + (label === 'Zoom' ? '%' : '°');
      reading.textContent = text;
      input.setAttribute('aria-valuetext', text);
      update(input.valueAsNumber);
    }
    input.addEventListener('input', function () { sync(); draw(); });
    return function () { input.value = initial; sync(); };
  }
  var turn = slider('Rotate', -180, 180, 30, function (n) { pivot.rotation.y = n * Math.PI / 180; });
  var tilt = slider('Tilt', -90, 90, 20, function (n) { pivot.rotation.x = n * Math.PI / 180; });
  var zoom = slider('Zoom', 50, 250, 100, function (n) { camera.zoom = n / 100; camera.updateProjectionMatrix(); });
  function reset() { turn(); tilt(); zoom(); draw(); }
  tools.appendChild(button('Reset view', reset));
  reset();
  // A shared slider may change several parts. Fit and draw only once.
  return function resize(objects = spec.objects) {
    var next = meshUnits(objects);
    if (next || units) {
      var replacements = objects.map(function (item) { return mesh(item, next); });
      group.children.forEach(function (child) {
        child.geometry.dispose();
        child.material.dispose();
      });
      group.clear();
      replacements.forEach(function (child) { group.add(child); });
    }
    units = next;
    objects.forEach(function (item, i) {
      group.children[i].position.fromArray(position(item, units));
      group.children[i].scale.fromArray(vector(item.size, [1, 1, 1], 0.001));
    });
    fit();
    draw();
  };
}

// Keep source coordinates separate from the centred, rotated camera view.
function sceneData(root, objects) {
  var details = node('details');
  var readings = [];
  details.appendChild(node('summary', 'Scene data'));
  details.appendChild(node('p', 'Source coordinates before camera rotation. Size scales each axis; rotation is in radians.'));
  objects.forEach(function (item, index) {
    details.appendChild(node('strong', 'Object ' + (index + 1) + ' · ' + item.type));
    var reading = node('p');
    readings.push(reading);
    details.appendChild(reading);
    if (item.type === 'mesh') {
      var faces = node('details');
      var summary = node('summary', item.triangles.length + ' triangles');
      summary.setAttribute('aria-label', 'Object ' + (index + 1) + ' · ' + item.triangles.length + ' triangles');
      faces.appendChild(summary);
      faces.appendChild(node('pre', item.triangles.map(function (face, index) {
        return (index + 1) + '. ' + face.join(', ');
      }).join('\n')));
      details.appendChild(faces);
    }
  });
  function update(items) {
    items.forEach(function (item, index) {
      readings[index].textContent = 'Position: ' + (item.position || [0, 0, 0]).join(', ') +
        ' · Size: ' + (item.size || [1, 1, 1]).join(', ') +
        ' · Rotation (radians): ' + (item.rotation || [0, 0, 0]).join(', ') +
        ' · Colour: ' + (item.color || '#548bdd');
    });
  }
  update(objects);
  root.appendChild(details);
  return update;
}
