export function validate(spec) {
  if (Object.keys(spec).length !== 1 || typeof spec.source !== 'string' || !/^\s*digraph\b/i.test(spec.source)) {
    throw Error('Expected a directed graph');
  }
}
