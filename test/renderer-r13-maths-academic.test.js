var test = require('node:test');
var assert = require('node:assert/strict');

test('singular determinants and inverses agree across scale and permutation', async function () {
  var calculate = (await import('../lib/public/modules/academic-calculation.js')).calculate;
  var matrices = [
    [[1,2,3],[4,5,6],[7,8,9]],
    [[7,8,9],[1,2,3],[4,5,6]],
    [[3,1,2],[6,4,5],[9,7,8]],
    [[0.1,0.2,0.3],[0.4,0.5,0.6],[0.7,0.8,0.9]],
    [[1e-100,2e-100,3e-100],[4e-100,5e-100,6e-100],[7e-100,8e-100,9e-100]],
    [[1e100,2e100,3e100],[4e100,5e100,6e100],[7e100,8e100,9e100]],
    [[1,2,3,4],[2,4,6,8],[0,1,0,1],[1,0,1,0]],
    [[0,0],[0,0]]
  ];
  matrices.forEach(function (matrix) {
    assert.equal(calculate({matrix:matrix, operation:'det'}), 0, JSON.stringify(matrix));
    assert.throws(function () { calculate({matrix:matrix, operation:'inv'}); }, undefined, JSON.stringify(matrix));
  });
});

function identity(matrix, inverse) {
  matrix.forEach(function (row, i) {
    row.forEach(function (_, j) {
      var value = row.reduce(function (sum, cell, k) { return sum + cell * inverse[k][j]; }, 0);
      assert.ok(Math.abs(value - Number(i === j)) <= 1e-9, 'identity ' + i + ',' + j + ': ' + value);
    });
  });
}

test('small nonsingular matrices retain finite inverses and determinant sign', async function () {
  var calculate = (await import('../lib/public/modules/academic-calculation.js')).calculate;
  var cases = [
    [[[1,2],[3,4]], -2],
    [[[0,1],[1,0]], -1],
    [[[1e-100,0,0],[0,2e-100,0],[0,0,3e-100]], 6e-300],
    [[[1e-200,0],[0,1e200]], 1],
    [[[1,1],[1,1.0000000001]], 1e-10],
    [[[0.000001,0.000002],[0.000003,0.000005]], -1e-12]
  ];
  cases.forEach(function (pair) {
    var determinant = calculate({matrix:pair[0], operation:'det'});
    assert.ok(Math.abs(determinant / pair[1] - 1) < 1e-12, String(determinant));
    var inverse = JSON.parse(calculate({matrix:pair[0], operation:'inv'}));
    identity(pair[0], inverse);
    identity(inverse, pair[0]);
  });
  assert.throws(function () {
    calculate({matrix:[[1,1],[1,1.000000000000001]], operation:'inv'});
  }, /verified/);
  var diagonal = Array.from({length:12}, function (_, i) {
    return Array.from({length:12}, function (_, j) { return i === j ? i + 1 : 0; });
  });
  identity(diagonal, JSON.parse(calculate({matrix:diagonal, operation:'inv'})));
  assert.throws(function () { calculate({matrix:Array.from({length:13}, function () { return [1]; }), operation:'inv'}); });
});

test('derivatives preserve tiny and near-one powers without approximate simplification', async function () {
  var calculate = (await import('../lib/public/modules/academic-calculation.js')).calculate;
  var math = await import('../lib/public/vendor/answer-math.js');
  var cases = [
    ['x^1e-16', 1e-16], ['10^16*x^1e-16', 1], ['x^-1e-16', -1e-16],
    ['x^(1e-16+1e-16)', 2e-16], ['x^(1-0.9999999999999999)', 1e-16],
    ['sin(1e-16*x)', Math.cos(1e-16)*1e-16], ['x/1e16', 1e-16]
  ];
  cases.forEach(function (pair) {
    var result = calculate({derivative:pair[0]});
    var value = math.parse(result).evaluate({x:1});
    assert.ok(Math.abs(value / pair[1] - 1) < 1e-12, pair[0] + ': ' + result);
  });
  ['1.0000000000000001','0.9999999999999999'].forEach(function (power) {
    var result = calculate({derivative:'x^' + power});
    assert.ok(result.includes(power), result);
    assert.match(result, /x \^/);
  });
  ['log(0)', 'sqrt(-1)', 'x/(2-2)', 'x=1', 'x'.repeat(129)].forEach(function (source) {
    assert.throws(function () { calculate({derivative:source}); });
  });
  assert.equal(calculate({derivative:'x'}), '1');
  assert.equal(calculate({derivative:'x^0'}), '0');
  assert.equal(calculate({derivative:'x^1'}), '1');
  assert.equal(calculate({derivative:'x^(2-2)'}), '0');
  assert.match(calculate({derivative:'sin(t)', variable:'t'}), /cos\(t\)/);
});

test('worker previews refuse singular inversion and retain exact derivative terms on replay', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var pass = 0; pass < 2; pass++) {
    await page.evaluate(async function () {
      var main = document.querySelector('main');
      main.replaceChildren();
      main.className = 'msg-assistant';
      [
        {matrix:[[1,2,3],[4,5,6],[7,8,9]], operation:'inv'},
        {matrix:[[1,2,3],[4,5,6],[7,8,9]], operation:'det'},
        {matrix:[[1e-100,0],[0,2e-100]], operation:'inv'},
        {derivative:'10^16*x^1e-16'},
        {derivative:'x^1.0000000000000001'}
      ].forEach(function (spec) {
        var pre = document.createElement('pre');
        var code = document.createElement('code');
        code.className = 'language-clay-academic';
        code.textContent = JSON.stringify(Object.assign({kind:'math'}, spec));
        pre.append(code);
        main.append(pre);
      });
      (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
    });
    await page.waitForFunction(function () {
      return document.querySelectorAll('main pre[data-answer="unavailable"]').length === 1 &&
        document.querySelectorAll('main .answer-content output').length === 4;
    });
    var outputs = await page.locator('main .answer-content output').allTextContents();
    assert.equal(outputs[0], '0');
    identity([[1e-100,0],[0,2e-100]], JSON.parse(outputs[1]));
    assert.match(outputs[2], /1e-16/);
    assert.ok(outputs[3].includes('1.0000000000000001'));
  }
});

test('constant bases with variable powers require a resolved positive domain', async function () {
  var calculate = (await import('../lib/public/modules/academic-calculation.js')).calculate;
  var math = await import('../lib/public/vendor/answer-math.js');
  ['0^x', '(-1)^x', '(1-2)^x', 'sin(pi)^x', '(-pi)^x',
    '(log(exp(0.1))-0.1)^x', '0^(x+1)', '(-1)^(x^2)'].forEach(function (source) {
    assert.throws(function () { calculate({derivative:source}); }, undefined, source);
  });
  [['x^0', 0], ['x^1', 1], ['x^(2-2)', 0], ['x^(2-1)', 1]].forEach(function (pair) {
    var result = calculate({derivative:pair[0]});
    assert.equal(math.parse(result).evaluate({x:0}), pair[1], result);
  });
  [['1^x', 0], ['2^x', Math.log(2)], ['pi^x', Math.log(Math.PI)],
    ['0.0000000000000001^x', Math.log(1e-16)]].forEach(function (pair) {
    var result = calculate({derivative:pair[0]});
    assert.ok(Math.abs(math.parse(result).evaluate({x:0}) - pair[1]) < 1e-12, result);
  });
});
