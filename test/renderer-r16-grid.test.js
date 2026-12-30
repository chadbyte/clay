var test = require('node:test');
var assert = require('node:assert/strict');

test('catalogue requires distinct columns and matching row widths', async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-grid'; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function check(columns, rows) {
    api.validateSource(JSON.stringify({title:'Test',columns,rows}),entry.schema,entry.constraints,entry.version);
  }
  check(['A'],[]);
  check(['A','A '],[[1,null]]);
  assert.throws(function () { check(['A','A'],[[1,2]]); });
  assert.throws(function () { check(['A'],[[1],[2,3]]); });
  assert.throws(function () { check(['A','B'],[[1]]); });
  assert.equal(entry.schema.properties.columns.uniqueItems,true);
  assert.equal(entry.schema.properties.rows.itemWidthFrom,'columns');
});
