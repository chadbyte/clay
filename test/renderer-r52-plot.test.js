var test = require('node:test');
var assert = require('node:assert/strict');
test('unary functions preserve narrow peak bounds through composition',async function () {
  var {compile} = await import('../lib/public/modules/answer-expression.js');
  var {sampleCurve} = await import('../lib/public/modules/answer-sampling.js');
  function plot(term) {
    var fn = compile('sin(x)+1/(1+10^16*('+term+'))');
    return sampleCurve(function (x) { return fn({x}); },0,1,function (a,b) { return fn.bounds({x:[a,b]}); });
  }
  for (var term of ['abs(x-C)','sqrt((x-C)^2)','((x-C)^2)^0.5','log(1+(x-C)^2)','sin(x-C)^2','1-cos(x-C)','tan(x-C)^2']) {
    assert.throws(function () { plot(term.replace('C','0.123456789')); },/Unresolved/,term);
  }
  for (var smooth of ['abs(x-2)','sqrt(x+1)','log(x+2)','2+sin(x)','2+cos(x)','tan(x)+1']) plot(smooth);
});
