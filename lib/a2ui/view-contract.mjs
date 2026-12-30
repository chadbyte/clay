import { stops } from './slider-ranges.mjs';
import { selections, adapters } from '../public/modules/answer-registry/binding-rules.js';
import { boundItems, parameterItems } from '../public/modules/answer-bindings.js';

function check(ok, message) {
  if (!ok) throw Error(message || 'Invalid bound view.');
}

// Compare decimal spellings without constructing enormous powers of ten.
// Trailing zeros and exponent notation do not change the supplied value.
function decimalSpelling(value) {
  var parts = value.toLowerCase().split('e');
  var negative = parts[0].startsWith('-');
  var places = (parts[0].split('.')[1] || '').length;
  var digits = parts[0].replace('-', '').replace('.', '').replace(/^0+/, '');
  if (!digits) return '0';
  var trailing = (digits.match(/0+$/) || [''])[0].length;
  digits = digits.slice(0, digits.length - trailing);
  var power = BigInt(parts[1] || '0') - BigInt(places) + BigInt(trailing);
  return (negative ? '-' : '') + digits + 'e' + power;
}

export function numericValue(value) {
  if (typeof value === 'string' && value.length <= 32 &&
      /^-?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?$/i.test(value)) {
    var numeric = Number(value);
    if (!Number.isFinite(numeric) || decimalSpelling(value) !== decimalSpelling(String(numeric))) return null;
    value = numeric;
  }
  return Number.isFinite(value) && Math.abs(value) <= 1e6 ? value : null;
}

function controlAt(surface, path) {
  check(typeof path === 'string' && /^\/[a-zA-Z0-9_-]+$/.test(path) && Object.hasOwn(surface.dataModel, path.slice(1)));
  var controls = surface.components.filter(function (item) {
    return item.value && item.value['@path'] === path;
  });
  check(controls.length === 1, 'Expected one bound control.');
  return controls[0];
}

function initialNumber(surface, path) {
  var control = controlAt(surface, path);
  var value = surface.dataModel[path.slice(1)];
  if (control.component === 'TextField') {
    check(control.variant === 'number' && typeof value === 'string' && numericValue(value) !== null, 'Invalid numeric field.');
    return numericValue(value);
  }
  check(control.component === 'Slider' && control.min >= -1e6 && control.max <= 1e6 &&
    Number.isFinite(value) && value >= control.min && value <= control.max, 'Invalid slider.');
  // Integer bindings validate before the frame aligns its HTML ranges.
  // Snap whole-number stops here, including ties towards the higher stop.
  var step = control.steps ? (control.max - control.min) / control.steps : 1;
  if (Number.isInteger(control.min) && Number.isInteger(control.max) && Number.isInteger(step) && step > 0) {
    var lower = control.min + Math.floor((value - control.min) / step) * step;
    value = lower + step <= control.max && value >= lower + step / 2 ? lower + step : lower;
    surface.dataModel[path.slice(1)] = value;
  }
  return value;
}

// HTML range inputs serialise decimal steps independently of JS arithmetic.
function sameValue(a, b, scale) {
  if (a === b) return true;
  return Number.isFinite(a) && Number.isFinite(b) &&
    Math.abs(a - b) <= Number.EPSILON * 32 * Math.max(Math.abs(a), Math.abs(b), scale || 0);
}

export function caseIndex(cases, value) {
  var exact = cases.findIndex(function (item) { return item && item.value === value; });
  if (exact !== -1 || !Number.isFinite(value)) return exact;
  // Cancellation near zero inherits rounding from both slider endpoints.
  var scale = cases.reduce(function (n, item) {
    return item && Number.isFinite(item.value) ? Math.max(n, Math.abs(item.value)) : n;
  }, 0);
  return cases.findIndex(function (item) { return item && sameValue(item.value, value, scale); });
}

function domain(surface, view) {
  if (view.tabs !== undefined) {
    var tabs = surface.components.find(function (item) { return item.id === view.tabs; });
    check(typeof view.tabs === 'string' && tabs && tabs.component === 'Tabs' && Array.isArray(tabs.tabs));
    return tabs.tabs.map(function (_, i) { return i; });
  }
  var control = controlAt(surface, view.path);
  var initial = surface.dataModel[view.path.slice(1)];
  var values;
  if (control.component === 'ChoicePicker') {
    check(control.variant === 'mutuallyExclusive' && Array.isArray(control.options) &&
      Array.isArray(initial) && initial.length === 1);
    initial = initial[0];
    values = control.options.map(function (option) { return option.value; });
  } else if (control.component === 'CheckBox') {
    values = [false, true];
  } else {
    check(control.component === 'Slider', 'Expected a discrete control.');
    check(control.steps === undefined || (Number.isInteger(control.steps) && control.steps >= 1 && control.steps < 20));
    var range = stops(control.min, control.max, control.steps);
    check(range && range.steps >= 1 && range.steps < 20);
    values = Array.from({length: range.steps + 1}, function (_, i) { return range.at(i); });
  }
  check(values.some(function (value) { return sameValue(initial, value, Math.max(Math.abs(control.min), Math.abs(control.max))); }), 'Missing initial selection.');
  return values;
}

export function validateView(surface, view) {
  check(view && typeof view === 'object' && typeof view.language === 'string');
  if (view.inputs !== undefined || view.parameter !== undefined) {
    var many = view.inputs !== undefined;
    var inputs = many ? view.inputs : [{path:view.path, parameter:view.parameter}];
    check(Object.keys(view).length === (many ? 3 : 4) && view.spec && Array.isArray(inputs) &&
      inputs.length && inputs.length <= 8, 'Invalid inputs.');
    var paths = new Set();
    var controls = new Map();
    var defaults = inputs.map(function (input) {
      check(input && Object.keys(input).length === 2 && !paths.has(input.path), 'Invalid input path.');
      paths.add(input.path);
      controls.set(input.parameter, controlAt(surface, input.path));
      return initialNumber(surface, input.path);
    });
    parameterItems(view, many ? defaults : defaults[0], controls);
    return;
  }
  var linked = Object.hasOwn(view, 'selectFrom');
  check(Object.keys(view).length === (linked ? 4 : 3) && Array.isArray(view.cases) && view.cases.length && view.cases.length <= 20);
  var expected = domain(surface, view);
  var matches = new Set(expected.map(function (value) { return caseIndex(view.cases, value); }));
  check(!matches.has(-1) && matches.size === expected.length && matches.size === view.cases.length, 'Missing or duplicate view cases.');
  var original;
  if (linked) {
    check(view.tabs === undefined && controlAt(surface, view.path).component === 'ChoicePicker');
    check(Number.isInteger(view.selectFrom) && view.selectFrom >= 0 && view.selectFrom < 3);
  }
  view.cases.forEach(function (item) {
    check(item && Object.keys(item).length === 2 && ['number','string','boolean'].includes(typeof item.value), 'Invalid view case.');
    var items = boundItems(view.language, item.spec);
    if (!linked) return;
    var source = items[view.selectFrom];
    check(source && Object.hasOwn(selections, source.language));
    var key = JSON.stringify(source);
    check(!original || original === key, 'Selection source must stay the same.');
    original = key;
    var values = adapters[source.language].choices(source.spec);
    check(Array.isArray(values) && values.length === view.cases.length, 'Expected one case per item.');
  });
}
