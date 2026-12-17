import { check, list } from './engineering-utils.js';

// Measurements use geographic coordinates. The displayed edges and point
// containment use the same straight segments in the projected map.
export function featureLayers(collection) {
  check(collection && collection.type === 'FeatureCollection');
  return list(collection.features, 12).map(function (feature, i) {
    check(feature.type === 'Feature' && feature.geometry);
    var geometry = feature.geometry;
    var points = geometry.coordinates;
    var properties = feature.properties || {};
    var label = properties.layer || properties.name || 'Layer ' + (i + 1);
    if (geometry.type === 'Point') points = [points];
    else if (geometry.type === 'Polygon') {
      check(Array.isArray(points) && points.length === 1);
      points = list(points[0], 301);
      check(points.length >= 4 && points[0][0] === points.at(-1)[0] && points[0][1] === points.at(-1)[1]);
      points = points.slice(0, -1);
    } else check(geometry.type === 'MultiPoint' || geometry.type === 'LineString');
    return { name:label, type:geometry.type === 'Polygon' ? 'polygon' : geometry.type === 'LineString' ? 'line' : 'points', points:points };
  });
}

function side(a, b, p) {
  return (b[0]-a[0])*(p[1]-a[1]) - (b[1]-a[1])*(p[0]-a[0]);
}

function between(a, b, p) {
  return p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]) &&
    p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1]);
}

export function simpleRing(points) {
  var n = points.length;
  var area = 0;
  for (var i = 0; i < n; i++) {
    var a = points[i], b = points[(i+1)%n];
    check(a[0] !== b[0] || a[1] !== b[1]);
    area += side(points[0], a, b);
    for (var j = i + 2; j < n; j++) {
      if (i === 0 && j === n-1) continue;
      var c = points[j], d = points[(j+1)%n];
      var u = side(a,b,c), v = side(a,b,d), w = side(c,d,a), z = side(c,d,b);
      check(!(u*v < 0 && w*z < 0) && (u || !between(a,b,c)) && (v || !between(a,b,d)) &&
        (w || !between(c,d,a)) && (z || !between(c,d,b)));
    }
  }
  check(area !== 0);
}

export function contains(points, p) {
  var inside = false;
  for (var i = 0; i < points.length; i++) {
    var a = points[i], b = points[(i+1)%points.length];
    var cross = side(a,b,p);
    if (!cross && between(a,b,p)) return true;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && (cross > 0) === (b[1] > a[1])) inside = !inside;
  }
  return inside;
}
