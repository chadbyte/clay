var test = require('node:test');
var assert = require('node:assert/strict');

test('small integer matrices agree with independent determinant and adjugate identities', async function () {
  var api = await import('../lib/public/modules/academic-linear.js');
  for (var a=-4; a<=4; a++) for (var b=-4; b<=4; b++) {
    for (var c=-4; c<=4; c++) for (var d=-4; d<=4; d++) {
      var matrix = [[a,b],[c,d]], label = JSON.stringify(matrix);
      var det = a*d - b*c || 0;
      assert.equal(api.linear(matrix,false),det,label);
      var result = api.matrixArithmetic(matrix,[[d,-b],[-c,a]],'multiply');
      assert.deepEqual(result,[[det,0],[0,det]],label);
      if (!det) assert.throws(function () { api.linear(matrix,true); },/Singular/,label);
      else assert.deepEqual(api.linear(matrix,true),[[d/det||0,-b/det||0],[-c/det||0,a/det||0]],label);
    }
  }
});

test('complex conjugates and self-division preserve the real axis across decimal scales',async function () {
  var api = await import('../lib/public/modules/academic-linear.js');
  for (var exponent=-10; exponent<=10; exponent++) {
    for (var x=-6; x<=6; x++) for (var y=-6; y<=6; y++) {
      var a = Number(x+'e'+exponent), b = Number(y+'e'+exponent);
      var label = JSON.stringify([a,b]);
      var norm = Number((x*x+y*y)+'e'+(2*exponent));
      assert.deepEqual(api.complexArithmetic([[a,b],[a,-b]],'*'),[norm,0],label);
      if (x || y) assert.deepEqual(api.complexArithmetic([[a,b],[a,b]],'/'),[1,0],label);
      else assert.throws(function () { api.complexArithmetic([[a,b],[a,b]],'/'); },/zero/,label);
    }
  }
});
