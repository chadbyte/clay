import { validateCitation } from './citations.js';
import { validateSmiles } from './smiles.js';
import { withinSpan } from './map-span.js';
import { constructionIds } from './construction.js';
// Serialisable constraints shared by the catalogue, browser and validation worker.
import { checkExclusiveInputs } from './math-modes.js';

var title = { type: 'string', minLength: 1 };
function axis(types) {
  return {type:'object',additionalProperties:false,required:['field','type'],properties:{
    field:{type:'string',minLength:1,maxLength:80},type:{enum:types},title:{type:'string',maxLength:120}
  }};
}
export function calendarDate(value) {
  if (typeof value !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) ||
      value.startsWith('0000') || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value) throw Error('Invalid date');
  return Date.parse(value);
}
var date = {...title,format:'date',minimumYear:1,maximumYear:9999,maxLength:10,pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'};
var coordinate = {type:'number',minimum:-1000,maximum:1000};
var vector = list(3,coordinate,3);
var shape = {
  type:'object',required:['type'],
  properties:{
    type:{enum:['box','sphere','cylinder','mesh']},position:vector,rotation:vector,
    size:list(3,{...coordinate,minimum:0.001},3),color:{...title,maxLength:7,pattern:'^#[0-9a-fA-F]{6}$'},
    triangles:list(1800,list(9,coordinate,9),1)
  },
  when:{field:'type',equals:'mesh',then:{required:['triangles']},otherwise:{forbidden:['triangles']}}
};
var point = { type: 'object' };
function list(maxItems, items, minItems) {
  return { type: 'array', minItems: minItems || 0, maxItems: maxItems, items: items };
}
function geoList(items,minItems) {
  return {type:'array',minItems,items};
}
var locationPair = {
  type:'array',minItems:2,maxItems:3,items:{type:'number'},
  prefixItems:[{type:'number',minimum:-180,maximum:180},{type:'number',minimum:-90,maximum:90}]
};
var line = geoList(locationPair,2);
// The standalone renderer compares longitude and latitude only.
var polygon = geoList({...geoList(locationPair,4),closedRingDimensions:2},1);
var coordinates = {Point:locationPair,LineString:line,Polygon:polygon,
  MultiPoint:geoList(locationPair,1),MultiLineString:geoList(line,1),MultiPolygon:geoList(polygon,1)};
var parts = {};
Object.keys(coordinates).forEach(function (key) {
  parts[key] = {required:['coordinates'],properties:{coordinates:coordinates[key]}};
});
var geometry = {type:'object',required:['type'],byField:{field:'type',cases:parts}};
var feature = {type:'object',required:['type','geometry'],properties:{
  type:{enum:['Feature']},geometry,properties:{properties:{layer:{minLength:1,maxTrimmedLength:64}}}
}};
export var collection = {type:'object',required:['type','features'],properties:{
  type:{enum:['FeatureCollection']},features:list(200,feature,1)
}};
export var geoTypes = {field:'type',cases:{...parts,Feature:feature,FeatureCollection:collection}};
var quantitative = {type:'number',minimum:-1e100,maximum:1e100};
var category = {...quantitative,type:['string','number'],maxLength:100};
export var encodedValues = {quantitative,nominal:category,ordinal:category};

// Resolve literal column names only after the axis declarations have passed.
export function validateEncodedRow(row, encoding, rules) {
  for (var axisName of ['x','y']) {
    var channel = encoding[axisName];
    if (!row || typeof row !== 'object' || Array.isArray(row) || !Object.hasOwn(row, channel.field)) throw Error('Missing value');
    var value = row[channel.field];
    if (typeof value === 'number' && !Number.isFinite(value)) throw Error('Invalid value');
    validateFields(value, rules[channel.type]);
  }
}

export var fields = {
  'clay-parallel': { title: { ...title, maxLength: 120 }, rows: list(100, list(2, { ...title, maxLength: 4000 }, 2), 1) },
  'clay-tree': {
    title: { ...title, maxLength: 80 }, kind: title,
    nodes: list(100, { ...point, required: ['id','label'] }, 1),
    edges: list(150, list(2, title, 2))
  },
  'clay-equation': { expression: { ...title, maxLength: 256 }, variables: {
    ...point,maxProperties:32,keyPattern:'^[a-zA-Z][a-zA-Z0-9]{0,23}$',additionalProperties:{type:'number',minimum:-1e9,maximum:1e9},forbidden:['pi','e']
  } },
  'clay-plot': { title: { ...title, maxLength: 120 }, kind: title, parameters: point },
  'clay-academic': {
    kind: title, tei: { ...title, maxLength: 30000 },
    linkedPlot: { ...point, required: ['point','axis','parameter','plot'],
      properties: { point: title, axis: { enum: ['x','y'] }, parameter: title, plot: point } }
  },
  'clay-engineering': { kind: title },
  'clay-specialised': { kind: title, xml: { ...title, maxLength: 24000 }, sgf: title },
  'clay-grid': {
    title: { ...title, maxLength: 120 },
    columns: { ...list(24, { ...title, maxLength: 80 }, 1), uniqueItems:true },
    rows: { ...list(1000, list(24, { type: ['string','number','boolean','null'] }, 1)), itemWidthFrom:'columns' }
  },
  'clay-3d': { title, objects: list(24, shape, 1) },
  'clay-timeline': { title, events: list(100, { ...point, required: ['label','start'], properties:{label:title,start:date,end:{...date,notBefore:'start'}} }, 1) },
  geojson: { type:{enum:Object.keys(geoTypes.cases)} },
  'vega-lite': {
    rendererVersion: {},
    $schema: {},
    title: { ...title, maxLength: 120 },
    mark: { enum: ['line','bar','point','area'] },
    data: { ...point, additionalProperties:false, required: ['values'], properties: { values: list(500, point, 1) } },
    encoding: { ...point, additionalProperties:false, required: ['x','y'], properties: { x: axis(['nominal','ordinal','quantitative']), y: axis(['quantitative']) } }
  }
};

function validateGraph(value, topology) {
  var children = new Map(), incoming = new Map();
  value.nodes.forEach(function (node) {
    if (children.has(node.id)) throw Error('Duplicate node');
    children.set(node.id,new Set());
    incoming.set(node.id,0);
  });
  value.edges.forEach(function (edge) {
    var from = edge[0], to = edge[1];
    if (!children.has(from) || !children.has(to) || children.get(from).has(to)) throw Error('Invalid edge');
    children.get(from).add(to);
    incoming.set(to,incoming.get(to) + 1);
    if (incoming.get(to) > topology.maxParents) throw Error('Too many parents');
  });
  var ready = Array.from(incoming.keys()).filter(function (id) { return !incoming.get(id); });
  if (topology.singleRoot && ready.length !== 1) throw Error('Expected one root');
  for (var i = 0; i < ready.length; i++) {
    children.get(ready[i]).forEach(function (child) {
      incoming.set(child,incoming.get(child) - 1);
      if (incoming.get(child) === 0) ready.push(child);
    });
  }
  if (ready.length !== children.size) throw Error('Circular graph');
}

function validateRows(rows, rule) {
  if (rule.alignedFields) {
    var widths = rows.map(function (row) {
      var key = rule.alignedFields.find(function (key) { return Object.hasOwn(row,key); });
      return row[key].length;
    });
    if (new Set(widths).size > 1) throw Error('Unequal row lengths');
  }
  if (rule.categoryGroups) rule.categoryGroups.forEach(function (indices) {
    var names = new Map();
    rows.forEach(function (row) {
      indices.forEach(function (index) {
        var label = row[index], key = label.trim().replace(/\s+/g,' ');
        if (names.has(key) && names.get(key) !== label) throw Error('Ambiguous category');
        names.set(key,label);
      });
    });
    if (names.size > rule.maxCategories) throw Error('Too many categories');
  });
  if (rule.uniqueCoordinates) {
    var cells = rows.map(function (row) {
      return JSON.stringify(rule.uniqueCoordinates.map(function (index) { return row[index]; }));
    });
    if (new Set(cells).size !== cells.length) throw Error('Duplicate coordinates');
  }
  if (rule.acyclicEdges) {
    var edges = new Map(), visiting = new Set(), visited = new Set();
    rows.forEach(function (row) {
      var source = row[rule.acyclicEdges[0]];
      if (!edges.has(source)) edges.set(source, []);
      edges.get(source).push(row[rule.acyclicEdges[1]]);
    });
    function visit(name) {
      if (visited.has(name)) return;
      if (visiting.has(name)) throw Error('Circular flow');
      visiting.add(name);
      if (edges.has(name)) edges.get(name).forEach(visit);
      visiting.delete(name);
      visited.add(name);
    }
    for (var name of edges.keys()) visit(name);
  }
}

// The schema identifies rings so a closing point never consumes a second slot.
function pointCount(values, rule) {
  if (rule.closedRing) return values.length - 1;
  if (rule.items.prefixItems) return values.length;
  return values.reduce(function (sum, part) { return sum + pointCount(part, rule.items); }, 0);
}

// Run after structural validation. Each multipart member draws one shape,
// while every position, including a repeated closing point, uses the budget.
function validateMapTotals(data, limits) {
  var points = 0, shapes = 0;
  var layers = new Set();
  function countPositions(coords) {
    if (Array.isArray(coords[0])) coords.forEach(countPositions);
    else if (++points > limits.points) throw Error('Too many map positions');
  }
  function countGeometry(geometry) {
    shapes += geometry.type.startsWith('Multi') ? geometry.coordinates.length : 1;
    if (shapes > limits.shapes) throw Error('Too many map shapes');
    countPositions(geometry.coordinates);
  }
  function countFeature(feature) {
    if (limits.layers !== undefined) {
      var layer = feature.properties?.layer;
      layers.add(typeof layer === 'string' ? layer.trim() : '');
      if (layers.size > limits.layers) throw Error('Too many map layers');
    }
    countGeometry(feature.geometry);
  }
  if (data.type === 'FeatureCollection') data.features.forEach(countFeature);
  else if (data.type === 'Feature') countFeature(data);
  else countGeometry(data);
}

function validateTree(value, rule) {
  var nodes = 0;
  function visit(item, depth) {
    if (++nodes > rule.maxNodes || depth > rule.maxDepth) throw Error('JSON tree exceeds limits');
    if (item && typeof item === 'object') {
      Object.values(item).forEach(function (child) { visit(child,depth+1); });
    }
  }
  visit(value,0);
}

export function validateFields(value, rule) {
  if (rule.maxNodes) validateTree(value,rule);
  if (rule.maxLines && typeof value === 'string' && value.split('\n').length > rule.maxLines) throw Error('Too many lines');
  var type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (rule.type === 'integer' && !Number.isInteger(value)) throw Error('Expected an integer');
  if (rule.type !== 'integer' && rule.type && ![].concat(rule.type).includes(type)) throw Error('Invalid field type');
  if (type === 'number' && value !== 0 && Math.abs(value) < rule.minimumNonzeroMagnitude) throw Error('Magnitude too small');
  if (type === 'array' && rule.uniqueItems && new Set(value).size !== value.length) throw Error('Duplicate entries');
  if (rule.enum && !rule.enum.includes(value)) throw Error('Unsupported field value');
  if (rule.format === 'utc-second' && (!Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().replace('.000', '') !== value)) throw Error('Invalid UTC timestamp');
  if (rule.format === 'date') calendarDate(value);
  if (['doi','bibtex','csl'].includes(rule.format)) validateCitation(value, rule.format);
  if (rule.format === 'connected-smiles') validateSmiles(value);
  if (type === 'string' && rule.pattern && !new RegExp(rule.pattern).test(value)) throw Error('Invalid text format');
  if (type === 'string' && (value.trim().length < rule.minLength || value.trim().length > rule.maxTrimmedLength || value.length > rule.maxLength)) throw Error('Invalid text length');
  if (type === 'string' && rule.numericString) validateFields(Number(value),rule.numericString);
  if (type === 'number' && (value < rule.minimum || value > rule.maximum)) throw Error('Invalid numeric range');
  if (type === 'array') {
    if (rule.prefixItems) rule.prefixItems.forEach(function (item, i) { validateFields(value[i], item); });
    if (value.length < rule.minItems || value.length > rule.maxItems) throw Error('Invalid list size');
    if (rule.orderedPairs?.some(function (pair) {
      return value[pair[0]] > value[pair[1]];
    })) throw Error('Invalid tuple order');
    if (rule.remainingItems) value.slice(rule.prefixItems.length).forEach(function (item) {
      validateFields(item,rule.remainingItems);
    });
    if (rule.items) value.forEach(function (item) { validateFields(item, rule.items); });
    if (rule.closedRingDimensions) {
      for (var i = 0; i < rule.closedRingDimensions; i++) {
        if (value[0][i] !== value.at(-1)[i]) throw Error('Open map ring');
      }
    }
    if (rule.closedRing && JSON.stringify(value[0]) !== JSON.stringify(value.at(-1))) throw Error('Open polygon ring');
    if (rule.maxTotalPoints && pointCount(value, rule) > rule.maxTotalPoints) throw Error('Too many layer points');
    validateRows(value, rule);
    if (rule.rectangular && value.some(function (row) { return row.length !== value[0].length; })) throw Error('Ragged grid');
    if (rule.uniqueLabelIndex !== undefined) {
      var labels = value.map(function (row) { return row[rule.uniqueLabelIndex].trim().replace(/\s+/g, ' '); });
      if (new Set(labels).size !== labels.length) throw Error('Duplicate label');
    }
  }
  if (type === 'object') {
    if (rule.additionalProperties === false) {
      if (Object.keys(value).some(function (key) { return !Object.hasOwn(rule.properties, key); })) {
        throw Error('Unsupported response field');
      }
    }
    if (rule.byField) {
      var key = value[rule.byField.field];
      var cases = rule.byField.cases;
      if (typeof key !== 'string' || !Object.hasOwn(cases,key)) throw Error('Unknown field variant');
      validateFields(value,cases[key]);
    }
    if (rule.when) {
      var condition = rule.when;
      var matches = Object.hasOwn(value,condition.field) && (condition.truthy ?
        Boolean(value[condition.field]) : condition.pattern ?
        typeof value[condition.field] === 'string' && new RegExp(condition.pattern).test(value[condition.field]) : condition.oneOf ?
        condition.oneOf.includes(value[condition.field]) : value[condition.field] === condition.equals);
      var branch = matches ? condition.then : condition.otherwise;
      if (branch) validateFields(value,branch);
    }
    if (rule.keyPattern) {
      var pattern = new RegExp(rule.keyPattern);
      if (Object.keys(value).some(function (key) { return !pattern.test(key); })) throw Error('Invalid field name');
    }
    if (rule.forbidden?.some(function (key) { return Object.hasOwn(value, key); })) throw Error('Conflicting inputs');
    if (rule.exclusiveInputs) checkExclusiveInputs(value, rule.exclusiveInputs);
    if (rule.variants) {
      if (typeof value.kind !== 'string' || !Object.hasOwn(rule.variants, value.kind)) throw Error('Unsupported response kind');
      validateFields(value, rule.variants[value.kind]);
    }
    if (rule.anyOf && !rule.anyOf.some(function (option) {
      return option.required.every(function (key) { return Object.hasOwn(value,key); });
    })) throw Error('Missing response fields');
    if (rule.maxProperties && Object.keys(value).length > rule.maxProperties) throw Error('Too many properties');
    if (rule.additionalProperties) Object.keys(value).forEach(function (key) {
      if (!Object.hasOwn(rule.properties || {},key)) validateFields(value[key],rule.additionalProperties);
    });
    if (rule.required?.some(function (key) { return !Object.hasOwn(value, key); })) throw Error('Missing response field');
    Object.entries(rule.properties || {}).forEach(function (pair) {
      if (!Object.hasOwn(value, pair[0])) return;
      var field = value[pair[0]], width = pair[1].itemWidthFrom;
      validateFields(field, pair[1]);
      var source = pair[1].maximumFromLength;
      if (source && field > value[source].length) throw Error('Window exceeds available data');
      if (pair[1].sameGroupAs && !pair[1].groups.some(function (group) {
        return group.includes(field) && group.includes(value[pair[1].sameGroupAs]);
      })) throw Error('Incompatible units');
      if (pair[1].indicesInto && field.some(function (pairOfIndices) {
        return pairOfIndices.some(function (index) { return index >= value[pair[1].indicesInto].length; });
      })) throw Error('Invalid endpoint');
      if (pair[1].greaterThan && field <= value[pair[1].greaterThan]) throw Error('Invalid bounds');
      if (pair[1].notBefore && field < value[pair[1].notBefore]) throw Error('Invalid date order');
      if (width && field.some(function (row) { return row.length !== value[width].length; })) throw Error('Invalid row width');
    });
    if (rule.construction && (value.objects !== undefined || value.linkedPlot !== undefined)) {
      var ids = constructionIds(value);
      if (value.linkedPlot !== undefined && ids.get(value.linkedPlot.point) !== 'freePoint') {
        throw Error('Invalid construction link');
      }
    }
    if (rule.dimensions) rule.dimensions.forEach(function (constraint) {
      if (constraint.operations && !constraint.operations.includes(value.operation)) return;
      var left = value[constraint.left], right = value[constraint.right];
      if (!left) return;
      if (constraint.relation === 'square' && left.length !== left[0].length) throw Error('Expected a square matrix');
      if (constraint.relation === 'product' && left[0].length !== right.length) throw Error('Invalid matrix product');
      if (constraint.relation === 'equal' && (left.length !== right.length || left[0].length !== right[0].length)) {
        throw Error('Matrix sizes differ');
      }
    });
    if (rule.topology) validateGraph(value,rule.topology);
    if (rule.maxLongitudeSpan && !withinSpan(value, rule.maxLongitudeSpan)) throw Error('Map exceeds longitude span');
    if (rule.geoLimits) validateMapTotals(value, rule.geoLimits);
    if (rule.maxTotalTriangles !== undefined) {
      var triangles = value.objects.reduce(function (total, item) {
        return total + (item.type === 'mesh' ? item.triangles.length : 0);
      }, 0);
      if (triangles > rule.maxTotalTriangles) throw Error('Too many triangles');
    }
    if (rule.encodedValues) {
      var axis = value.encoding.x;
      var names = new Map();
      value.data.values.forEach(function (row) {
        validateEncodedRow(row, value.encoding, rule.encodedValues);
        if (rule.distinctCategorySpellings && axis.type !== 'quantitative') {
          var label = row[axis.field], visible = String(label).trim().replace(/\s+/g,' ');
          if (names.has(visible) && names.get(visible) !== label) throw Error('Ambiguous category');
          names.set(visible,label);
        }
      });
    }
  }
}
