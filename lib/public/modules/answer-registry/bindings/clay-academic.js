export function bind(spec, api) {
  if (spec.kind === 'math') return api.formula(spec, 'variables');
  if (spec.kind !== 'geometry' || spec.radius === undefined) return spec;
  return { ...spec, radius: api.resolve(spec.radius, 1, 100) };
}

export function validate(spec) {
  if (spec.kind === 'citation' && spec.doi !== undefined) throw Error('DOI lookup requires a standalone citation');
}
