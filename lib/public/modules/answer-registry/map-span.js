// Compare supplied decimal endpoints before projection can round either one.
function decimal(value) {
  var parts = String(value).split('e');
  var places = (parts[0].split('.')[1] || '').length - Number(parts[1] || 0);
  return { digits:BigInt(parts[0].replace('.', '')), places };
}

export function withinSpan(spec, degrees) {
  // All points in a UTM input must belong to the same six-degree zone.
  var crs = spec.crs || 'EPSG:4326';
  if (crs !== 'EPSG:4326' && crs !== 'EPSG:3857') return true;
  var min = Infinity, max = -Infinity;
  function visit(values, depth) {
    if (!Array.isArray(values) || !values.length || depth > 3) throw Error('Invalid engineering data');
    if (Array.isArray(values[0])) {
      values.forEach(function (part) { visit(part, depth + 1); });
      return;
    }
    if (!Number.isFinite(values[0])) throw Error('Invalid engineering data');
    min = Math.min(min, values[0]);
    max = Math.max(max, values[0]);
  }
  if (spec.layers) spec.layers.forEach(function (layer) { visit(layer.points,0); });
  else spec.geojson.features.forEach(function (feature) { visit(feature.geometry.coordinates,0); });
  var west = decimal(min), east = decimal(max);
  var limit = decimal(crs === 'EPSG:3857' ? Math.PI * 6378137 : degrees);
  var scale = Math.max(west.places,east.places,limit.places);
  function scaled(n) { return n.digits * 10n ** BigInt(scale - n.places); }
  return scaled(east) - scaled(west) <= scaled(limit);
}
