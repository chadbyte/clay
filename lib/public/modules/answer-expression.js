import { literal, operation, trigValue, exactNumber, denominatorValue, domainValue, resultValue } from './answer-exact-domain.js';

// A small arithmetic grammar. Never pass model input to a JavaScript compiler.
var functions = new Map([['sin', Math.sin], ['cos', Math.cos], ['tan', Math.tan], ['abs', Math.abs], ['sqrt', Math.sqrt], ['exp', Math.exp], ['log', Math.log]]);
function invalid() {
  throw new Error('Invalid expression');
}
function finite(value) {
  if (!Number.isFinite(value)) invalid();
  return value;
}

// Conservative interval propagation exposes features that point samples can miss.
function bounded(fn, read, exact) {
  fn.exact = exact;
  fn.bounds = read;
  return fn;
}
function interval(op, a, b) {
  if (!a || b === null) return null;
  var values;
  if (op === '+') return [a[0] + b[0], a[1] + b[1]];
  if (op === '-') return [a[0] - b[1], a[1] - b[0]];
  if (op === '*' || op === '/') {
    if (op === '/' && b[0] <= 0 && b[1] >= 0) return null;
    if (op === '/') b = [1 / b[1], 1 / b[0]];
    values = [a[0] * b[0], a[0] * b[1], a[1] * b[0], a[1] * b[1]];
  } else if (op === '^') {
    if (b[0] !== b[1] || !Number.isFinite(b[0]) || (!Number.isInteger(b[0]) && a[0] < 0)) return null;
    if (b[0] < 0) return interval('/',[1,1],interval('^',a,[-b[0],-b[0]]));
    values = [Math.pow(a[0], b[0]), Math.pow(a[1], b[0])];
    if (b[0] > 0 && b[0] % 2 === 0 && a[0] <= 0 && a[1] >= 0) values.push(0);
  } else if (op === 'abs') {
    values = [Math.abs(a[0]), Math.abs(a[1])];
    if (a[0] <= 0 && a[1] >= 0) values.push(0);
  } else if (op === 'sqrt' || op === 'log') {
    if (a[1] < 0 || (op === 'log' && a[1] === 0)) return null;
    return [Math[op](Math.max(0, a[0])), Math[op](a[1])];
  } else if (op === 'sin' || op === 'cos' || op === 'tan') {
    // Endpoints alone miss turning points. Only reduce angles while
    // the period index is reliable at this precision.
    if (Math.max(Math.abs(a[0]),Math.abs(a[1])) > 1e12) return null;
    var first = op === 'cos' ? 0 : Math.PI / 2;
    var period = op === 'tan' ? Math.PI : 2 * Math.PI;
    function contains(offset) {
      return Math.ceil((a[0] - offset) / period) <= Math.floor((a[1] - offset) / period);
    }
    values = [Math[op](a[0]),Math[op](a[1])];
    if (contains(first)) {
      if (op === 'tan') return null;
      values.push(1);
    }
    if (op !== 'tan' && contains(first + Math.PI)) values.push(-1);
  } else if (op === 'exp') {
    return [Math.exp(a[0]), Math.exp(a[1])];
  } else {
    return null;
  }
  return [Math.min.apply(null, values), Math.max.apply(null, values)];
}
export function compile(expression) {
  if (typeof expression !== 'string' || expression.length > 256) invalid();
  var tokens = expression.match(/\d+(?:\.\d*)?|\.\d+|[a-zA-Z][a-zA-Z0-9]*|\S/g);
  if (!tokens || tokens.length > 128) invalid();
  var tex = tokens.map(function (token) {
    if (token === '*') return ' \\cdot ';
    if (token === 'pi') return '\\pi ';
    if (functions.has(token)) return '\\operatorname{' + token + '}';
    return token;
  });
  // Fold angle factors once, including repeated non-algebraic terms.
  function isTrig(name) { return name === 'sin' || name === 'cos' || name === 'tan'; }
  // Nested trig needs the same symbolic subtree at multiple levels. Share
  // it only during one evaluation, even when callers reuse a variables object.
  var memo;
  function resolve(term, vars) {
    if (typeof term !== 'function') return term;
    if (!memo) return term(vars);
    if (!memo.has(term)) memo.set(term, term(vars));
    return memo.get(term);
  }
  // Evaluate children first so exact simplification cannot conceal an invalid
  // intermediate operation. Then use the same rational result in every role.
  function evaluated(fn, read, exact) {
    var constant = typeof exact === 'function' ? undefined : exactNumber(exact);
    return bounded(function (vars) {
      var numeric = finite(fn(vars));
      var normal = typeof exact === 'function' ? exactNumber(resolve(exact, vars)) : constant;
      return normal === undefined ? numeric : normal;
    }, read, exact);
  }
  function factor(op, left, right) {
    var a = left.exact, b = right?.exact;
    if (typeof a !== 'function' && typeof b !== 'function') return operation(op, a, b);
    return function (vars) { return operation(op, resolve(a, vars), resolve(b, vars)); };
  }
  var features = [];
  var pos = 0;
  function take(token) {
    if (tokens[pos] !== token) return false;
    pos++;
    return true;
  }
  function atom() {
    var name = tokens[pos++];
    if (!name) invalid();
    if (name === '(' || functions.has(name)) {
      if (name !== '(' && !take('(')) invalid();
      var argument = sum();
      if (!take(')')) invalid();
      if (name === '(') return argument;
      var trig = isTrig(name);
      var evaluate = evaluated(function (vars) {
        var value = argument(vars);
        if (trig) return finite(trigValue(name, resolve(argument.exact, vars), value));
        var exact = exactNumber(resolve(argument.exact, vars));
        if (exact !== undefined) value = exact;
        value = domainValue(name, resolve(argument.exact, vars), value);
        var result = finite(functions.get(name)(value));
        if (name === 'exp' && result === 0) throw Error('Unresolved numeric underflow');
        return result;
      }, function (vars) {
        return interval(name, argument.bounds(vars));
      }, factor(name, argument));
      if (name === 'exp') features.push(evaluate);
      return evaluate;
    }
    if (name === 'pi' || name === 'e' || /^[.0-9]/.test(name)) {
      var n = name === 'pi' ? Math.PI : name === 'e' ? Math.E : finite(Number(name));
      return evaluated(function () {
        return n;
      }, function () {
        return [n, n];
      }, literal(name));
    }
    if (!/^[a-zA-Z]/.test(name)) invalid();
    return evaluated(function (vars) {
      if (!vars || !Object.hasOwn(vars, name)) invalid();
      return finite(vars[name]);
    }, function (vars) {
      var value = vars[name];
      return Array.isArray(value) ? value : Number.isFinite(value) ? [value, value] : null;
    }, function (vars) { return literal(vars[name]); });
  }
  function power() {
    if (take('-')) {
      var operand = power();
      return evaluated(function (v) {
        return -operand(v);
      }, function (v) {
        var a = operand.bounds(v);
        return a ? [-a[1], -a[0]] : null;
      }, factor('negate', operand));
    }
    if (take('+')) return power();
    var base = atom();
    if (!take('^')) return base;
    var start = pos;
    var exponent = power();
    tex[start] = '{' + tex[start];
    tex[pos - 1] += '}';
    var powered = evaluated(function (v) {
      var value = base(v), power = exponent(v);
      if (power < 0) {
        value = denominatorValue(resolve(base.exact, v), value);
      }
      value = domainValue('^', resolve(base.exact, v), value, resolve(exponent.exact, v));
      var result = finite(Math.pow(value, power));
      if (result === 0 && value !== 0) throw Error('Unresolved numeric underflow');
      return result;
    }, function (v) {
      return interval('^', base.bounds(v), exponent.bounds(v));
    }, factor('^', base, exponent));
    if (typeof exponent.exact === 'function' || exactNumber(exponent.exact) < 0) features.push(powered);
    return powered;
  }
  function combine(a, op, b) {
    var combined = evaluated(function (v) {
      var x = a(v);
      var y = b(v);
      if (op === '/') {
        y = denominatorValue(resolve(b.exact, v), y);
        if (y === 0) invalid();
      }
      var result = finite(op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : x / y);
      if ((op === '*' || op === '/') && result === 0 && x !== 0 && y !== 0) {
        throw Error('Unresolved numeric underflow');
      }
      return result;
    }, function (v) {
      return interval(op, a.bounds(v), b.bounds(v));
    }, factor(op, a, b));
    if (op === '/') features.push(combined);
    return combined;
  }
  function product() {
    var left = power();
    while (take('*') || take('/')) left = combine(left, tokens[pos - 1], power());
    return left;
  }
  function sum() {
    var left = product();
    while (take('+') || take('-')) left = combine(left, tokens[pos - 1], product());
    return left;
  }
  var fn = sum();
  var expressionFn = fn;
  fn = bounded(function (vars) {
    var previous = memo;
    memo = new Map();
    try {
      var numeric = expressionFn(vars);
      return finite(resultValue(resolve(expressionFn.exact, vars), numeric));
    } finally {
      memo = previous;
    }
  }, expressionFn.bounds, expressionFn.exact);
  if (pos !== tokens.length) invalid();
  // Inspect exponential and rational components before combining them with unsupported
  // functions or offsets. Component-relative checks also preserve small peaks.
  var expressionBounds = fn.bounds;
  var featureBounds = features.map(function (feature) {
    return feature.bounds;
  });
  fn.bounds = function (vars) {
    var range = vars.x;
    if (Array.isArray(range)) {
      features.forEach(function (feature, index) {
        var enclosure = featureBounds[index](vars);
        if (!enclosure) return;
        var values = [0, 0.3819660112501051, 0.5, 1].map(function (fraction) {
          return feature({
            ...vars,
            x: range[0] + (range[1] - range[0]) * fraction
          });
        });
        var spread = Math.max.apply(null, values) - Math.min.apply(null, values);
        var scale = Math.max(Math.abs(enclosure[0]), Math.abs(enclosure[1]));
        if (enclosure[1] - enclosure[0] > Math.max(spread * 100, scale * 0.05)) {
          throw Error('Unresolved feature; narrow the plot interval');
        }
      });
    }
    return features.length ? expressionBounds(vars) : null;
  };
  fn.tex = tex.join('');
  return fn;
}
export function evaluate(expression, variables) {
  return compile(expression)(variables);
}
