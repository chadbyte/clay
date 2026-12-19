// Probe between samples at two different fractions to detect aliasing. Refuse
// uncertain curves instead of interpolating across an unresolved interval.
export function sampleCurve(fn, a, b, bounds) {
  var remaining = 12000;
  var rows = [];
  function point(x) {
    if (--remaining < 0) throw Error('Plot resolution exceeded');
    return {
      x: x,
      y: fn(x)
    };
  }
  function segment(left, right, depth) {
    var span = right.x - left.x;
    var middle = point(left.x + span / 2);
    var probe = point(left.x + span * 0.3819660112501051);
    var enclosure = bounds && bounds(left.x, right.x);
    var sampled = [left.y, right.y, middle.y, probe.y];
    var spread = Math.max.apply(null, sampled) - Math.min.apply(null, sampled);
    if (enclosure && enclosure[1] - enclosure[0] > Math.max(spread * 100, 0.05 * Math.max(1, ...sampled.map(Math.abs)))) {
      throw Error('Unresolved feature; narrow the plot interval');
    }
    var scale = Math.max(Math.abs(left.y), Math.abs(right.y), Math.abs(middle.y), Math.abs(probe.y));
    var error = Math.max(Math.abs(middle.y - (left.y + right.y) / 2), Math.abs(probe.y - left.y - (right.y - left.y) * 0.3819660112501051));
    if (error > Math.max(scale * 0.005, tolerance)) {
      if (depth >= 12 || middle.x === left.x || middle.x === right.x) throw Error('Unresolved curve');
      segment(left, middle, depth + 1);
      segment(middle, right, depth + 1);
    } else rows.push(right);
  }
  var initial = Array.from({
    length: 201
  }, function (_, i) {
    return point(i === 200 ? b : a + (b - a) * i / 200);
  });
  var ys = initial.map(function (p) {
    return p.y;
  });
  var tolerance = (Math.max.apply(null, ys) - Math.min.apply(null, ys)) * 0.0001;
  rows.push(initial[0]);
  for (var i = 1; i < initial.length; i++) segment(initial[i - 1], initial[i], 0);
  return rows;
}
