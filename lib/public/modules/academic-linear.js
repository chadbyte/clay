import { rationalNumber } from './answer-trig.js';

// Bounded rational elimination keeps determinant and inverse rank decisions
// consistent. Treat each supplied number's decimal spelling as its value.
var bitLimit = 32768;
function fraction(n, d) {
  if (!d) throw Error('Singular matrix');
  if (!n) return [0n, 1n];
  var a = n < 0n ? -n : n;
  var b = d < 0n ? -d : d;
  if (a.toString(2).length > bitLimit || b.toString(2).length > bitLimit) throw Error('Matrix arithmetic exceeds precision budget');
  while (b) {
    var next = a % b;
    a = b;
    b = next;
  }
  if (d < 0n) a = -a;
  return [n / a, d / a];
}
function decimal(value) {
  var parts = String(value).toLowerCase().split('e');
  var places = (parts[0].split('.')[1] || '').length;
  var power = Number(parts[1] || 0) - places;
  return fraction(BigInt(parts[0].replace('.', '')) * 10n ** BigInt(Math.max(0, power)),
    10n ** BigInt(Math.max(0, -power)));
}
function product(a, b) { return fraction(a[0] * b[0], a[1] * b[1]); }
function quotient(a, b) { return fraction(a[0] * b[1], a[1] * b[0]); }
function difference(a, b) { return fraction(a[0] * b[1] - b[0] * a[1], a[1] * b[1]); }

function number(value) {
  if (!value[0]) return 0;
  var result = rationalNumber(value[0], value[1]);
  if (!Number.isFinite(result) || result === 0) throw Error('Matrix result is not representable');
  return result;
}

function verify(left, right) {
  for (var i = 0; i < left.length; i++) {
    for (var j = 0; j < left.length; j++) {
      var sum = 0, correction = 0;
      for (var k = 0; k < left.length; k++) {
        var term = left[i][k] * right[k][j] - correction;
        var next = sum + term;
        correction = (next - sum) - term;
        sum = next;
      }
      if (!Number.isFinite(sum) || Math.abs(sum - Number(i === j)) > 1e-8) {
        throw Error('Inverse cannot be verified at display precision');
      }
    }
  }
}

export function linear(matrix, inverse) {
  var size = matrix.length;
  var rows = matrix.map(function (row, i) {
    var values = row.map(decimal);
    if (inverse) {
      for (var j = 0; j < size; j++) values.push([BigInt(i === j), 1n]);
    }
    return values;
  });
  var determinant = [1n, 1n];
  for (var column = 0; column < size; column++) {
    var pivot = column;
    while (pivot < size && rows[pivot][column][0] === 0n) pivot++;
    if (pivot === size) {
      if (inverse) throw Error('Singular matrix');
      return 0;
    }
    if (pivot !== column) {
      var swapped = rows[column];
      rows[column] = rows[pivot];
      rows[pivot] = swapped;
      determinant = [-determinant[0], determinant[1]];
    }
    var value = rows[column][column];
    determinant = product(determinant, value);
    if (inverse) rows[column] = rows[column].map(function (cell) { return quotient(cell, value); });
    for (var i = inverse ? 0 : column + 1; i < size; i++) {
      if (i === column || !rows[i][column][0]) continue;
      var scale = inverse ? rows[i][column] : quotient(rows[i][column], value);
      for (var j = column; j < rows[i].length; j++) {
        rows[i][j] = difference(rows[i][j], product(scale, rows[column][j]));
      }
    }
  }
  if (!inverse) return number(determinant);
  var result = rows.map(function (row) { return row.slice(size).map(number); });
  verify(matrix, result);
  verify(result, matrix);
  return result;
}

// Round once per output cell, after all exact products or sums are combined.
export function matrixArithmetic(left, right, operation) {
  function bounded(matrix) {
    return Array.isArray(matrix) && matrix.length > 0 && matrix.length <= 16 &&
      matrix.every(function (row) {
        return Array.isArray(row) && row.length > 0 && row.length <= 16 &&
          row.length === matrix[0].length && row.every(Number.isFinite);
      });
  }
  if (!bounded(left) || !bounded(right)) throw Error('Invalid matrix');
  if (['multiply', 'add', 'subtract'].indexOf(operation) < 0) throw Error('Invalid matrix operation');
  if (operation === 'multiply' ? left[0].length !== right.length :
      left.length !== right.length || left[0].length !== right[0].length) throw Error('Incompatible dimensions');
  var a = left.map(function (row) { return row.map(decimal); });
  var b = right.map(function (row) { return row.map(decimal); });
  return a.map(function (row, i) {
    return (operation === 'multiply' ? b[0] : row).map(function (_, j) {
      if (operation !== 'multiply') {
        var cell = b[i][j];
        return number(difference(row[j], operation === 'subtract' ? cell : [-cell[0], cell[1]]));
      }
      var total = [0n, 1n];
      row.forEach(function (cell, k) {
        var term = product(cell, b[k][j]);
        total = difference(total, [-term[0], term[1]]);
      });
      return number(total);
    });
  });
}

// Preserve cancellation in both components and round only the final result.
export function complexArithmetic(values, operator) {
  if (!Array.isArray(values) || values.length !== 2 || !values.every(function (pair) {
    return Array.isArray(pair) && pair.length === 2 && pair.every(function (value) {
      return Number.isFinite(value) && Math.abs(value) <= 1e12;
    });
  })) throw Error('Invalid complex values');
  var a = decimal(values[0][0]), b = decimal(values[0][1]);
  var c = decimal(values[1][0]), d = decimal(values[1][1]);
  function sum(left, right) { return difference(left, [-right[0], right[1]]); }
  var real, imaginary;
  if (operator === '+' || operator === '-') {
    real = operator === '+' ? sum(a, c) : difference(a, c);
    imaginary = operator === '+' ? sum(b, d) : difference(b, d);
  } else if (operator === '*') {
    real = difference(product(a, c), product(b, d));
    imaginary = sum(product(a, d), product(b, c));
  } else if (operator === '/') {
    var denominator = sum(product(c, c), product(d, d));
    if (!denominator[0]) throw Error('Division by zero');
    real = quotient(sum(product(a, c), product(b, d)), denominator);
    imaginary = quotient(difference(product(b, c), product(a, d)), denominator);
  } else throw Error('Invalid complex operator');
  return [number(real), number(imaginary)];
}


// Exact decimal vectors avoid cancellation before scale-safe measurements.
function vector(points, first, origin) {
  if (!Array.isArray(points) || !points.every(function (point) {
    return Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
  })) throw Error('Invalid coordinates');
  return points[first].map(function (value, i) {
    return difference(decimal(value), decimal(points[origin][i]));
  });
}

export function pointDistance(points) {
  if (!Array.isArray(points) || points.length !== 2) throw Error('Invalid points');
  var delta = vector(points, 0, 1).map(number);
  var result = Math.hypot(delta[0], delta[1]);
  if (!Number.isFinite(result)) throw Error('Unrepresentable distance');
  return result;
}

export function pointAngle(points) {
  if (!Array.isArray(points) || points.length !== 3) throw Error('Invalid points');
  var u = vector(points, 0, 1), v = vector(points, 2, 1);
  if (!u.some(function (value) { return value[0] !== 0n; }) ||
      !v.some(function (value) { return value[0] !== 0n; })) throw Error('Undefined angle');
  var cross = difference(product(u[0], v[1]), product(u[1], v[0]));
  var yy = product(u[1], v[1]);
  var dot = difference(product(u[0], v[0]), [-yy[0], yy[1]]);
  if (!cross[0]) return dot[0] < 0n ? 180 : 0;
  if (!dot[0]) return 90;
  var absoluteCross = [cross[0] < 0n ? -cross[0] : cross[0], cross[1]];
  var absoluteDot = [dot[0] < 0n ? -dot[0] : dot[0], dot[1]];
  var scale = difference(absoluteCross, absoluteDot)[0] > 0n ? absoluteCross : absoluteDot;
  var result = Math.atan2(number(quotient(absoluteCross, scale)), number(quotient(dot, scale))) * 180 / Math.PI;
  // Only an exactly zero cross product can describe a straight angle.
  return result === 180 ? 180 - 180 * Number.EPSILON : result;
}

// Subtract coordinates before multiplying in exact decimal arithmetic.
// A small nonzero area is not collinearity, regardless of display rounding.
export function triangleArea(points) {
  if (!Array.isArray(points) || points.length !== 3) throw Error('Invalid vertices');
  return polygonArea(points);
}

export function polygonArea(points) {
  if (!Array.isArray(points) || points.length < 3 || points.length > 20 || !points.every(function (point) {
    return Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
  })) throw Error('Invalid vertices');
  var rows = points.map(function (point) { return point.map(decimal); });
  var relative = rows.map(function (row) {
    return row.map(function (value, i) { return difference(value, rows[0][i]); });
  });
  var cross = [0n, 1n];
  for (var i = 1; i < relative.length - 1; i++) {
    var u = relative[i], v = relative[i + 1];
    var term = difference(product(u[0], v[1]), product(v[0], u[1]));
    cross = difference(cross, [-term[0], term[1]]);
  }
  return Math.abs(number(quotient(cross, [2n, 1n])));
}

// Convert the supplied decimal value before rounding, avoiding intermediate
// underflow in the vendor unit normalisation. Subnormals must round-trip.
export function convertUnits(value, fromScale, toScale) {
  if (![value, fromScale, toScale].every(Number.isFinite) || fromScale <= 0 || toScale <= 0) {
    throw Error('Invalid conversion');
  }
  if (fromScale === toScale || value === 0) return value;
  var exact = quotient(product(decimal(value), decimal(fromScale)), decimal(toScale));
  var result = number(exact);
  if (Math.abs(result) < 2 ** -1022 && difference(decimal(result), exact)[0] !== 0n) {
    throw Error('Unit conversion exceeds subnormal precision');
  }
  return result;
}

// Compare decimal spellings before a coordinate reaches the numeric board.
// Exponents and trailing zeros can vary without changing the supplied value.
export function coordinateNumber(text) {
  if (typeof text !== 'string' || text.length > 128 ||
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null;
  function spelling(value) {
    var parts = value.toLowerCase().split('e');
    var places = (parts[0].split('.')[1] || '').length;
    var negative = parts[0][0] === '-';
    var digits = parts[0].replace(/^[+-]/, '').replace('.', '').replace(/^0+/, '');
    if (!digits) return '0';
    var trailing = (digits.match(/0+$/) || [''])[0].length;
    var power = BigInt(parts[1] || '0') - BigInt(places) + BigInt(trailing);
    return (negative ? '-' : '') + digits.slice(0, digits.length - trailing) + 'e' + power;
  }
  var value = Number(text);
  return Number.isFinite(value) && spelling(text) === spelling(String(value)) ? value : null;
}

export function polynomialDerivative(coefficients) {
  if (!Array.isArray(coefficients) || !coefficients.length || coefficients.length > 25 ||
      !coefficients.every(function (value) { return Number.isFinite(value) && Math.abs(value) <= 1e9; })) {
    throw Error('Invalid polynomial');
  }
  return coefficients.slice(1).map(function (value, i) {
    return number(product(decimal(value), [BigInt(i + 1), 1n]));
  });
}
