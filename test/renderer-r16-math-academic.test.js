var test = require('node:test');
var assert = require('node:assert/strict');

test('derivatives refuse invalid parity and unresolved constant precision', async function () {
  var calculate = (await import('../lib/public/modules/academic-calculation.js')).calculate;
  ['1/(1+(-1)^(10^16+1))','x/(1+(-1)^(10^16+1))',
    '(1+1/10^16)^(10^16)','10^16*log(1+1/10^16)',
    'x+log(exp(1/10^16))'].forEach(function (source) {
    assert.throws(function () { calculate({derivative:source}); }, undefined, source);
  });
  ['(-1)^(10^16+1)','1/(1+(-1)^(10^16+2))','log(1)',
    'log(1e-16)','(1+1/1000)^1000','sin(pi*10^16)'].forEach(function (source) {
    assert.equal(calculate({derivative:source}), '0', source);
  });
});
