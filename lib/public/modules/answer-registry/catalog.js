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

function declare(id, description, schema, load, options) {
  var limits = options?.limits;
  if (id === 'geojson') schema = { ...schema, byField:geoTypes, geoLimits:{ ...limits } };
  if (id === 'clay-3d' && limits?.triangles) schema = { ...schema, maxTotalTriangles:limits.triangles };
  if (id === 'vega-lite') schema = { ...schema, encodedValues, distinctCategorySpellings:true };
  if (fields[id]) schema.properties = fields[id];
  if (variants[id]) schema.variants = variants[id];
  var config = options || {};
  var lazy = typeof load === 'function';
  var bindings = config.bindings || [];
  var languages = [id].concat(config.aliases || []);
  return {
    id: id, languages: languages, aliases: languages.slice(1), description: description,
    capabilities: schema.kinds || [id], schema: schema, version: 1,
    loader: lazy ? 'dynamic' : 'dedicated', load: load, lazy: lazy,
    filename: config.filename || id.replace(/^clay-/, '') + '.json',
    constraints: lazy ? Object.assign({}, hostLimits, config.limits) : config.limits,
    bound: bindings.length > 0, bindings: bindings,
    lifecycle: lazy ? ['mount','replace','dispose'] : ['dedicated'],
    fallback: 'source', actions: lazy ? ['expand','full-window','source','copy','download','reset','workbench'] : config.actions,
    reference: config.reference || 'basic'
  };
}

function json(required, kinds) {
  var schema = { format: 'json', required: required.split(' '), versionField: 'rendererVersion' };
  if (kinds) schema.kinds = kinds.split(' ');
  return schema;
}

export var entries = [
  declare('clay-engineering', 'Circuits, timing, solids, GIS and astronomy',
    json('kind', 'timing circuit gis sky fits planets cad crystal'),
    function () { return import('../engineering-index.js'); },
    { bindings: ['cases','cad.parts.size'], reference: 'engineering',
      limits: { signals:16, samples:96, wires:160, components:48, parts:12, sites:12,
        layers:12, pointsPerLayer:300, skyObjects:200, bodies:10, fitsBytes:1048576 } }),
  declare('clay-specialised', 'Code differences, JSON, price charts, board games, music and audio',
    json('kind', 'diff json candles pgn sgf midi tab musicxml audio'),
    function () { return import('../specialised-index.js'); },
    { bindings: ['cases','candles.period'], reference: 'specialised',
      limits: { linesPerSide:500, jsonNodes:1000, jsonDepth:16, candles:500, gameLines:5,
        chessMoves:300, goMoves:500, notes:384, samples:48000, audioCharacters:audioCharacters, musicXmlCharacters:24000 } }),
  declare('clay-tree', 'Syntax and family trees', json('title kind nodes edges', 'syntax genealogy'),
    function () { return import('../answer-graphviz.js'); }, { bindings: ['cases'], reference: 'plots', limits: { nodes: 100, edges: 150 } }),
  declare('clay-academic', 'Calculation, construction, reading and scientific data',
    json('kind', 'math geometry citation text structure sequence reaction'),
    function () { return import('../academic-index.js'); },
    { bindings: ['cases','math.variables','geometry.radius'], reference: 'academic' }),
  declare('clay-plot', 'Scientific and statistical plots',
    json('title kind', 'function histogram box interval heatmap vector sankey contour surface scatter3d'),
    function () { return import('../answer-plot.js'); }, { bindings: ['cases','function.parameters'], reference: 'plots' }),
  declare('clay-equation', 'Evaluate a bounded arithmetic expression', json('expression'),
    function () { return import('../answer-equation.js'); }, { bindings: ['cases','variables'], reference: 'plots', limits: { expression: 256, variables: 32 } }),
  declare('clay-parallel', 'Compare aligned passages', json('title rows'),
    function () { return import('../answer-parallel.js'); }, { bindings: ['cases'], reference: 'basic', limits: { rows: 100 } }),
  declare('smiles', 'Single connected molecule', { format: 'smiles', trim: true },
    function () { return import('../answer-smiles.js'); }, { filename: 'structure.smi', limits: { characters: 160, atoms: 64, digits: 16 } }),
  declare('abc', 'One ABC tune', { format: 'abc' },
    function () { return import('../answer-abc.js'); }, { aliases: ['abc-notation'], filename: 'score.abc', limits: { characters: 2000, notes: 400 } }),
  declare('clay-3d', 'Primitive shapes and triangular meshes', json('title objects'),
    function () { return import('../answer-three.js'); }, { filename: 'scene.json', bindings: ['cases','objects.size','objects.position'], limits: { objects: 24, triangles: 1800 } }),
  declare('geojson', 'Geographic features', json('type'),
    function () { return import('../answer-geojson.js'); }, { filename: 'map.geojson', bindings: ['cases'], limits: { features: 200, points: 5000, shapes: 500, layers: 12 } }),
  declare('ansi', 'Terminal art', { format: 'text' },
    function () { return import('../answer-ansi.js'); }, { aliases: ['ascii-art','ascii'], filename: 'art.txt' }),
  declare('dot', 'Directed dependencies', { format: 'dot' },
    function () { return import('../answer-graphviz.js'); }, { aliases: ['graphviz'], bindings: ['cases'], filename: 'dependencies.dot' }),
  declare('clay-timeline', 'Dated events and periods', json('title events'),
    function () { return import('../answer-timeline.js'); }, { bindings: ['cases'], limits: { events: 100 } }),
  declare('clay-svg', 'Static vector shapes', { format: 'svg' },
    function () { return import('../answer-svg.js'); }, { filename: 'drawing.svg' }),
  declare('clay-grid', 'Searchable and sortable table', json('title columns rows'),
    function () { return import('../answer-grid.js'); }, { filename: 'table.json', bindings: ['cases','rows'], limits: { columns: 24, rows: 1000 } }),
  declare('vega-lite', 'Inline two-axis charts', { ...json('title data mark encoding'), additionalProperties:false },
    function () { return import('../answer-chart.js'); }, { filename: 'chart.vl.json', bindings: ['cases','data.values'], limits: { rows: 500 } }),
  declare('clay-a2ui', 'Local interactive controls', { format: 'a2ui', version: '1.0' }, null,
    { reference: 'bindings', limits: { characters: 100000, perMessage: 3 }, actions: ['source'] }),
  declare('clay-sketch', 'Salt wireframes', { format: 'salt' }, null,
    { aliases: ['plantuml','puml','salt'], limits: { characters: 100000 }, actions: ['source','workbench'] }),
  declare('mermaid', 'Diagrams', { format: 'mermaid' }, null,
    { limits: { characters: 100000, milliseconds: hostLimits.milliseconds, elements: hostLimits.elements, svgCharacters: 8388608 }, actions: ['expand'] })
];

export var languages = new Map();
entries.forEach(function (entry) {
  entry.languages.forEach(function (name) {
    if (languages.has(name)) throw new Error('Duplicate answer renderer');
    languages.set(name, entry);
  });
});

export function answerCapabilities() {
  return entries.map(function (entry) {
    var info = Object.assign({}, entry);
    delete info.load;
    if (!entry.lazy) delete info.filename;
    return JSON.parse(JSON.stringify(info));
  });
}
