var test = require('node:test');
var assert = require('node:assert/strict');

test('candle schema enforces the available window and low to high interval', async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-specialised'; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function check(rows, period) {
    api.validateSource(JSON.stringify({kind:'candles',rows,period}),entry.schema,entry.constraints,entry.version);
  }
  var row = ['A',1,2,0,2,0];
  check([row]);
  check([row,['B',-1,-1,-1,-1,2]],2);
  assert.throws(function () { check([row],2); });
  for (var invalid of [[1,2,0,3],[1,2,0,-1],[3,2,0,1],[-1,2,0,1],[0,-1,1,0]]) {
    assert.throws(function () { check([row,['B',...invalid,1]],1); });
  }
  var fields = entry.schema.variants.candles.properties;
  assert.equal(fields.period.maximumFromLength,'rows');
  assert.deepEqual(fields.rows.items.orderedPairs,[[3,1],[1,2],[3,4],[4,2]]);
});
