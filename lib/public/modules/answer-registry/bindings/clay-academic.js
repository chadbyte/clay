import { checkAcademicKind, checkExclusiveInputs, mathModes } from '../math-modes.js';

export function bind(spec, api) {
  if (spec.kind === 'math') return api.formula(spec, 'variables');
  if (spec.kind !== 'geometry' || spec.radius === undefined) return spec;
  if (spec.objects !== undefined) throw Error('A construction cannot bind a circle radius');
  return { ...spec, radius: api.resolve(spec.radius, 1, 100) };
}

export function validate(spec) {
  checkAcademicKind(spec);
  if (spec.kind === 'math') checkExclusiveInputs(spec, mathModes);
  if (spec.kind === 'citation' && spec.doi !== undefined) throw Error('DOI lookup requires a standalone citation');
}
