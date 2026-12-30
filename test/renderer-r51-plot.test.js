var test = require('node:test');
var assert = require('node:assert/strict');
test('a smooth trend cannot hide an unresolved rational peak',async function () {
  var {compile} = await import('../lib/public/modules/answer-expression.js');
  var {sampleCurve} = await import('../lib/public/modules/answer-sampling.js');
  function plot(expr) {
    var fn = compile(expr);
    return sampleCurve(function (x) { return fn({x}); },0,1,function (a,b) { return fn.bounds({x:[a,b]}); });
  }
  assert.throws(function () { plot('sin(x)+1/(1+10^16*(x-0.123456789)^2)'); },/Unresolved/);
  assert.throws(function () { plot('cos(x)+(1+10^16*(x-0.123456789)^2)^-1'); },/Unresolved/);
  assert.throws(function () { plot('cos(x)+(1+10^16*(x-0.123456789)^2)^(-1)'); },/Unresolved/);
  plot('sin(x)+1/(1+x^2)');
  plot('1/(1+x-x)');
});
