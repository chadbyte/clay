var test = require('node:test');
var assert = require('node:assert/strict');
test('derivatives reject undefined constant subexpressions', async function () {
  var calculate = (await import('../lib/public/modules/academic-calculation.js')).calculate;
  var invalidExpressions = [
    '1/0',
    'x+1/0',
    '0*(1/0)',
    'sqrt(-1)+x',
    'log(0)+x',
    'x/0',
    'x/(2-2)',
    'sin(x)/(1-1)'
  ];
  for (var expression of invalidExpressions) {
    assert.throws(function () {
      calculate({ derivative: expression });
    });
  }
  assert.doesNotThrow(function () {
    calculate({ derivative: 'x/(2+2)' });
  });
  assert.match(calculate({
    derivative: 'x^2+1/2'
  }), /x/);
});
test('sequence columns align for wide names and tabs; async model uses current residue', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () {
    app.server.close();
  });
  var browser = await require('playwright').chromium.launch();
  t.after(function () {
    return browser.close();
  });
  var page = await browser.newPage();
  await page.goto(app.url);
  var rejected = await page.evaluate(async function () {
    var calculate = (await import('/modules/academic-calculation.js')).calculate;
    return ['x/0', 'x/(2-2)'].every(function (expression) {
      try {
        calculate({ derivative: expression });
        return false;
      } catch (error) {
        return error.message === 'Division by zero';
      }
    });
  });
  assert.equal(rejected, true);
  var aligned = await page.evaluate(async function () {
    var api = await import('/modules/academic-index.js');
    var root = document.querySelector('main');
    root.replaceChildren();
    await api.render(root, JSON.stringify({
      kind: 'sequence',
      rows: [{
        name: '界'.repeat(24),
        sequence: 'ACGT'
      }, {
        name: 'A\tB',
        sequence: 'ACGT'
      }]
    }));
    var pre = root.querySelector('pre');
    if (!pre.querySelector('[data-sequence]')) return false;
    var xs = Array.from(pre.querySelectorAll('[data-sequence]')).map(function (el) {
      return el.getBoundingClientRect().x;
    });
    return xs.length === 3 && xs.every(function (x) {
      return x === xs[0];
    });
  });
  assert.equal(aligned, true);
  await page.route('**/academic-molecule.js', async function (route) {
    await new Promise(function (r) {
      setTimeout(r, 200);
    });
    await route.continue();
  });
  // PDB supplies two independently selectable residues before the lazy viewer loads.
  await page.evaluate(async function () {
    var api = await import('/modules/academic-structure.js');
    var root = document.querySelector('main');
    root.replaceChildren();
    api.render(root, {
      pdb: 'ATOM      1  CA  GLY A   1       0.000   0.000   0.000  1.00 10.00           C\nATOM      2  CA  GLY A   2       3.000   0.000   0.000  1.00 10.00           C'
    });
  });
  await page.getByLabel('Structure representation').selectOption('Ball and stick');
  await page.getByLabel('Highlight residue').selectOption('A 2 GLY');
  await page.frameLocator('main iframe').locator('body[data-ready]').waitFor();
  assert.equal(await page.locator('main iframe').evaluate(function (frame) {
    return frame.clayModel.residue;
  }), 'A 2 GLY');
});
