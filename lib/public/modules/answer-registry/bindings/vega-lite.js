export function bind(spec, api) {
  var values = columns(spec).map(function (row) {
    return Object.fromEntries(Object.entries(row).map(function (pair) { return [pair[0], api.cell(pair[1])]; }));
  });
  return { ...spec, data: { ...spec.data, values } };
}

export function columns(spec) { return spec.data?.values; }

export function choices(spec) {
  var values = columns(spec);
  if (!['bar', 'point'].includes(spec.mark) || !Array.isArray(values)) return;
  if (new Set(values.map(function (row) { return row[spec.encoding.x.field]; })).size !== values.length) {
    throw Error('Choose unique chart labels.');
  }
  return values;
}
