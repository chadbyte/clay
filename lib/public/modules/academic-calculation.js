import { add, subtract, multiply, det, inv, transpose, derivative, parse } from '../vendor/answer-math.js';

var operators = new Set(['+', '-', '*', '/', '^']);
var functions = new Set(['sin', 'cos', 'tan', 'abs', 'sqrt', 'exp', 'log']);

function safeDerivative(source, variable) {
  if (typeof source !== 'string' || source.length > 128 || typeof variable !== 'string' || !/^[a-z]$/.test(variable)) throw Error('Invalid derivative');
  var tree = parse(source);
  var count = 0;
  function check(n, depth) {
    count++;
    if (depth > 12 || count > 40) throw Error('Expression is too complex');
    if (n.isParenthesisNode) return check(n.content, depth + 1);
    if (n.isConstantNode) { if (typeof n.value !== 'number' || !Number.isFinite(n.value)) throw Error('Invalid constant'); return; }
    if (n.isSymbolNode) { if (n.name !== variable && n.name !== 'pi' && n.name !== 'e') throw Error('Unknown symbol'); return; }
    if (n.isOperatorNode && operators.has(n.op) && n.implicit !== true && n.args.length <= 2) { n.args.forEach(function (arg) { check(arg, depth + 1); }); return; }
    if (n.isFunctionNode && n.fn && n.fn.isSymbolNode && functions.has(n.fn.name) && n.args.length === 1) { n.args.forEach(function (arg) { check(arg, depth + 1); }); return; }
    throw Error('Unsupported expression node');
  }
  check(tree, 0);
  return derivative(tree, variable, { simplify: false }).toString();
}

function matrix(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12 || !Array.isArray(value[0]) || value[0].length < 1 || value[0].length > 12 || !value.every(function (row) { return Array.isArray(row) && row.length === value[0].length && row.every(Number.isFinite); })) throw Error('Invalid matrix');
  return value;
}

function finiteResult(value) {
  if (typeof value === 'number' && !Number.isFinite(value)) throw Error('Non-finite result');
  if (Array.isArray(value)) value.forEach(finiteResult);
  return value;
}

export function calculate(spec) {
  if (spec.derivative !== undefined) return safeDerivative(spec.derivative, spec.variable === undefined ? 'x' : spec.variable);
  if (spec.matrix !== undefined) {
    var m = matrix(spec.matrix), op = spec.operation, result;
    if (op === 'det' || op === 'inv') {
      if (m.length !== m[0].length) throw Error('Matrix must be square');
      result = op === 'det' ? det(m) : inv(m);
    }
    else if (op === 'transpose') result = transpose(m);
    else if (['add', 'subtract', 'multiply'].indexOf(op) >= 0) {
      var other = matrix(spec.other);
      if (op === 'multiply' ? m[0].length !== other.length : m.length !== other.length || m[0].length !== other[0].length) throw Error('Incompatible dimensions');
      result = ({ add: add, subtract: subtract, multiply: multiply })[op](m, other);
    }
    else throw Error('Invalid matrix operation');
    finiteResult(result);
    return Array.isArray(result) ? JSON.stringify(result) : result;
  }
  throw Error('Unsupported calculation');
}

export async function compute(spec) {
  var result;
  if (spec.derivative !== undefined || spec.matrix !== undefined) result = calculate(spec);
  else if (spec.from !== undefined) {
    var scales = [{ km:1000, m:1, cm:0.01, mm:0.001, ft:0.3048, in:0.0254 }, { kg:1, g:0.001, mg:0.000001 }, { h:3600, min:60, s:1, ms:0.001 }];
    var group = scales.find(function (units) { return typeof spec.from === 'string' && typeof spec.to === 'string' && Object.hasOwn(units,spec.from) && Object.hasOwn(units,spec.to); });
    if (!group || !Number.isFinite(spec.value)) throw Error('Invalid units');
    var converted = (await import('../vendor/answer-math.js')).unit(spec.value,spec.from).toNumber(spec.to);
    if (!Number.isFinite(converted)) throw Error('Invalid conversion');
    result = spec.value + ' ' + spec.from + ' = ' + Number(converted.toPrecision(12)) + ' ' + spec.to;
  } else if (spec.complex !== undefined) {
    var values = spec.complex;
    if (!Array.isArray(values) || values.length !== 2 || !values.every(function (pair) { return Array.isArray(pair) && pair.length === 2 && pair.every(function (n) { return Number.isFinite(n) && (n === 0 || Math.abs(n) >= 1e-12) && Math.abs(n) <= 1e12; }); })) throw Error('Invalid complex values');
    var a=values[0][0], b=values[0][1], c=values[1][0], d=values[1][1], math=await import('../vendor/answer-math.js');
    if (spec.operator === '/' && c === 0 && d === 0) throw Error('Division by zero');
    var left=math.complex(a,b), right=math.complex(c,d), value;
    if (spec.operator === '+') value=math.add(left,right);
    else if (spec.operator === '-') value=math.subtract(left,right);
    else if (spec.operator === '*') value=math.multiply(left,right);
    else if (spec.operator === '/') value=math.divide(left,right);
    else throw Error('Invalid complex operator');
    var pairs=[values[0],values[1],[value.re,value.im]];
    if (pairs[2].some(function (n) { return !Number.isFinite(n); })) throw Error('Invalid complex result');
    function show(pair) { return '(' + pair[0] + (pair[1] < 0 ? ' − ' : ' + ') + Math.abs(pair[1]) + 'i)'; }
    result=show(pairs[0]) + ' ' + spec.operator + ' ' + show(pairs[1]) + ' = ' + show(pairs[2]);
  } else throw Error('Unsupported calculation');
  var text = typeof result === 'string' ? result : String(result);
  if (text.length > 12000) throw Error('Calculation result too large');
  return text;
}
