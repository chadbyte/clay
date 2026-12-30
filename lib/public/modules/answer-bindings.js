// Shared by the isolated A2UI contract and the parent. Only data supplied
// in the original answer is selectable. Never take a spec from the frame.
import { bindingRules, adapters } from './answer-registry/binding-rules.js';
export var boundLanguages = Object.keys(bindingRules);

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
    var adapter = adapters[item.language];
    adapter?.validate?.(item.spec);
    var values = adapter?.columns?.(item.spec);
    checkData(item.spec, Array.isArray(values) ? new Set(values) : null);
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
  function resolve(slot, min, max, integer) {
    if (Number.isFinite(slot)) return slot;
    if (!slot || typeof slot !== 'object' || Object.keys(slot).length !== 1 ||
        !vars.has(slot.parameter)) throw Error('Invalid numeric parameter');
    var name = slot.parameter;
    var number = vars.get(name);
    var control = controls?.get(name);
    if (control?.component === 'Slider') {
      var step = control.steps === undefined ? 1 : (control.max - control.min) / control.steps;
      if (control.min < min || control.max > max ||
          (integer && (!Number.isInteger(control.min) || !Number.isInteger(control.max) ||
            !Number.isInteger(step) || step <= 0))) {
        throw Error('Slider range or step is incompatible with ' + name);
      }
    }
    if (number < min || number > max || (integer && !Number.isInteger(number))) {
      throw Error('Invalid value for ' + name);
    }
    used.add(name);
    return number;
  }
  function cell(value) {
    return value && typeof value === 'object' ? resolve(value) : value;
  }
  function formula(spec, field) {
    if (typeof spec.expression !== 'string') return spec;
    var supplied = spec[field];
    if (supplied !== undefined && (!supplied || typeof supplied !== 'object' || Array.isArray(supplied))) {
      throw Error('Invalid parameters');
    }
    if (field === 'parameters' && supplied && ['x','pi','e'].some(function (key) {
      return Object.hasOwn(supplied, key);
    })) throw Error('Reserved plot parameter');
    var assigned = { ...supplied };
    var tokens = new Set(spec.expression.match(/[a-zA-Z][a-zA-Z0-9]*/g));
    vars.forEach(function (n, key) {
      if (tokens.has(key) && !['abs','sqrt','sin','cos','tan','exp','log'].includes(key)) { assigned[key] = n; used.add(key); }
    });
    return { ...spec, [field]: assigned };
  }
  var result = boundItems(view.language, view.spec).map(function (item) {
    var bind = adapters[item.language]?.bind;
    if (!bind) return item;
    var spec = bind(item.spec, { resolve, formula, cell });
    return spec === item.spec ? item : { language: item.language, spec };
  });
  if (used.size !== vars.size) throw Error('Unused parameter');
  return result;
}
