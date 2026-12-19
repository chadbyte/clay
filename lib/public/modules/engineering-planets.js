import { Body, GeoVector, EquatorFromVector, Rotation_EQJ_GAL, RotateVector, SphereFromVector, VectorFromSphere, Spherical } from '../vendor/answer-astronomy.js';
import { node } from './answer-view.js';
import { check, list, slider } from './engineering-utils.js';
import { sky, skyLabels } from './engineering-space.js';

export function planets(root, spec) {
  check(typeof spec.utc === 'string' && /^(19|20)\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(spec.utc));
  var start = Date.parse(spec.utc);
  check(Number.isFinite(start) && new Date(start).toISOString().replace('.000', '') === spec.utc);
  var names = list(spec.bodies, 10);
  check(new Set(names).size === names.length);
  names.forEach(function (body) {
    check(['Sun','Moon','Mercury','Venus','Mars','Jupiter','Saturn','Uranus','Neptune','Pluto'].includes(body));
  });
  var chart = node('div');
  chart.className = 'answer-content';
  var table = node('table');
  function row(values, tag) {
    var tr = node('tr');
    values.forEach(function (s) { tr.appendChild(node(tag, s)); });
    table.appendChild(tr);
  }
  function update(days) {
    var when = new Date(start + days * 86400000);
    var centre = chart.querySelector('input');
    table.replaceChildren();
    row(['Body','RA (°)','Dec (°)','Distance (au)'], 'th');
    var objects = names.map(function (body) {
      var eq = EquatorFromVector(GeoVector(Body[body], when, true));
      row([body, (eq.ra * 15).toFixed(3), eq.dec.toFixed(3), eq.dist.toFixed(5)], 'td');
      return { name: body, ra: eq.ra * 15, dec: eq.dec, mag: 1 };
    });
    chart.replaceChildren();
    sky(chart, { objects: objects, epoch: when.toISOString(), source: 'Astronomy Engine · geocentric J2000' }, centre ? centre.valueAsNumber : 180);
  }
  var minDay = Math.max(-365, Math.ceil((Date.UTC(1900,0,1)-start)/86400000));
  var maxDay = Math.min(365, Math.floor((Date.UTC(2100,0,1)-1-start)/86400000));
  slider(root, 'Days from ' + spec.utc, minDay, maxDay, 0, update);
  var wrap = node('div');
  wrap.className = 'answer-table';
  wrap.appendChild(table);
  root.append(chart, wrap);
  update(0);
  return 'Solar system positions';
}

export function galactic(root, objects) {
  var details = node('details');
  var table = node('table');
  var wrap = node('div');
  wrap.className = 'answer-table';
  wrap.appendChild(table);
  function row(tag, values) {
    var tr = node('tr');
    values.forEach(function (value) { tr.appendChild(node(tag, value)); });
    table.appendChild(tr);
  }
  row('th', ['Object','RA (°)','Dec (°)','Galactic l (°)','Galactic b (°)','Magnitude']);
  var labels = skyLabels(objects);
  var rotation = Rotation_EQJ_GAL();
  objects.forEach(function (o, i) {
    var vector = VectorFromSphere(new Spherical(o.dec, o.ra, 1), 0);
    var coords = SphereFromVector(RotateVector(rotation, vector));
    row('td', [labels[i], o.ra, o.dec, coords.lon.toFixed(4), coords.lat.toFixed(4), o.mag]);
  });
  details.append(node('summary', 'J2000 to Galactic coordinates · Astronomy Engine'), wrap);
  root.appendChild(details);
}
