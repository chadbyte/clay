// Each calculation has one set of inputs. A partial second mode can
// otherwise override the calculation that a slider is meant to update.
export var mathModes = [
  ['expression', 'variables'], ['derivative', 'variable'], ['polynomial'],
  ['matrix', 'operation', 'other'], ['a', 'b'], ['from', 'to', 'value'],
  ['complex', 'operator']
];

export var geometryModes = [['radius'], ['points'], ['objects', 'linkedPlot']];
export var geometryInputs = geometryModes.flat();

export function checkAcademicKind(spec) {
  if (spec.kind === 'geometry') checkExclusiveInputs(spec, geometryModes);
  if (spec.kind === 'citation') checkExclusiveInputs(spec, [['doi'], ['bibtex'], ['csl']]);
  if (spec.kind === 'text') checkExclusiveInputs(spec, [['tei'], ['rows']]);
  var forbidden = spec.kind === 'geometry' ? mathModes.flat() : spec.kind === 'math' ? geometryInputs : [];
  if (forbidden.some(function (key) { return Object.hasOwn(spec, key); })) throw Error('Conflicting academic inputs');
}

export function checkExclusiveInputs(spec, groups) {
  var found = false;
  for (var group of groups) {
    if (!group.some(function (key) { return Object.hasOwn(spec, key); })) continue;
    if (found) throw Error('Conflicting inputs. Choose one group from ' + groups.map(function (keys) { return keys.join(' + '); }).join(', '));
    found = true;
  }
}
