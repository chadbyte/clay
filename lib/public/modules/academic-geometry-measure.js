import { measurementZeros } from './academic-geometry-radicals.js';
import { cross, dot, exactCoordinates } from './academic-geometry-support.js';
import { rationalNumber } from './answer-trig.js';

function absolute(n) { return n < 0n ? -n : n; }

function number(n, d) {
  var value = rationalNumber(n,d);
  if (!Number.isFinite(value) || (n && !value)) throw Error('Unrepresentable measurement');
  return value;
}

// Take differences on the construction grid. In particular, two ends
// of a short chord can occupy the very same binary64 display position.
export function measureConstruction(points, measure, derived, straight, right, expression) {
  var exact = exactCoordinates(points,derived);
  if (!exact) throw Error('Unresolved construction');
  var { difference, unit } = exact;
  var proof = measurementZeros(points,measure,expression);
  straight = straight || proof.straight;
  right = right || proof.right;
  if (measure === 'area') {
    if (straight) return 0;
    var sum = 0n;
    for (var i = 1; i < points.length - 1; i++) {
      sum += cross(difference(points[i],points[0]),difference(points[i+1],points[0]));
    }
    return number(absolute(sum),2n * unit * unit);
  }
  var u = difference(points[0],points[1]);
  if (measure !== 'angle') {
    // A short chord can have a negligible component below binary64 range.
    // Check the length as a whole so the other component survives.
    var length = Math.hypot(rationalNumber(u[0],unit),rationalNumber(u[1],unit));
    if (!Number.isFinite(length) || (!length && (u[0] || u[1]))) throw Error('Unrepresentable measurement');
    return length;
  }
  var v = difference(points[2],points[1]);
  if (!dot(u,u) || !dot(v,v)) throw Error('Undefined angle');
  // Perpendicular supports prove a right angle only for nonzero arms.
  if (right) return 90;
  var sine = straight ? 0n : absolute(cross(u,v));
  var cosine = dot(u,v);
  if (!sine) return cosine < 0n ? 180 : 0;
  if (!cosine) return 90;
  var scale = sine > absolute(cosine) ? sine : absolute(cosine);
  var angle = Math.atan2(number(sine,scale),number(cosine,scale)) * 180 / Math.PI;
  return angle === 180 ? 180 - 180 * Number.EPSILON : angle;
}
