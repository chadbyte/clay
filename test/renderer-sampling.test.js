var test = require('node:test');
var assert = require('node:assert/strict');
test('refuse unresolved poles and oscillations within the sampling budget', async function () {
  var sample = (await import('../lib/public/modules/answer-sampling.js')).sampleCurve;
  var compile = (await import('../lib/public/modules/answer-expression.js')).compile;
  function curve(expression) {
    var fn = compile(expression);
    return sample(function (x) { return fn({ x: x }); }, -1, 1);
  }
  assert.throws(function () { curve('1/x'); });
  assert.throws(function () { curve('1/(x-0.005)'); });
  assert.throws(function () { curve('sin(200*pi*x)'); });
  assert.equal(curve('x^2')[100].y, 0);
});
test('parameters must affect visible data', async function () {
  var bind = (await import('../lib/public/modules/answer-bindings.js')).parameterItems;
  assert.throws(function () { bind({ language:'clay-plot', parameter:'sin', spec:{kind:'function', expression:'sin(x)'} }, 2); }, /Unused/);
  assert.throws(function () { bind({ language:'vega-lite', parameter:'a', spec:{encoding:{x:{field:'x'},y:{field:'y'}},data:{values:[{x:1,y:2,z:{parameter:'a'}}]}} }, 2); }, /Unused/);
});
