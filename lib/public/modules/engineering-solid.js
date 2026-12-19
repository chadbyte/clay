import { literal, rationalNumber } from './answer-trig.js';
import { selectable } from './answer-selection.js';
import { reserve } from './answer-registry/resources.js';
import { section } from './engineering-section.js';
import { renderScene } from './answer-three.js';
import { node } from './answer-view.js';
import { list, check, name, number, slider } from './engineering-utils.js';

export function lattice(spec) {
  var sides = spec.cell;
  check(Array.isArray(sides) && sides.length === 3);
  sides.forEach(function (n) { number(n, 0.1, 100); });
  var angles = spec.angles === undefined ? [90, 90, 90] : spec.angles;
  check(Array.isArray(angles) && angles.length === 3);
  var cosines = angles.map(function (angle) {
    if (angle === 90) return 0;
    if (angle === 60 || angle === 120) return angle === 60 ? 0.5 : -0.5;
    return Math.cos(number(angle, 0.01, 179.99) * Math.PI / 180);
  });
  // alpha is between b and c, beta between a and c, gamma between a and b.
  var sinGamma = Math.sin(angles[2] * Math.PI / 180);
  var cy = (cosines[0] - cosines[1] * cosines[2]) / sinGamma;
  var cz2 = 1 - cosines[1] ** 2 - cy ** 2;
  check(cz2 > 1e-10);
  var basis = [[1, 0, 0], [cosines[2], sinGamma, 0], [cosines[1], cy, Math.sqrt(cz2)]];
  function cartesian(fraction) {
    return [0, 1, 2].map(function (axis) {
      // Sum the three signed decimal products before rounding. The
      // trigonometric basis itself still has floating-point precision.
      var n = 0n, d = 1n;
      fraction.forEach(function (value, i) {
        var a = literal(number(value, 0, 1)), b = literal(sides[i]), c = literal(basis[i][axis]);
        var denominator = a.den * b.den * c.den;
        n = n * denominator + a.num * b.num * c.num * d;
        d *= denominator;
      });
      var result = rationalNumber(n, d);
      check(n === 0n || result !== 0);
      return result;
    });
  }
  var objects = [];
  sides.forEach(function (length, axis) {
    var direction = basis[axis];
    var rotation = [Math.atan2(direction[2], direction[1]), 0, Math.acos(direction[0])];
    for (var n = 0; n < 4; n++) {
      var pos = [0, 0, 0];
      pos[axis] = 0.5;
      pos[(axis + 1) % 3] = n % 2;
      pos[(axis + 2) % 3] = Math.floor(n / 2);
      objects.push({ type: 'box', position: cartesian(pos), rotation: rotation,
        size: [length, 0.015, 0.015], color: '#888888' });
    }
  });
  list(spec.atoms, 12).forEach(function (a) {
    check(Array.isArray(a.xyz) && a.xyz.length === 3);
    var position = cartesian(a.xyz);
    var d = Math.min(...sides) * 0.12;
    objects.push({ type: 'sphere', position: position, size: [d, d, d], color: a.color });
  });
  return objects;
}

export function solid(root, spec) {
  var title = name(spec.title);
  if (spec.kind === 'crystal') {
    var objects = lattice(spec);
    renderScene(root, { title:title, objects:objects });
    var sites = node('details');
    sites.appendChild(node('summary', 'Atomic sites · fractional and Cartesian coordinates'));
    spec.atoms.forEach(function (atom,i) {
      var label = atom.label === undefined ? 'Site ' + (i+1) : name(atom.label);
      var xyz = objects[12+i].position;
      sites.appendChild(node('div', label + ' · (' + atom.xyz.join(', ') + ') → (' + xyz.join(', ') + ') Å'));
    });
    root.appendChild(node('small', 'Unit cell · ' + spec.cell.join(' × ') + ' Å · ' + (spec.angles || [90,90,90]).join('°, ') + '° · illustrative atomic sizes'));
    root.appendChild(sites);
    return title;
  }
  var parts = list(spec.parts, 12);
  var stage = node('div');
  stage.className = 'answer-content';
  root.appendChild(stage);
  var resize;
  var updateSection;
  var linkedControls = [];
  parts.forEach(function (part, i) {
    check(['box', 'sphere', 'cylinder'].includes(part.type));
    check(Array.isArray(part.size) && part.size.length === 3);
    var line = node('div', 'Part ' + (i + 1) + ' · ' + part.type +
      ' · Position: ' + (part.position || [0, 0, 0]).join(', ') + ' mm' +
      ' · Rotation (radians): ' + (part.rotation || [0, 0, 0]).join(', ') + ' · ');
    if (root.selectItem) {
      var choice = node('button', 'Select');
      choice.type = 'button';
      selectable(root, choice, i, 'part ' + (i + 1) + ' ' + part.type);
      line.appendChild(choice);
    }
    root.appendChild(line);
    part.size.forEach(function (v, axis) {
      check(Number.isInteger(v));
      number(v, 1, 1000);
      var linked = root.boundParameters && Array.isArray(part.linkedAxes) && part.linkedAxes[axis] === true;
      var out = node('output', v + (linked ? ' mm · Linked' : ' mm '));
      var input = slider(line, 'XYZ'[axis], 1, 1000, v, function (n) {
        if (linked) {
          input.value = v;
          return;
        }
        part.size[axis] = n;
        out.textContent = n + ' mm ';
        resize();
        updateSection();
      });
      if (linked) linkedControls.push(function (next) {
        v = next[i].size[axis];
        input.value = v;
        part.size[axis] = v;
        out.textContent = v + ' mm · Linked';
      });
      input.disabled = linked;
      input.setAttribute('aria-label', 'Part ' + (i + 1) + ' ' + 'XYZ'[axis] + ' (mm)');
      line.appendChild(out);
    });
  });
  resize = renderScene(stage, { title:title, objects:parts });
  updateSection = section(root, parts);
  if (linkedControls.length) {
    // Each linked integer in the retained source can grow from 1 to 1000.
    reserve(root.previewController.signal, linkedControls.length * 3 * 2, 0);
    root.updateBoundCad = function (next) {
      linkedControls.forEach(function (apply) { apply(next); });
      resize();
      updateSection();
    };
  }
  return title;
}
