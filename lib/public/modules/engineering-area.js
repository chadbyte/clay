import { ticks } from './answer-binary.js';

// Thin polygons can lose the entire enclosed area to cancellation between
// rounded edge weights. Use the same integral for shells and holes.
var unit = 1n << 256n;
var pi = 0x3243f6a8885a308d313198a2e03707344a4093822299f31d0082efa98ec4e6c89n;

// log(x) = 2 atanh((x-1)/(x+1)). Range reduction bounds the ratio by 1/3.
function logSeries(x) {
  var t = (x-unit)*unit/(x+unit);
  var square = t*t/unit;
  var sum = 0n;
  for (var i = 1n; t; i += 2n) {
    sum += t/i;
    t = t*square/unit;
  }
  return 2n*sum;
}

var logTwo = logSeries(2n*unit);
function log(x) {
  if (x <= 0n) throw Error('Invalid latitude');
  var powers = 0n;
  while (x < unit) { x *= 2n; powers++; }
  return logSeries(x)-powers*logTwo;
}

function latitude(degrees) {
  var angle = ticks(degrees)*pi/(180n << 1074n);
  var square = angle*angle/unit;
  var sine = angle, term = angle;
  for (var k = 2n; term; k += 2n) {
    term = -term*square/(unit*k*(k+1n));
    sine += term;
  }
  var plus = log(unit+sine), minus = log(unit-sine);
  // Twice the Mercator ordinate and twice its log(cosh) primitive.
  return { sine, y:plus-minus, integral:-plus-minus };
}

// Keep a common origin for every ring and site. Below the fixed-point
// resolution the linear term of Mercator is sufficient. Return both
// branches in the same units (twice the ordinate times 2^1330).
export function mapOrdinate(degrees) {
  if (Math.abs(degrees) < 1e-20) return ticks(degrees)*pi/90n;
  return latitude(degrees).y << 1074n;
}

function integral(points) {
  var cache = new Map();
  function at(value) {
    if (!cache.has(value)) cache.set(value,latitude(value));
    return cache.get(value);
  }
  var sum = 0n;
  var previous = points.at(-1);
  for (var point of points) {
    var a = at(previous[1]), b = at(point[1]);
    var height = b.y-a.y;
    var weight;
    // Near the equator the linear limit is more accurate than one
    // binary64 ulp. Keep the input exponent through hole subtraction.
    if (Math.max(Math.abs(previous[1]),Math.abs(point[1])) < 1e-20) {
      weight = (ticks(previous[1])+ticks(point[1]))*pi/360n;
    } else {
      weight = (height > -(1n << 144n) && height < (1n << 144n) ?
        (a.sine+b.sine)/2n : (b.integral-a.integral)*unit/height) << 1074n;
    }
    sum += (ticks(previous[0])-ticks(point[0]))*weight;
    previous = point;
  }
  return sum < 0n ? -sum : sum;
}

// Subtract holes on the same fixed-point grid, before rounding the ring
// integrals to square kilometres.
export function preciseArea(points, holes = []) {
  var magnitude = integral(points);
  for (var hole of holes) magnitude -= integral(hole);
  if (magnitude <= 0n) return 0;
  var shift = Math.max(0,magnitude.toString(2).length-54);
  var coefficient = Number(magnitude >> BigInt(shift))*(Math.PI/180)*6371.0088**2;
  var exponent = shift-2404;
  // Keep the power itself normal. Only the final area may be subnormal.
  if (exponent < -1022) return coefficient*Math.pow(2,exponent+1022)*Math.pow(2,-1022);
  return coefficient*Math.pow(2,exponent);
}
