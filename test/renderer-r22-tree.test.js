var test = require('node:test');
var assert = require('node:assert/strict');

test('catalogue distinguishes syntax trees and multi-parent family graphs', async function () {
  var entry = (await require('../lib/answer-renderer-reference').reference('catalog')).entries.find(function (item) {
    return item.id === 'clay-tree';
  });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function check(kind, edges, ids) {
    var nodes = (ids || ['a','b','c']).map(function (id) { return {id,label:'Name'}; });
    api.validateSource(JSON.stringify({title:'Test',kind,nodes,edges}),entry.schema,entry.constraints,entry.version);
  }
  check('syntax',[['a','b'],['a','c']]);
  check('genealogy',[['a','c'],['b','c']]);
  check('genealogy',[]);
  assert.throws(function () { check('syntax',[['a','c'],['b','c']]); });
  assert.throws(function () { check('syntax',[]); });
  for (var kind of ['syntax','genealogy']) {
    assert.throws(function () { check(kind,[],['a','a']); });
    assert.throws(function () { check(kind,[['a','z']]); });
    assert.throws(function () { check(kind,[['a','b'],['a','b']]); });
    assert.throws(function () { check(kind,[['a','b'],['b','a']]); });
    assert.throws(function () { check(kind,[['a','a']]); });
  }
});
