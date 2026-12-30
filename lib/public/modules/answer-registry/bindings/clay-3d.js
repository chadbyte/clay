export function bind(spec, api) {
  var objects = spec.objects.map(function (shape) {
    var copy = { ...shape };
    if (shape.size) copy.size = shape.size.map(function (n) { return api.resolve(n, 0.001, 1000); });
    if (shape.position) copy.position = shape.position.map(function (n) { return api.resolve(n, -1000, 1000); });
    return copy;
  });
  return { ...spec, objects };
}

export function choices(spec) { return spec.objects; }
