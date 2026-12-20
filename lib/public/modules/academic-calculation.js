import { literal, operation, trigValue, exactNumber, denominatorValue, domainValue } from './answer-exact-domain.js';
import { linear, matrixArithmetic, complexArithmetic, convertUnits } from './academic-linear.js';
import { transpose, derivative, parse } from '../vendor/answer-math.js';

var operators = new Set(['+', '-', '*', '/', '^']);
var functions = new Set(['sin', 'cos', 'tan', 'abs', 'sqrt', 'exp', 'log']);

function angleTerm(n, literals) {
  if (n.isParenthesisNode) return angleTerm(n.content, literals);
  if (n.isSymbolNode) return n.name === 'pi' || n.name === 'e' ? literal(n.name) : undefined;
  if (n.isConstantNode) return literal(literals.get(n) ?? n.value);
  var a = angleTerm(n.args[0], literals);
  if (n.isFunctionNode) return operation(n.fn.name, a);
  if (n.args.length === 1) return n.op === '-' ? operation('negate', a) : a;
  return operation(n.op, a, angleTerm(n.args[1], literals));
}

function constantFunction(name, argument, value, literals) {
  if (name === 'sin' || name === 'cos' || name === 'tan') {
    var angle = angleTerm(argument, literals);
    if (angle || argument.filter(function (n) { return n.isSymbolNode && n.name === 'pi'; }).length) {
      return trigValue(name, angle, value);
    }
  }
  value = domainValue(name, angleTerm(argument, literals), value);
  return Math[name](value);
}

function safeDerivative(source, variable) {
  if (typeof source !== 'string' || source.length > 128 || typeof variable !== 'string' || variable === 'e' || !/^[a-z]$/.test(variable)) throw Error('Invalid derivative');
  var tree = parse(source);
  // The parser converts decimal tokens to doubles. Keep the original spelling
  // on constant nodes so rounding cannot create a symbolic pole.
  var tokens = source.match(/(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) || [];
  var literals = new WeakMap();
  var count = 0;
  function check(n, depth) {
    count++;
    if (depth > 12 || count > 40) throw Error('Expression is too complex');
    if (n.isParenthesisNode) return check(n.content, depth + 1);
    if (n.isConstantNode) {
      if (typeof n.value !== 'number' || !Number.isFinite(n.value)) throw Error('Invalid constant');
      var token = tokens.shift();
      if (Number(token) === n.value) literals.set(n, token);
      return;
    }
    if (n.isSymbolNode) { if (n.name !== variable && n.name !== 'pi' && n.name !== 'e') throw Error('Unknown symbol'); return; }
    if (n.isOperatorNode && operators.has(n.op) && n.implicit !== true && n.args.length <= 2) { n.args.forEach(function (arg) { check(arg, depth + 1); }); return; }
    if (n.isFunctionNode && n.fn && n.fn.isSymbolNode && functions.has(n.fn.name) && n.args.length === 1) { n.args.forEach(function (arg) { check(arg, depth + 1); }); return; }
    throw Error('Unsupported expression node');
  }
  check(tree, 0);
  function constant(n) {
    if (n.isParenthesisNode) return constant(n.content);
    if (n.isConstantNode) return n.value;
    if (n.isSymbolNode) return n.name === 'pi' ? Math.PI : n.name === 'e' ? Math.E : undefined;
    var values = n.args.map(constant);
    if (n.isOperatorNode && n.op === '/') {
      values[1] = denominatorValue(angleTerm(n.args[1], literals), values[1]);
    }
    if (n.isOperatorNode && n.op === '/' && values[1] === 0) {
      throw Error('Division by zero');
    }
    if (n.isOperatorNode && n.op === '^' && values[1] < 0) {
      values[0] = denominatorValue(angleTerm(n.args[0], literals), values[0]);
    }
    // A constant base raised to a variable expression introduces log(base)
    // in its derivative. Refuse nonpositive or unresolved bases before the
    // differentiator can erase the source domain or emit an invalid logarithm.
    if (n.isOperatorNode && n.op === '^' && values[0] !== undefined && values[1] === undefined) {
      domainValue('log', angleTerm(n.args[0], literals), values[0]);
    }
    if (values.includes(undefined)) return undefined;
    var a = values[0];
    var b = values[1];
    var value;
    if (n.isFunctionNode) value = constantFunction(n.fn.name, n.args[0], a, literals);
    else if (n.op === '+') value = values.length === 1 ? a : a + b;
    else if (n.op === '-') value = values.length === 1 ? -a : a - b;
    else if (n.op === '*') value = a * b;
    else if (n.op === '/') value = a / b;
    else {
      a = domainValue('^', angleTerm(n.args[0], literals), a, angleTerm(n.args[1], literals));
      value = Math.pow(a, b);
    }
    var exact = exactNumber(angleTerm(n, literals));
    if (exact !== undefined) value = exact;
    if (!Number.isFinite(value)) throw Error('Invalid constant subexpression');
    return value;
  }
  constant(tree);
  // The vendor differentiator recognises numeric zero and one using a
  // tolerance even with simplify:false. Opaque constants prevent that loss;
  // restore their original spelling only when serialising the result.
  var constants = new Map();
  var protectedTree = tree.transform(function (node) {
    var text;
    var exact = angleTerm(node, literals);
    // Genuine zero and one keep their domain-safe derivative rules, such
    // as d(x^0)/dx = 0 at x = 0. Rounded neighbours stay protected.
    if (exact && !exact.symbol && !exact.terms && exact.power === 0 &&
        exact.den === 1n && (exact.num === 0n || exact.num === 1n)) return parse(String(exact.num));
    if (node.isConstantNode) text = literals.get(node) ?? String(node.value);
    else {
      if (exactNumber(exact) === undefined) return node;
      text = '(' + exact.num + (exact.den === 1n ? '' : ' / ' + exact.den) + ')';
    }
    var name = 'clayConstant' + constants.size;
    constants.set(name, text);
    return parse(name);
  });
  return derivative(protectedTree, variable, { simplify: false }).toString({
    handler: function (node) { return node.isSymbolNode ? constants.get(node.name) : undefined; }
  });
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
      result = linear(m, op === 'inv');
    }
    else if (op === 'transpose') result = transpose(m);
    else if (['add', 'subtract', 'multiply'].indexOf(op) >= 0) {
      var other = matrix(spec.other);
      if (op === 'multiply' ? m[0].length !== other.length : m.length !== other.length || m[0].length !== other[0].length) throw Error('Incompatible dimensions');
      result = matrixArithmetic(m, other, op);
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
    var converted = convertUnits(spec.value,group[spec.from],group[spec.to]);
    if (!Number.isFinite(converted)) throw Error('Invalid conversion');
    result = spec.value + ' ' + spec.from + ' = ' + converted + ' ' + spec.to;
  } else if (spec.complex !== undefined) {
    var values = spec.complex;
    if (!Array.isArray(values) || values.length !== 2 || !values.every(function (pair) { return Array.isArray(pair) && pair.length === 2 && pair.every(function (n) { return Number.isFinite(n) && (n === 0 || Math.abs(n) >= 1e-12) && Math.abs(n) <= 1e12; }); })) throw Error('Invalid complex values');
    var pairs = [values?.[0], values?.[1], complexArithmetic(values, spec.operator)];
    function show(pair) { return '(' + pair[0] + (pair[1] < 0 ? ' − ' : ' + ') + Math.abs(pair[1]) + 'i)'; }
    result=show(pairs[0]) + ' ' + spec.operator + ' ' + show(pairs[1]) + ' = ' + show(pairs[2]);
  } else throw Error('Unsupported calculation');
  var text = typeof result === 'string' ? result : String(result);
  if (text.length > 12000) throw Error('Calculation result too large');
  return text;
}
