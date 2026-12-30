var test = require('node:test');
var assert = require('node:assert/strict');

var invalid = ['C.C', 'C'.repeat(65), 'C1CC1'.repeat(9), 'C C', 'C<C', 'C' + '-'.repeat(160)];
var valid = ['CC', ' C=C ', 'c1ccccc1', '[NH4+]', 'C'.repeat(64), 'C1CC1'.repeat(8)];

test('reaction catalogue exposes and enforces the standalone SMILES envelope', async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function validate(smiles, side) {
    var spec = {kind: 'reaction', reactants: [{formula: 'C'}], products: [{formula: 'C'}]};
    spec[side][0].smiles = smiles;
    return api.validateSource(JSON.stringify(spec), entry.schema, entry.constraints, entry.version);
  }
  for (var side of ['reactants', 'products']) {
    valid.forEach(function (smiles) { validate(smiles, side); });
    invalid.forEach(function (smiles) {
      assert.throws(function () { validate(smiles, side); }, undefined, smiles);
    });
  }
  var rule = entry.schema.variants.reaction.properties.reactants.items.properties.smiles;
  assert.equal(rule.format, 'connected-smiles');
  assert.equal(rule.maxTrimmedLength, 160);
  assert.equal(rule.maxAtoms, 64);
  assert.equal(rule.maxDigits, 16);
  assert.equal(rule.connected, true);
  assert.ok(rule.pattern);
});

test('standalone and reaction rendering agree on connected molecule limits', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var results = await page.evaluate(async function (cases) {
    var standalone = await import('/modules/answer-smiles.js');
    var academic = await import('/modules/academic-index.js');
    var results = [];
    for (var source of cases) {
      var row = [];
      for (var mode of ['standalone', 'reaction']) {
        var root = document.createElement('div');
        try {
          if (mode === 'standalone') standalone.render(root, source);
          else await academic.render(root, JSON.stringify({
            kind: 'reaction', reactants: [{formula: 'C', smiles: source}], products: [{formula: 'C'}]
          }));
          var host = root.querySelector('[data-preview-shadow]');
          row.push(!!host && !!host.shadowRoot.querySelector('svg'));
        } catch (error) { row.push(false); }
      }
      results.push(row);
    }
    return results;
  }, valid.concat(invalid));
  assert.deepEqual(results, valid.map(function () { return [true, true]; }).concat(
    invalid.map(function () { return [false, false]; })));

  var checked = await page.evaluate(async function (cases) {
    var catalog = await import('/modules/answer-registry/catalog.js');
    var entry = catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
    var results = [];
    for (var smiles of cases) {
      var source = JSON.stringify({
        kind: 'reaction', reactants: [{formula: 'C', smiles: smiles}], products: [{formula: 'C'}]
      });
      results.push(await new Promise(function (resolve, reject) {
        var worker = new Worker('/modules/answer-registry/check-worker.js', {type: 'module'});
        var timer = setTimeout(function () { worker.terminate(); reject(Error('Validation timed out')); }, 5000);
        worker.onmessage = function (event) {
          clearTimeout(timer);
          worker.terminate();
          resolve(event.data !== null);
        };
        worker.onerror = function (event) {
          clearTimeout(timer);
          worker.terminate();
          reject(Error(event.message));
        };
        worker.postMessage({source: source, schema: entry.schema, limits: entry.constraints, version: entry.version});
      }));
    }
    return results;
  }, valid.concat(invalid));
  assert.deepEqual(checked, valid.map(function () { return true; }).concat(invalid.map(function () { return false; })));
});
