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
  else throw new Error('Unsupported shape');
  var colour = item.color === undefined ? '#548bdd' : item.color;
  if (typeof colour !== 'string' || !/^#[0-9a-f]{6}$/i.test(colour)) throw new Error('Invalid colour');
  var object = new T.Mesh(shape, new T.MeshLambertMaterial({ color: colour }));
  object.position.fromArray(vector(item.position, [0, 0, 0], -1000));
  object.scale.fromArray(vector(item.size, [1, 1, 1], 0.001));
  object.rotation.set.apply(object.rotation, vector(item.rotation, [0, 0, 0], -1000));
  return object;
}

export function render(root, source) {
  var spec = JSON.parse(source);
  if (typeof spec.title !== 'string' || !spec.title.trim() || !Array.isArray(spec.objects) ||
      !spec.objects.length || spec.objects.length > 24) throw new Error('Invalid scene');
  var scene = new T.Scene();
  var pivot = new T.Group();
  var group = new T.Group();
  spec.objects.forEach(function (item) { group.add(mesh(item)); });
  var bounds = new T.Box3().setFromObject(group);
  group.position.sub(bounds.getCenter(new T.Vector3()));
  var radius = bounds.getSize(new T.Vector3()).length() * 0.55;
  var camera = new T.OrthographicCamera(-1.5 * radius, 1.5 * radius, radius, -radius, 0, 6 * radius);
  camera.position.z = 3 * radius;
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
  sceneData(root, spec.objects);
  return spec.title;
}

// Keep source coordinates separate from the centred, rotated camera view.
function sceneData(root, objects) {
  var details = node('details');
  details.appendChild(node('summary', 'Scene data'));
  details.appendChild(node('p', 'Source coordinates before camera rotation. Size scales each axis; rotation is in radians.'));
  objects.forEach(function (item, index) {
    details.appendChild(node('strong', 'Object ' + (index + 1) + ' · ' + item.type));
    details.appendChild(node('p', 'Position: ' + (item.position || [0, 0, 0]).join(', ') +
      ' · Size: ' + (item.size || [1, 1, 1]).join(', ') +
      ' · Rotation (radians): ' + (item.rotation || [0, 0, 0]).join(', ') +
      ' · Colour: ' + (item.color || '#548bdd')));
  });
  root.appendChild(details);
}
