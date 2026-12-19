// Shared by the isolated A2UI contract and the parent. Only data supplied
// in the original answer is selectable. Never take a spec from the frame.
import { checkAcademicKind, checkExclusiveInputs, mathModes } from './answer-registry/math-modes.js';

export var boundLanguages = [
  'clay-grid', 'vega-lite', 'dot', 'clay-3d', 'geojson', 'clay-timeline',
  'clay-plot', 'clay-tree', 'clay-equation', 'clay-parallel', 'clay-academic', 'clay-engineering', 'clay-specialised'
];

// Only literal data is allowed below the view boundary. A2UI calls and
// paths are evaluated by the controls, never by a renderer.
function checkData(value, rows) {
  if (!value || typeof value !== 'object') return;
  Object.keys(value).forEach(function (key) {
    // Inline data column names cannot configure the Vega loader.
    if (rows?.has(value) && key[0] !== '@') {
      var cell = value[key];
      if (['string', 'number', 'boolean'].includes(typeof cell)) return;
      // Only an exact placeholder can proceed to the numeric slot resolver.
      if (cell && typeof cell === 'object' && !Array.isArray(cell) &&
          Object.keys(cell).length === 1 && Object.hasOwn(cell, 'parameter') &&
          typeof cell.parameter === 'string' && /^[a-zA-Z][a-zA-Z0-9]{0,23}$/.test(cell.parameter)) return;
    }
    if (/^(?:@|url$|src$|href$|script$|javascript$|html$|transform$|on(?:click|load|error)$)/i.test(key)) {
      throw Error('Unsupported bound view field');
    }
    checkData(value[key], rows);
  });
}

export function boundItems(language, spec) {
  var items = language === 'clay-group' && spec ? spec.views : [{ language: language, spec: spec }];
  if (!Array.isArray(items) || !items.length || items.length > 3 || items.some(function (item) {
    return !item || !boundLanguages.includes(item.language) || !item.spec ||
      typeof item.spec !== 'object' || Array.isArray(item.spec);
  })) throw new Error('Invalid bound view.');
  items.forEach(function (item) {
    if (item.language === 'clay-academic') checkAcademicKind(item.spec);
    if (item.language === 'clay-academic' && item.spec.kind === 'math') {
      checkExclusiveInputs(item.spec, mathModes);
    }
    if (item.language === 'clay-academic' && item.spec.kind === 'citation' && item.spec.doi !== undefined) {
      throw Error('DOI lookup requires a standalone citation');
    }
    var values = item.language === 'vega-lite' && item.spec.data?.values;
    checkData(item.spec, Array.isArray(values) ? new Set(values) : null);
    if (item.language === 'dot' && (Object.keys(item.spec).length !== 1 ||
        typeof item.spec.source !== 'string' || !/^\s*digraph\b/i.test(item.spec.source))) {
      throw new Error('Expected a directed graph');
    }
  });
  return items;
}

// Values cross the channel in the order defined by the original answer.
// Only formula variables and explicitly supported numeric slots can change.
export function parameterItems(view, value, controls) {
  var inputs = view.inputs || [{ parameter: view.parameter }];
  var values = view.inputs ? value : [value];
  if (!Array.isArray(inputs) || !inputs.length || inputs.length > 8 ||
      !Array.isArray(values) || values.length !== inputs.length) throw new Error('Invalid parameters');
  var vars = new Map();
  inputs.forEach(function (input, i) {
    var name = input.parameter;
    if (typeof name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9]{0,23}$/.test(name) ||
        ['constructor', 'prototype', 'x', 'e', 'pi'].includes(name) || vars.has(name) ||
        !Number.isFinite(values[i]) || Math.abs(values[i]) > 1e6) throw new Error('Invalid parameter');
    vars.set(name, values[i]);
  });
  var used = new Set();
  var result = boundItems(view.language, view.spec).map(function (item) {
    var field;
    if (item.language === 'clay-plot' && item.spec.kind === 'function') field = 'parameters';
    if (item.language === 'clay-equation' || (item.language === 'clay-academic' && item.spec.kind === 'math')) field = 'variables';
    if (!field || typeof item.spec.expression !== 'string') {
      return numericSlots(item, vars, used, controls);
    }
    var supplied = item.spec[field];
    if (supplied !== undefined && (!supplied || typeof supplied !== 'object' || Array.isArray(supplied))) {
      throw Error('Invalid parameters');
    }
    if (field === 'parameters' && supplied && ['x','pi','e'].some(function (key) {
      return Object.hasOwn(supplied, key);
    })) throw Error('Reserved plot parameter');
    var assigned = { ...supplied };
    var tokens = new Set(item.spec.expression.match(/[a-zA-Z][a-zA-Z0-9]*/g));
    vars.forEach(function (n, key) {
      if (tokens.has(key) && !['abs','sqrt','sin','cos','tan','exp','log'].includes(key)) { assigned[key] = n; used.add(key); }
    });
    return { language: item.language, spec: { ...item.spec, [field]: assigned } };
  });
  if (used.size !== vars.size) throw new Error('Unused parameter');
  return result;
}

function numericSlots(item, vars, used, controls) {
  // Static JSON views retain their source identity across grouped slider updates.
  if (item.language === 'clay-specialised' && item.spec.kind === 'json') return item;
  var spec = { ...item.spec };
  function resolve(value) {
    if (Number.isFinite(value)) return value;
    if (!value || typeof value !== 'object' || Object.keys(value).length !== 1 ||
        !vars.has(value.parameter)) throw new Error('Invalid numeric parameter');
    used.add(value.parameter);
    return vars.get(value.parameter);
  }
  function integerSlot(value, max) {
    var number = resolve(value);
    var control = controls?.get(value.parameter);
    if (control?.component === 'Slider') {
      var step = control.steps === undefined ? 1 : (control.max - control.min) / control.steps;
      if (control.min < 1 || control.max > max || !Number.isInteger(control.min) ||
          !Number.isInteger(control.max) || !Number.isInteger(step) || step <= 0) {
        throw Error('Slider range or step is incompatible with ' + value.parameter);
      }
    }
    return number;
  }
  function cell(value) {
    return value && typeof value === 'object' ? resolve(value) : value;
  }
  if (item.language === 'clay-academic' && spec.kind === 'geometry' && spec.radius !== undefined) {
    if (spec.objects !== undefined) throw Error('A construction cannot bind a circle radius');
    spec.radius = resolve(spec.radius);
  } else if (item.language === 'clay-engineering' && spec.kind === 'cad') {
    if (!Array.isArray(spec.parts) || spec.parts.length > 12) throw Error('Invalid CAD parts');
    spec.parts = spec.parts.map(function (part) {
      if (!Array.isArray(part.size) || part.size.length !== 3) throw Error('Invalid CAD size');
      var linkedAxes = part.size.map(function (value) { return !Number.isFinite(value); });
      return { ...part, size: part.size.map(function (value) { return integerSlot(value, 1000); }), linkedAxes: linkedAxes };
    });
  } else if (item.language === 'clay-specialised' && spec.kind === 'candles' && spec.period !== undefined) {
    spec.period = integerSlot(spec.period, spec.rows.length);
  } else if (item.language === 'clay-grid') {
    spec.rows = spec.rows.map(function (row) { return row.map(cell); });
  } else if (item.language === 'vega-lite') {
    spec.data = { ...spec.data, values: spec.data.values.map(function (row) {
      return Object.fromEntries(Object.entries(row).map(function (pair) { if (pair[1]?.parameter && pair[0] !== spec.encoding?.x?.field && pair[0] !== spec.encoding?.y?.field) {
          throw Error('Unused parameter');
        }
        return [pair[0], cell(pair[1])]; }));
    }) };
  } else if (item.language === 'clay-3d') {
    spec.objects = spec.objects.map(function (shape) {
      var copy = { ...shape };
      if (shape.size) copy.size = shape.size.map(resolve);
      if (shape.position) copy.position = shape.position.map(resolve);
      return copy;
    });
  }
  return { language: item.language, spec: spec };
}
