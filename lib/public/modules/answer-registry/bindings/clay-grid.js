export function bind(spec, api) {
  return { ...spec, rows: spec.rows.map(function (row) { return row.map(api.cell); }) };
}
export function choices(spec) { return spec.rows; }
