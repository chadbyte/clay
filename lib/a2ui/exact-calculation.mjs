// Work in bounded decimal rationals until the complete operation is known.
// Round the final rational once to a finite, non-underflowing binary Number.
var limit = 1n << 32768n;
function fraction(n, d) {
  if (!d) throw Error('Division by zero.');
  if (d < 0n) { n = -n; d = -d; }
  var a = n < 0n ? -n : n, b = d;
  while (b) { var next = a % b; a = b; b = next; }
  n /= a;
  d /= a;
  if (n >= limit || n <= -limit || d >= limit) throw Error('Calculation exceeds exact arithmetic limits.');
  return {n:n,d:d};
}
function decimal(value) {
  var parts = String(value).toLowerCase().split('e');
  var digits = parts[0].split('.')[1] || '';
  var power = Number(parts[1] || 0) - digits.length;
  var n = BigInt(parts[0].replace('.', ''));
  return fraction(n * 10n ** BigInt(Math.max(0,power)), 10n ** BigInt(Math.max(0,-power)));
}
function rounded(value) {
  if (!value.n) return 0;
  var negative = value.n < 0n;
  var n = negative ? -value.n : value.n, d = value.d;
  var exponent = n.toString(2).length - d.toString(2).length;
  if (exponent >= 0 ? n < (d << BigInt(exponent)) : (n << BigInt(-exponent)) < d) exponent--;
  var shift = Math.max(-1074, exponent - 52);
  var top = shift < 0 ? n << BigInt(-shift) : n;
  var bottom = shift > 0 ? d << BigInt(shift) : d;
  var integer = top / bottom, remainder = top % bottom;
  if (2n * remainder > bottom || (2n * remainder === bottom && integer % 2n)) integer++;
  var result = Number(integer) * 2 ** shift;
  if (negative) result = -result;
  if (!Number.isFinite(result) || !result) throw Error('Calculation has no representable result.');
  return result;
}
export function calculate(args) {
  var values = args.values;
  if (!Array.isArray(values) || !values.length || values.length > 30 || !values.every(Number.isFinite) ||
      !['add','subtract','multiply','divide','min','max'].includes(args.operation)) throw Error('Invalid calculation.');
  if (args.operation === 'min') return Math.min(...values);
  if (args.operation === 'max') return Math.max(...values);
  var result = decimal(values[0]);
  values.slice(1).forEach(function (value) {
    var right = decimal(value);
    switch (args.operation) {
      case 'add': result = fraction(result.n * right.d + right.n * result.d, result.d * right.d); break;
      case 'subtract': result = fraction(result.n * right.d - right.n * result.d, result.d * right.d); break;
      case 'multiply': result = fraction(result.n * right.n, result.d * right.d); break;
      case 'divide': result = fraction(result.n * right.d, result.d * right.n); break;
    }
  });
  return rounded(result);
}
