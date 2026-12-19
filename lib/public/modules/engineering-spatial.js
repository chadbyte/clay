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
    var layer = { name:label, type:'points', points:[] };
    function segment(values, closed) {
      values = list(values, closed ? 301 : 300);
      check(values.length >= (closed ? 4 : 2));
      if (closed) {
        check(JSON.stringify(values[0]) === JSON.stringify(values.at(-1)));
        values = values.slice(0,-1);
      }
      var indices = values.map(function (point) {
        check(layer.points.length < 300);
        layer.points.push(point);
        return layer.points.length-1;
      });
      return indices;
    }
    if (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') {
      layer.type = 'polygon';
      layer.polygons = list(geometry.type === 'Polygon' ? [points] : points,12).map(function (polygon) {
        return list(polygon,12).map(function (ring) { return segment(ring,true); });
      });
    } else if (geometry.type === 'LineString' || geometry.type === 'MultiLineString') {
      layer.type = 'line';
      layer.lines = list(geometry.type === 'LineString' ? [points] : points,12).map(function (line) { return segment(line,false); });
    } else {
      check(geometry.type === 'Point' || geometry.type === 'MultiPoint');
      layer.points = geometry.type === 'Point' ? [points] : points;
    }
    return layer;
  });
}

function side(a, b, p) {
  return (b[0]-a[0])*(p[1]-a[1]) - (b[1]-a[1])*(p[0]-a[0]);
}

function opposite(a, b) {
  return a < 0 && b > 0 || a > 0 && b < 0;
}

function inRange(value, a, b) {
  return a <= b ? value >= a && value <= b : value >= b && value <= a;
}

function between(a, b, p) {
  return inRange(p[0],a[0],b[0]) && inRange(p[1],a[1],b[1]);
}

export function simpleRing(points) {
  var n = points.length;
  var area = typeof points[0][0] === 'bigint' ? 0n : 0;
  for (var i = 0; i < n; i++) {
    var a = points[i], b = points[(i+1)%n];
    check(a[0] !== b[0] || a[1] !== b[1]);
    area += side(points[0], a, b);
    for (var j = i + 2; j < n; j++) {
      if (i === 0 && j === n-1) continue;
      var c = points[j], d = points[(j+1)%n];
      var u = side(a,b,c), v = side(a,b,d), w = side(c,d,a), z = side(c,d,b);
      check(!(opposite(u,v) && opposite(w,z)) && (u || !between(a,b,c)) && (v || !between(a,b,d)) &&
        (w || !between(c,d,a)) && (z || !between(c,d,b)));
    }
  }
  check(!!area);
}

export function contains(points, p) {
  var inside = false;
  for (var i = 0; i < points.length; i++) {
    var a = points[i], b = points[(i+1)%points.length];
    if (!inRange(p[1],a[1],b[1])) continue;
    var cross = side(a,b,p);
    if (!cross && between(a,b,p)) return true;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && (cross > 0) === (b[1] > a[1])) inside = !inside;
  }
  return inside;
}

export function onBoundary(ring, point) {
  return ring.some(function (a,i) {
    var b = ring[(i+1)%ring.length];
    if (!between(a,b,point)) return false;
    var u = (b[0]-a[0])*(point[1]-a[1]);
    var v = (b[1]-a[1])*(point[0]-a[0]);
    if (typeof u === 'bigint') return u === v;
    return Math.abs(u-v) <= 8 * Number.EPSILON * (Math.abs(u)+Math.abs(v));
  });
}

export function polygonContains(rings, point) {
  if (rings.some(function (ring) { return onBoundary(ring,point); })) return true;
  return contains(rings[0],point) && !rings.slice(1).some(function (ring) { return contains(ring,point); });
}

export function validatePolygons(polygons) {
  var all = polygons.flat();
  all.forEach(simpleRing);
  all.forEach(function (ring,i) {
    all.slice(i+1).forEach(function (other) {
      ring.forEach(function (a,k) {
        var b = ring[(k+1)%ring.length];
        other.forEach(function (c,j) {
          var d = other[(j+1)%other.length];
          var u=side(a,b,c), v=side(a,b,d), w=side(c,d,a), z=side(c,d,b);
          check(!(opposite(u,v) && opposite(w,z)) && (u || !between(a,b,c)) && (v || !between(a,b,d)) &&
            (w || !between(c,d,a)) && (z || !between(c,d,b)));
        });
      });
    });
  });
  polygons.forEach(function (rings,i) {
    rings.slice(1).forEach(function (hole,j) {
      check(contains(rings[0],hole[0]));
      rings.slice(1).forEach(function (other,k) { if(j!==k) check(!contains(other,hole[0])); });
    });
    polygons.forEach(function (other,j) { if(i!==j) check(!polygonContains(other,rings[0][0])); });
  });
}
