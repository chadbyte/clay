// A small arithmetic grammar. Never pass model input to a JavaScript compiler.
var functions = new Map([
  ['sin', Math.sin], ['cos', Math.cos], ['tan', Math.tan], ['abs', Math.abs],
  ['sqrt', Math.sqrt], ['exp', Math.exp], ['log', Math.log]
]);

function invalid() { throw new Error('Invalid expression'); }

function finite(value) {
  if (!Number.isFinite(value)) invalid();
  return value;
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
      return function (vars) { return finite(functions.get(name)(argument(vars))); };
    }
    if (name === 'pi' || name === 'e' || /^[.0-9]/.test(name)) {
      var n = name === 'pi' ? Math.PI : name === 'e' ? Math.E : finite(Number(name));
      return function () { return n; };
    }
    if (!/^[a-zA-Z]/.test(name)) invalid();
    return function (vars) {
      if (!vars || !Object.hasOwn(vars, name)) invalid();
      return finite(vars[name]);
    };
  }
  function power() {
    if (take('-')) {
      var operand = power();
      return function (v) { return -operand(v); };
    }
    if (take('+')) return power();
    var base = atom();
    if (!take('^')) return base;
    var start = pos;
    var exponent = power();
    tex[start] = '{' + tex[start];
    tex[pos - 1] += '}';
    return function (v) { return finite(Math.pow(base(v), exponent(v))); };
  }
  function combine(a, op, b) {
    return function (v) {
      var x = a(v);
      var y = b(v);
      return finite(op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : x / y);
    };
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
  if (pos !== tokens.length) invalid();
  fn.tex = tex.join('');
  return fn;
}

export function evaluate(expression, variables) {
  return compile(expression)(variables);
}
