import { variants } from './variants.js';
import { fields, geoTypes, encodedValues } from './fields.js';
// Shared by discovery and chat dispatch. The isolated frame independently checks binding permissions.
// Loaders are application code. Only serialisable descriptors leave this module.
export var audioCharacters = 1300000;
export var hostLimits = Object.freeze({
  characters: 100000, perMessage: 6, concurrency: 3, queued: 48,
  depth: 48, values: 50000, elements: 50000, milliseconds: 15000, workerThreshold: 16384,
  liveBytes: 64 * 1024 * 1024, liveElements: 150000,
  calculationMs: 10000, resultBytes: 1048576, imageBytes: 8388608
});

export function declare(id, description, schema, load, options) {
  var limits = options?.limits;
  if (id === 'geojson') schema = { ...schema, byField:geoTypes, geoLimits:{ ...limits } };
  if (id === 'clay-3d' && limits?.triangles) schema = { ...schema, maxTotalTriangles:limits.triangles };
  if (id === 'vega-lite') schema = { ...schema, encodedValues, distinctCategorySpellings:true };
  if (fields[id]) schema = { ...schema, properties: fields[id] };
  if (variants[id]) schema = { ...schema, variants: variants[id] };
  var config = options || {};
  var lazy = typeof load === 'function';
  var bindings = config.bindings || [];
  var languages = [id].concat(config.aliases || []);
  return {
    jobs: config.jobs || {}, id: id, languages: languages, aliases: languages.slice(1), description: description,
    capabilities: schema.kinds || [id], schema: schema, version: 1,
    loader: lazy ? 'dynamic' : 'dedicated', load: load, lazy: lazy,
    filename: config.filename || id.replace(/^clay-/, '') + '.json',
    constraints: lazy ? Object.assign({}, hostLimits, config.limits) : config.limits,
    selection: config.selection, bound: bindings.length > 0, bindings: bindings,
    lifecycle: lazy ? ['mount','replace','dispose'] : ['dedicated'],
    fallback: 'source', actions: lazy ? ['expand','full-window','source','copy','download','reset','workbench'] : config.actions,
    reference: config.reference || 'basic'
  };
}

export function json(required, kinds) {
  var schema = { format: 'json', required: required.split(' '), versionField: 'rendererVersion' };
  if (kinds) schema.kinds = kinds.split(' ');
  return schema;
}
