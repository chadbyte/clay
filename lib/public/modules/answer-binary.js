// Count multiples of the smallest binary64 value. Differences and
// products can then be accumulated exactly before scene or map scaling.
export function ticks(value) {
  var view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0,Math.abs(value));
  var bits = view.getBigUint64(0);
  var exponent = bits >> 52n;
  var fraction = bits & ((1n << 52n) - 1n);
  var magnitude = exponent ? ((1n << 52n) + fraction) << (exponent - 1n) : fraction;
  return value < 0 ? -magnitude : magnitude;
}
