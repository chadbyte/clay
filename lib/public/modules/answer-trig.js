// Only recognise exact quarter turns derived from symbolic pi. Decimal radians
// near a pole keep their normal floating-point behaviour. Bound intermediate
// fractions so nested powers cannot create unbounded integers.
var limit = 1n << 2048n;
function term(num, den, power) {
  if (!den || num >= limit || num <= -limit || den >= limit || den <= -limit || Math.abs(power) > 32) return;
  if (!num) return { num: 0n, den: 1n, power: 0 };
  var a = num < 0n ? -num : num;
  var b = den < 0n ? -den : den;
  while (b) {
    var next = a % b;
    a = b;
    b = next;
  }
  if (den < 0n) a = -a;
  return { num: num / a, den: den / a, power: power };
}

export function literal(value) {
  if (value === 'e') return symbolic('e');
  if (value === 'pi') return term(1n, 1n, 1);
  if (typeof value === 'number' && !Number.isFinite(value)) return;
  var parts = String(value).toLowerCase().split('e');
  var fraction = parts[0].split('.')[1] || '';
  var scale = Number(parts[1] || 0) - fraction.length;
  if (Math.abs(scale) > 512) return;
  var digits = BigInt(parts[0].replace('.', ''));
  return term(digits * 10n ** BigInt(Math.max(scale, 0)), 10n ** BigInt(Math.max(-scale, 0)), 0);
}

// Convert bounded rationals without overflowing either integer first.
// Round the binary significand once, including at the subnormal boundary.
export function rationalNumber(num, den) {
  if (!num) return 0;
  var negative = num < 0n;
  var n = negative ? -num : num;
  var exponent = n.toString(2).length - den.toString(2).length;
  if (exponent >= 0 ? n < (den << BigInt(exponent)) : (n << BigInt(-exponent)) < den) exponent--;
  var shift = Math.max(-1074, exponent - 52);
  var top = shift < 0 ? n << BigInt(-shift) : n;
  var bottom = shift > 0 ? den << BigInt(shift) : den;
  var integer = top / bottom;
  var remainder = top % bottom;
  if (2n * remainder > bottom || (2n * remainder === bottom && integer % 2n)) integer++;
  var result = Number(integer) * 2 ** shift;
  return negative ? -result : result;
}

function root(n) {
  if (n < 0n) return;
  if (n < 2n) return n;
  var x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    var next = (x + n / x) / 2n;
    if (next >= x) return x * x === n ? x : undefined;
    x = next;
  }
}

// Represent an unknown function value by its operation and exact operands.
// This permits additive cancellation without asserting that two rounded
// results are equal. Numeric evaluation still checks every operand's domain.
function signature(value) {
  return (value.terms || [value]).map(function (part) {
    return part.num + '/' + part.den + ':' + part.power + ':' + (part.symbol || '');
  }).join(';');
}

// Evaluate only the terms left after cancellation. A large cancelled pair
// may have erased even an unrelated irrational term in the original sum.
function reducedValue(value) {
  if (value.terms) return value.terms.reduce(function (sum, t) { return sum + reducedValue(t); }, 0);
  return rationalNumber(value.num, value.den) * (value.symbol ? value.base : Math.PI ** value.power);
}

// Precision belongs to each surviving symbolic subtree, not the magnitude
// of the final sum. Scaling, offsets and nested functions cannot restore
// information already lost by an opaque operation. Exact cancellation can.
function unresolved(value) {
  if (!value) return false;
  if (value.terms) return value.terms.some(unresolved);
  return !!value.unresolved || !!value.symbol && Math.abs(reducedValue(value)) > Number.MAX_SAFE_INTEGER;
}

function symbolic(op, a, b) {
  var key = op;
  if (a) key += '(' + signature(a) + (b ? ',' + signature(b) : '') + ')';
  if (key.length > 4096) return;
  var x = a && reducedValue(a), y = b && reducedValue(b);
  var base = op === 'e' ? Math.E : op === '*' ? x * y : op === '/' ? x / y :
    op === '^' ? Math.pow(x, y) :
    op === 'sin' || op === 'cos' || op === 'tan' ? trigValue(op, a, x) : Math[op](x);
  var trig = op === 'sin' || op === 'cos' || op === 'tan';
  var uncertain = !trig && (unresolved(a) || unresolved(b) || roundedInput(a) || roundedInput(b) ||
    Math.abs(x) > Number.MAX_SAFE_INTEGER || Math.abs(y) > Number.MAX_SAFE_INTEGER ||
    Math.abs(base) > Number.MAX_SAFE_INTEGER);
  return { num:1n, den:1n, power:0, symbol:key, base:base, unresolved:uncertain };
}

function coefficient(value, source) {
  if (value && value.num && source.symbol) {
    value.symbol = source.symbol;
    value.base = source.base;
    value.unresolved = source.unresolved;
  }
  return value;
}

// Keep unlike powers separate until later terms cancel. Limit the number
// of powers and distribute only over scalar or single-power factors.
function combine(parts) {
  var sums = new Map();
  for (var part of parts) {
    if (!part) return;
    var key = part.symbol || part.power;
    var prev = sums.get(key);
    if (prev) part = coefficient(term(prev.num * part.den + part.num * prev.den, prev.den * part.den, part.power), part);
    if (!part) return;
    if (part.num) sums.set(key, part);
    else if (prev) sums.delete(key);
  }
  if (sums.size > 8) return;
  if (!sums.size) return literal(0);
  var terms = Array.from(sums.values());
  return terms.length === 1 ? terms[0] : { terms: terms };
}

export function operation(op, a, b) {
  if (!a) return;
  if (op === 'negate') {
    if (a.terms) return combine(a.terms.map(function (t) { return operation(op, t); }));
    return coefficient(term(-a.num, a.den, a.power), a);
  }
  if (op === '+' || op === '-') {
    if (!b) return;
    var rhs = op === '-' ? operation('negate', b) : b;
    if (rhs) return combine((a.terms || [a]).concat(rhs.terms || [rhs]));
    return;
  }
  if (op === 'sin' || op === 'cos' || op === 'tan') {
    var value = exactTrig(op, a);
    return value === undefined ? symbolic(op, a) : literal(value);
  }
  // Absolute value preserves a sum when its terms prove the sign. Do not
  // collapse a large symbolic turn and its small offset into one float.
  if (op === 'abs' && a.terms && a.terms.every(function (t) { return !t.symbol; })) {
    if (a.terms.every(function (t) { return t.num >= 0n; })) return a;
    if (a.terms.every(function (t) { return t.num <= 0n; })) return operation('negate', a);
  }
  if (op === 'exp' || op === 'log' || op === 'abs' || op === 'sqrt') {
    if (!a.symbol && !a.terms) {
      if (op === 'exp' && a.num === 0n) return literal(1);
      if (op === 'log' && a.power === 0 && a.num === a.den) return literal(0);
      if (op === 'abs') return a.num < 0n ? term(-a.num, a.den, a.power) : a;
      if (op === 'sqrt' && !(a.power % 2)) {
        var num = root(a.num), den = root(a.den);
        if (num !== undefined && den !== undefined) return term(num, den, a.power / 2);
      }
    }
    return symbolic(op, a);
  }
  if (!b) return;
  if (op === '*' && !a.terms && !a.symbol && (b.terms || b.symbol)) return operation(op, b, a);
  if ((op === '*' || op === '/') && !b.terms && !b.symbol) {
    if (a.terms) return combine(a.terms.map(function (t) { return operation(op, t, b); }));
    if (!a.symbol || b.power === 0) {
      var result = op === '*' ? term(a.num * b.num, a.den * b.den, a.power + b.power) :
        term(a.num * b.den, a.den * b.num, a.power - b.power);
      return coefficient(result, a);
    }
  }
  if (op === '^' && !b.symbol && !b.terms && !b.power && b.num === b.den) return a;
  if (op === '^' && !a.symbol && !a.terms && a.power === 0 &&
      !b.symbol && !b.terms && b.power === 0 && b.den === 1n) {
    if (a.num === a.den) return literal(1);
    if (a.num === -a.den) return literal(b.num % 2n === 0n ? 1 : -1);
  }
  if (a.symbol || b.symbol || a.terms || b.terms) return symbolic(op, a, b);
  if (op === '^' && !b.power && b.den === 1n && b.num >= -2048n && b.num <= 2048n && (b.num <= 32n || a.den === 1n)) {
    var exponent = b.num < 0n ? -b.num : b.num;
    // Stay inside the existing integer budget before allocating powers.
    var bits = Math.max(a.num.toString(2).replace('-', '').length, a.den.toString(2).length);
    if (BigInt(bits) * exponent > 2048n || Math.abs(a.power * Number(exponent)) > 32) return symbolic(op, a, b);
    var top = a.num ** exponent, bottom = a.den ** exponent;
    return b.num < 0n ? term(bottom, top, -a.power * Number(exponent)) :
      term(top, bottom, a.power * Number(exponent));
  }
  if (op === '^') return symbolic(op, a, b);
}

export function exactTrig(name, angle) {
  if (angle?.num === 0n) return name === 'cos' ? 1 : 0;
  if (angle?.power !== 1 || (2n * angle.num) % angle.den) return;
  var quadrant = (Number((2n * angle.num / angle.den) % 4n) + 4) % 4;
  if (name === 'tan' && quadrant % 2) throw Error('Undefined tangent');
  if (name === 'tan') return 0;
  if (name === 'sin') return [0, 1, 0, -1][quadrant];
  if (name === 'cos') return [1, 0, -1, 0][quadrant];
}

// Record loss at an opaque operation's inputs even when its output is
// small. Keep it as metadata so identical symbolic terms can still cancel.
function roundedInput(value) {
  if (!value) return false;
  try {
    if (value.terms) value.terms.reduce(function (sum, t) { return addResidual(sum, residual(t)); }, 0);
    else residual(value);
    return false;
  } catch (error) {
    return true;
  }
}

function addResidual(a, b) {
  var sum = a + b;
  var portion = sum - a;
  var lost = (a - (sum - portion)) + (b - portion);
  if (!Number.isFinite(sum) || Math.abs(lost) > 1e-12) throw Error('Unresolved symbolic angle');
  return sum;
}

// Compare an exact rational residual with the actual binary64 value before
// using it as radians. Small ordinary rounding is allowed; erased offsets
// larger than a trillionth of a radian must not become a confident result.
function residual(value) {
  var result = reducedValue(value);
  if (!value.symbol && !value.terms && value.power === 0 && Number.isFinite(result)) {
    var bytes = new DataView(new ArrayBuffer(8));
    bytes.setFloat64(0, result);
    var bits = bytes.getBigUint64(0);
    var exponent = Number((bits >> 52n) & 2047n);
    var mantissa = bits & ((1n << 52n) - 1n);
    if (exponent) mantissa += 1n << 52n;
    if (bits >> 63n) mantissa = -mantissa;
    var shift = (exponent || 1) - 1075;
    var top = mantissa << BigInt(Math.max(shift, 0));
    var bottom = 1n << BigInt(Math.max(-shift, 0));
    var difference = value.num * bottom - top * value.den;
    if (difference) {
      var error = Math.abs(rationalNumber(difference, value.den * bottom));
      if (!Number.isFinite(error) || error > 1e-12) throw Error('Unresolved symbolic angle');
    }
  }
  return result;
}

// Evaluate small offsets separately from the quarter turn. Adding them
// directly to Math.PI can erase the offset or reverse its sign.
export function trigValue(name, angle, radians) {
  if (unresolved(angle)) throw Error('Unresolved symbolic angle');
  var exact = exactTrig(name, angle);
  if (exact !== undefined) return exact;
  // Split off whole quarter turns while the coefficient of pi is exact.
  // Converting the full angle first would swallow both the fractional turn
  // and any smaller independent terms, including nested function results.
  var terms = angle?.terms;
  var turn = terms ? terms.find(function (t) { return t.power === 1; }) :
    angle?.power === 1 ? angle : null;
  var quadrant = 0;
  if (turn) {
    var twice = turn.num * 2n;
    var nearest = (twice + (twice < 0n ? -1n : 1n) * (turn.den / 2n)) / turn.den;
    quadrant = Number(nearest % 4n);
    var remainder = twice - nearest * turn.den;
    radians = Math.PI * (Number(remainder) / Number(turn.den)) / 2;
    if (terms) {
      for (var t of terms) {
        if (t !== turn) radians = addResidual(radians, residual(t));
      }
    }
    if (!Number.isFinite(radians)) throw Error('Unresolved symbolic angle');
  } else if (angle) {
    var reduced = terms ? terms.reduce(function (sum, t) { return addResidual(sum, residual(t)); }, 0) : residual(angle);
    if (Number.isFinite(reduced)) radians = reduced;
  }
  if (Math.abs(radians) > Number.MAX_SAFE_INTEGER) throw Error('Unresolved symbolic angle');
  // Test uncertainty against the residual angle. An exact quarter turn
  // contributes no rounding error, even when its coefficient is enormous.
  if ((!angle || angle.symbol || terms?.some(function (t) { return t.symbol; })) && radians) {
    var quarters = Math.round(radians / (Math.PI / 2));
    var distance = Math.abs(radians - quarters * (Math.PI / 2));
    var odd = (quarters + quadrant) % 2 !== 0;
    var ambiguous = name === 'tan' || (name === 'cos' ? odd : !odd);
    if (ambiguous && distance <= Math.abs(radians) * Number.EPSILON) {
      throw Error('Unresolved symbolic angle');
    }
  }
  if (name === 'tan' && quadrant % 2 && !radians) throw Error('Undefined tangent');
  return quadrant ? shifted(name, quadrant, radians) : Math[name](radians);
}

function shifted(name, quarters, delta) {
  var quadrant = (quarters + 4) % 4;
  var sine = [0, 1, 0, -1][quadrant];
  var cosine = [1, 0, -1, 0][quadrant];
  if (name === 'tan') return sine ? -1 / Math.tan(delta) : Math.tan(delta);
  if (name === 'sin') return sine ? sine * Math.cos(delta) : cosine * Math.sin(delta);
  return sine ? -sine * Math.sin(delta) : cosine * Math.cos(delta);
}
