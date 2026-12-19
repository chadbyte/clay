var test = require('node:test');
var assert = require('node:assert/strict');

async function validator() {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  return function (spec) {
    api.validateSource(JSON.stringify(spec), entry.schema, entry.constraints, entry.version);
  };
}

test('preserve legacy products up to 16 and operation matrices up to 12', async function () {
  var check = await validator();
  function product(size) {
    return { kind:'math', a:[Array(size).fill(1)], b:Array(size).fill([1]) };
  }
  check(product(13));
  check(product(16));
  assert.throws(function () { check(product(17)); });
  check({ kind:'math', matrix:product(12).a, operation:'transpose' });
  assert.throws(function () { check({ kind:'math', matrix:product(13).a, operation:'transpose' }); });
});

test('a linked or standalone formula cannot hide a different calculation', async function () {
  var check = await validator();
  var bind = (await import('../lib/public/modules/answer-bindings.js')).parameterItems;
  var spec = { kind:'math', expression:'a*2' };
  var view = { language:'clay-academic', parameter:'a', spec:spec };
  assert.equal(bind(view, 3)[0].spec.variables.a, 3);
  for (var extra of [{polynomial:[1,2]}, {a:[[1]],b:[[1]]}, {derivative:'x'}, {matrix:[[1]]}, {from:'m'}, {complex:[[1,0],[1,0]]}]) {
    view.spec = Object.assign({}, spec, extra);
    assert.throws(function () { check(view.spec); });
    assert.throws(function () { bind(view, 3); });
  }
});
