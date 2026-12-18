import { selectable } from './answer-selection.js';
import * as T from '../vendor/answer-three.js';
import { node, button } from './answer-view.js';

function vector(value, fallback, min) {
  if (value === undefined) return fallback;
  if (!Array.isArray(value) || value.length !== 3 ||
      !value.every(function (n) { return Number.isFinite(n) && n >= min && n <= 1000; })) throw new Error('Invalid vector');
  return value;
}

function mesh(item) {
  var shape;
  if (item.type === 'box') shape = new T.BoxGeometry(1, 1, 1, 8, 8, 8);
  else if (item.type === 'sphere') shape = new T.SphereGeometry(0.5, 16, 10);
  else if (item.type === 'cylinder') shape = new T.CylinderGeometry(0.5, 0.5, 1, 20);
  else if (item.type === 'mesh') {
    if (!Array.isArray(item.triangles) || !item.triangles.length || item.triangles.length > 1800 ||
        item.triangles.some(function (face) {
          return !Array.isArray(face) || face.length !== 9 || face.some(function (n) { return !Number.isFinite(n) || Math.abs(n) > 1000; });
        })) throw new Error('Invalid mesh');
    shape = new T.BufferGeometry();
    shape.setAttribute('position', new T.Float32BufferAttribute(item.triangles.flat(), 3));
    shape.computeVertexNormals();
  } else throw new Error('Unsupported shape');
  var colour = item.color === undefined ? '#548bdd' : item.color;
  if (typeof colour !== 'string' || !/^#[0-9a-f]{6}$/i.test(colour)) throw new Error('Invalid colour');
  var object = new T.Mesh(shape, new T.MeshLambertMaterial({ color: colour, side: T.DoubleSide }));
  object.position.fromArray(vector(item.position, [0, 0, 0], -1000));
  object.scale.fromArray(vector(item.size, [1, 1, 1], 0.001));
  object.rotation.set.apply(object.rotation, vector(item.rotation, [0, 0, 0], -1000));
  return object;
}

export function render(root, source) {
  var spec = JSON.parse(source);
  renderScene(root, spec);
  if (root.selectItem) spec.objects.forEach(function (item, i) {
    var label = 'Object ' + (i + 1) + ' · ' + item.type;
    var choice = node('button', label);
    choice.type = 'button';
    selectable(root, choice, i, label);
    root.appendChild(choice);
  });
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
  spec.objects.forEach(function (item) { group.add(mesh(item)); });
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
    if (!Number.isFinite(radius) || radius < 1e-8) throw new Error('Empty bounds');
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
  function slider(label, min, max, initial, update) {
    var input = node('input');
    input.type = 'range';
    input.min = min;
    input.max = max;
    var wrapper = node('label', label);
    wrapper.appendChild(input);
    root.appendChild(wrapper);
    function change() { update(input.valueAsNumber); draw(); }
    input.addEventListener('input', change);
    return function () { input.value = initial; update(initial); };
  }
  var turn = slider('Rotate', -180, 180, 30, function (n) { pivot.rotation.y = n * Math.PI / 180; });
  var tilt = slider('Tilt', -90, 90, 20, function (n) { pivot.rotation.x = n * Math.PI / 180; });
  var zoom = slider('Zoom', 50, 250, 100, function (n) { camera.zoom = n / 100; camera.updateProjectionMatrix(); });
  function reset() { turn(); tilt(); zoom(); draw(); }
  root.appendChild(button('Reset view', reset));
  reset();
  return function resize(index, size) {
    group.children[index].scale.fromArray(vector(size, undefined, 0.001));
    fit();
    draw();
  };
}
