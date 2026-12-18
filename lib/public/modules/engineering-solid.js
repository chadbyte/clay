import { selectable } from './answer-selection.js';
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
      return fraction.reduce(function (total, value, i) {
        return total + number(value, 0, 1) * sides[i] * basis[i][axis];
      }, 0);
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
      var xyz = objects[12+i].position.map(function (v) { return Number(v.toFixed(5)); });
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
  parts.forEach(function (part, i) {
    check(['box', 'sphere', 'cylinder'].includes(part.type));
    check(Array.isArray(part.size) && part.size.length === 3);
    var line = node('div', 'Part ' + (i + 1) + ' · ');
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
      var linked = Array.isArray(part.linkedAxes) && part.linkedAxes[axis] === true;
      var out = node('output', v + (linked ? ' mm · Linked' : ' mm '));
      var input = slider(line, 'XYZ'[axis], 1, 1000, v, function (n) {
        if (linked) {
          input.value = v;
          return;
        }
        part.size[axis] = n;
        out.textContent = n + ' mm ';
        resize(i, part.size);
        updateSection();
      });
      input.disabled = linked;
      input.setAttribute('aria-label', 'Part ' + (i + 1) + ' ' + 'XYZ'[axis] + ' (mm)');
      line.appendChild(out);
    });
  });
  resize = renderScene(stage, { title:title, objects:parts });
  updateSection = section(root, parts);
  return title;
}
