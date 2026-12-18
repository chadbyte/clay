export function bind(spec, api) {
  return spec.kind === 'function' ? api.formula(spec, 'parameters') : spec;
}
