import { literal, rationalNumber, operation as baseOperation, trigValue as baseTrigValue } from './answer-trig.js';

export { literal };

export function exactNumber(value) {
  if (!value || value.symbol || value.terms || value.power !== 0) return;
  var result = rationalNumber(value.num, value.den);
  if (result === 0 && value.num !== 0n) throw Error('Unresolved numeric underflow');
  if (Number.isFinite(result)) return result;
}

// Estimate roundoff from surviving expression terms, rather than rejecting
// denominators by absolute size. Normalised exact rational cancellations
// bypass this estimate; a small standalone constant remains a valid divisor.
function information(value) {
  if (!value) return { value: 0, error: 0 };
  if (value.terms) {
    var sum = 0, error = 0, magnitude = 0;
    value.terms.forEach(function (part) {
      var info = information(part);
      sum += info.value;
      error += info.error;
      magnitude += Math.abs(info.value);
    });
    return { value: sum, error: error + magnitude * Number.EPSILON * 2 };
  }
  var coefficient = rationalNumber(value.num, value.den);
  var base = value.symbol ? value.base : Math.PI ** value.power;
  var result = coefficient * base;
  var uncertainty = value.symbol ? value.uncertainty ?? Math.abs(base) * Number.EPSILON * 8 :
    Math.abs(base) * Number.EPSILON * Math.abs(value.power);
  return { value: result, error: Math.abs(coefficient) * uncertainty + Math.abs(result) * Number.EPSILON * 2 };
}

function angleError(value) {
  if (!value) return 0;
  return (value.terms || [value]).reduce(function (sum, part) {
    if (!part.symbol && part.power === 1) {
      // Whole symbolic quarter turns introduce no numeric angle error.
      var twice = 2n * part.num;
      var nearest = (twice + (twice < 0n ? -1n : 1n) * (part.den / 2n)) / part.den;
      var remainder = twice - nearest * part.den;
      return sum + Math.abs(Number(remainder) / Number(part.den)) * Math.PI * Number.EPSILON * 4;
    }
    // A supplied decimal radian is a deliberate numeric input, not an
    // approximation to a symbolic pi turn. Keep its established semantics.
    if (exactNumber(part) !== undefined) return sum;
    return sum + information(part).error;
  }, 0);
}

function operationError(op, a, b, result) {
  var left = information(a), right = information(b);
  var x = left.value, y = right.value, dx = left.error, dy = right.error;
  var error = 0;
  if (op === '*') error = Math.abs(y) * dx + Math.abs(x) * dy + dx * dy;
  else if (op === '/') error = Math.abs(y) <= dy ? Infinity : (dx + Math.abs(result) * dy) / (Math.abs(y) - dy);
  else if (op === '^') {
    error = x === 0 && dx === 0 && y > dy ? 0 :
      Math.abs(result) * (Math.abs(y / x) * dx + Math.abs(Math.log(Math.abs(x))) * dy);
  } else if (op === 'sqrt') error = dx ? dx / (2 * Math.sqrt(Math.max(0, x - dx))) : 0;
  else if (op === 'log') error = Math.abs(x) <= dx ? Infinity : dx / (Math.abs(x) - dx);
  else if (op === 'exp') error = Math.abs(result) * Math.expm1(dx);
  else if (op === 'abs') error = dx;
  else if (op === 'sin' || op === 'cos') error = angleError(a);
  else if (op === 'tan') error = angleError(a) * (1 + result * result);
  // Relative roundoff itself underflows for subnormal function results.
  // Carry one representable quantum so later scaling cannot erase it.
  error += Math.abs(result) * Number.EPSILON * 8;
  if (result !== 0) error = Math.max(Number.MIN_VALUE, error);
  return Number.isFinite(error) ? error : Infinity;
}

// Check the surviving expression at the result boundary. Exact symbolic
// cancellation remains available before this check, but scaling or wrapping
// an unresolved residual cannot make its lost precision trustworthy.
export function resultValue(value, numeric) {
  var exact = exactNumber(value);
  if (exact !== undefined) return exact;
  if (!value) return numeric;
  var info = information(value);
  // Preserve established near-neighbour calculations with at least four
  // significant digits under the conservative propagated error estimate.
  if (!Number.isFinite(info.value) || !Number.isFinite(info.error) ||
      info.error > Math.abs(info.value) * 1e-4) {
    throw Error('Unresolved arithmetic precision');
  }
  return info.value;
}

export function denominatorValue(value, numeric) {
  var exact = exactNumber(value);
  if (exact !== undefined) return exact;
  if (value) {
    var info = information(value);
    if (info.error > 0 && Math.abs(info.value) <= info.error) throw Error('Unresolved denominator cancellation');
  }
  return numeric;
}

// Measure conversion loss against the exact rational input, not its rounded
// magnitude. Function sensitivity determines whether that loss is material.
function binaryValue(numeric) {
  if (!Number.isFinite(numeric)) return;
  if (!numeric) return literal(0);
  var bytes = new DataView(new ArrayBuffer(8));
  bytes.setFloat64(0, numeric);
  var bits = bytes.getBigUint64(0);
  var exponent = Number((bits >> 52n) & 2047n);
  var significand = bits & ((1n << 52n) - 1n);
  if (exponent) significand += 1n << 52n;
  if (numeric < 0) significand = -significand;
  var shift = (exponent || 1) - 1023 - 52;
  return { num: significand * (1n << BigInt(Math.max(0, shift))),
    den: 1n << BigInt(Math.max(0, -shift)), power: 0 };
}

function inputError(value, numeric) {
  if (!value) return 0;
  if (exactNumber(value) !== undefined) {
    var rounded = binaryValue(numeric);
    if (!rounded) return Infinity;
    var residual = baseOperation('-', value, rounded);
    var delta = residual && !residual.symbol && !residual.terms && residual.power === 0 ?
      rationalNumber(residual.num, residual.den) : undefined;
    return delta === undefined ? Infinity : Math.abs(delta);
  }
  var info = information(value);
  return Math.abs(info.value - numeric) + info.error;
}

// Subnormal conversion can lose a material fraction of an exact input.
// Compare integer ratios before the difference itself rounds down to zero.
function subnormalInput(name, value, numeric, exponent) {
  if (!numeric || Math.abs(numeric) >= 2 ** -1022 || !value) return;
  if (exactNumber(operation(name, value, exponent)) !== undefined) return;
  var relative;
  if (!value.symbol && !value.terms && value.power === 0 && value.num) {
    var binary = binaryValue(numeric);
    var residual = value.num * binary.den - binary.num * value.den;
    var denominator = value.num * binary.den;
    if (denominator < 0n) denominator = -denominator;
    relative = Math.abs(rationalNumber(residual, denominator));
  } else {
    relative = information(value).error / Math.abs(numeric);
  }
  // At subnormal arguments exp and cos round accurately to one; their
  // output sensitivity does not amplify the lost relative input digits.
  if (name === 'exp' || name === 'cos') return;
  if (name === 'log') relative /= Math.abs(Math.log(numeric));
  else if (name === 'sqrt') relative /= 2;
  else if (name === '^') relative *= Math.abs(exactNumber(exponent) ?? information(exponent).value);
  if (relative > 1e-10) throw Error('Unresolved subnormal input precision');
}

function precision(name, value, numeric, exponent) {
  var error = inputError(value, numeric);
  if (name === 'log') {
    if (numeric >= 0.5 && numeric <= 2 && error &&
        error > Math.abs(numeric * Math.log(numeric)) * 1e-10) {
      throw Error('Unresolved logarithm precision');
    }
  } else if (name === '^' && exponent) {
    var power = exactNumber(exponent) ?? information(exponent).value;
    // Exact unit bases and zero powers do not amplify base conversion loss.
    var unit = value && !value.symbol && !value.terms && value.power === 0 &&
      (value.num === value.den || value.num === -value.den);
    if (power === 0 || unit) return;
    var exponentError = inputError(exponent, power);
    if (numeric < 0 && exponentError) throw Error('Unresolved exponent parity');
    var sensitivity = Math.abs(power / numeric) * error + Math.abs(Math.log(Math.abs(numeric))) * exponentError;
    if (sensitivity > 1e-10) throw Error('Unresolved power precision');
  }
}

// Domain boundaries need the same cancellation check as division. Exact
// zero is valid for a root, but unresolved roundoff around zero is not.
export function domainValue(name, value, numeric, exponent) {
  subnormalInput(name, value, numeric, exponent);
  if (name === 'log' || name === 'sqrt') {
    numeric = denominatorValue(value, numeric);
    if (name === 'log') precision(name, value, numeric);
    if (name === 'log' ? numeric <= 0 : numeric < 0) throw Error('Invalid function domain');
  } else if (name === '^') {
    precision(name, value, numeric, exponent);
    var integer = exponent && !exponent.symbol && !exponent.terms &&
      exponent.power === 0 && exponent.num % exponent.den === 0n;
    if (!integer) {
      numeric = denominatorValue(value, numeric);
      if (numeric < 0) throw Error('Invalid power domain');
    }
  }
  return numeric;
}

// Recognise rational values at exact symbolic turns, never decimal angles
// merely close to them. Irrational turns retain the ordinary trig path.
function rationalTurn(name, angle) {
  if (!angle || angle.symbol || angle.terms || angle.power !== 1) return;
  if (name === 'tan') {
    if ((4n * angle.num) % angle.den) return;
    var quarter = Number((4n * angle.num / angle.den % 4n + 4n) % 4n);
    if (quarter === 2) throw Error('Undefined tangent');
    return [0, 1, undefined, -1][quarter];
  }
  if ((6n * angle.num) % angle.den) return;
  var sixth = Number((6n * angle.num / angle.den % 12n + 12n) % 12n);
  if (name === 'cos') sixth = (sixth + 3) % 12;
  return [0, 0.5, undefined, 1, undefined, 0.5, 0, -0.5, undefined, -1, undefined, -0.5][sixth];
}

function radicalTurn(name, angle) {
  if (!angle || angle.symbol || angle.terms || angle.power !== 1) return;
  var index;
  var radicand;
  var divisor;
  var sign;
  if (name !== 'tan' && (4n * angle.num) % angle.den === 0n) {
    index = Number((4n * angle.num / angle.den % 8n + 8n) % 8n);
    if (name === 'cos') index = (index + 2) % 8;
    if (index % 2) { radicand = 2; divisor = 2; sign = index < 4 ? 1 : -1; }
  }
  if ((6n * angle.num) % angle.den === 0n) {
    index = Number((6n * angle.num / angle.den % 12n + 12n) % 12n);
    if (name === 'cos') index = (index + 3) % 12;
    if (name === 'tan') {
      index %= 6;
      if ([1, 2, 4, 5].includes(index)) {
        radicand = 3;
        divisor = index === 1 || index === 5 ? 3 : 1;
        sign = index < 3 ? 1 : -1;
      }
    } else if ([2, 4, 8, 10].includes(index)) {
      radicand = 3; divisor = 2; sign = index < 6 ? 1 : -1;
    }
  }
  if (radicand) return operation('*', operation('sqrt', literal(radicand)), operation('/', literal(sign), literal(divisor)));
}

export function trigValue(name, angle, radians) {
  subnormalInput(name, angle, radians);
  var value = rationalTurn(name, angle);
  return value === undefined ? baseTrigValue(name, angle, radians) : value;
}

function scale(value) {
  return baseOperation('/', literal(String(value.num)), literal(String(value.den)));
}

export function operation(op, a, b) {
  if (!a) return;
  if (op === 'sin' || op === 'cos' || op === 'tan') {
    var value = rationalTurn(op, a);
    if (value !== undefined) return literal(value);
    var radical = radicalTurn(op, a);
    if (radical) return radical;
  }
  // Retain the principal root's operand. Squaring or multiplying identical
  // roots is exact even when their floating-point values are irrational.
  var exponent = b && !b.symbol && !b.terms && b.power === 0 && b.num % b.den === 0n ? b.num / b.den : null;
  if (a.root && op === '^' && exponent !== null && exponent % 2n === 0n && exponent >= -32n && exponent <= 32n) {
    return operation('*', operation('^', a.root, literal(Number(exponent / 2n))), baseOperation('^', scale(a), b));
  }
  if (a.root && b?.root && (op === '*' || op === '/') && b.num !== 0n) {
    var root = operation('sqrt', operation(op, a.root, b.root));
    return operation('*', root, baseOperation(op, scale(a), scale(b)));
  }
  var result = baseOperation(op, a, b);
  if (result) {
    var sources = (a.terms || [a]).concat(b ? b.terms || [b] : []);
    (result.terms || [result]).forEach(function (part) {
      if (!part.symbol) return;
      var original = sources.find(function (source) { return source.symbol === part.symbol; });
      if (original) {
        if (original.root) part.root = original.root;
        part.uncertainty = original.uncertainty;
      } else part.uncertainty = operationError(op, a, b, part.base);
    });
    if (op === 'sqrt' && result.symbol && exactNumber(a) > 0) result.root = a;
  }
  return result;
}
