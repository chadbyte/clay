// Serialisable constraints shared by the catalogue, browser and validation worker.
var title = { type: 'string', minLength: 1 };
var axis = { type: 'object', required: ['field', 'type'] };
var point = { type: 'object' };
function list(maxItems, items, minItems) {
  return { type: 'array', minItems: minItems || 0, maxItems: maxItems, items: items };
}
export var fields = {
  'clay-parallel': { title: { ...title, maxLength: 120 }, rows: list(100, list(2, { ...title, maxLength: 4000 }, 2), 1) },
  'clay-tree': {
    title: { ...title, maxLength: 80 }, kind: title,
    nodes: list(100, { ...point, required: ['id','label'] }, 1),
    edges: list(150, list(2, title, 2))
  },
  'clay-equation': { expression: { ...title, maxLength: 256 }, variables: point },
  'clay-plot': { title, kind: title, parameters: point },
  'clay-academic': {
    kind: title, tei: { ...title, maxLength: 30000 },
    linkedPlot: { ...point, required: ['point','axis','parameter','plot'],
      properties: { point: title, axis: { enum: ['x','y'] }, parameter: title, plot: point } }
  },
  'clay-engineering': { kind: title, parts: list(12, point, 1) },
  'clay-specialised': { kind: title, xml: { ...title, maxLength: 24000 }, sgf: title },
  'clay-grid': {
    title: { ...title, maxLength: 120 },
    columns: list(24, { ...title, maxLength: 80 }, 1),
    rows: list(1000, list(24, { type: ['string','number','boolean','null'] }, 1))
  },
  'clay-3d': { title, objects: list(24, point, 1) },
  'clay-timeline': { title, events: list(100, { ...point, required: ['label','start'] }, 1) },
  geojson: { type: title, features: list(200, { ...point, required: ['geometry','type'] }, 1) },
  'vega-lite': {
    title: { ...title, maxLength: 120 },
    mark: { enum: ['line','bar','point','area'] },
    data: { ...point, required: ['values'], properties: { values: list(500, point, 1) } },
    encoding: { ...point, required: ['x','y'], properties: { x: axis, y: axis } }
  }
};

export function validateFields(value, rule) {
  var type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (rule.type && ![].concat(rule.type).includes(type)) throw Error('Invalid field type');
  if (rule.enum && !rule.enum.includes(value)) throw Error('Unsupported field value');
  if (type === 'string' && (value.trim().length < rule.minLength || value.length > rule.maxLength)) throw Error('Invalid text length');
  if (type === 'array') {
    if (value.length < rule.minItems || value.length > rule.maxItems) throw Error('Invalid list size');
    if (rule.items) value.forEach(function (item) { validateFields(item, rule.items); });
  }
  if (type === 'object') {
    if (rule.required?.some(function (key) { return !Object.hasOwn(value, key); })) throw Error('Missing response field');
    Object.entries(rule.properties || {}).forEach(function (pair) {
      if (Object.hasOwn(value, pair[0])) validateFields(value[pair[0]], pair[1]);
    });
  }
}
