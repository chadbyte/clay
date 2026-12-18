export function bind(spec, api) {
  if (spec.kind !== 'cad') return spec;
  if (!Array.isArray(spec.parts) || spec.parts.length > 12) throw Error('Invalid CAD parts');
  var parts = spec.parts.map(function (part) {
    if (!Array.isArray(part.size) || part.size.length !== 3) throw Error('Invalid CAD size');
    var linkedAxes = part.size.map(function (value) { return !Number.isFinite(value); });
    var size = part.size.map(function (value) { return api.resolve(value, 1, 1000, true); });
    return { ...part, size, linkedAxes };
  });
  return { ...spec, parts };
}

export function choices(spec) { return spec.kind === 'cad' && spec.parts; }
