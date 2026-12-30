var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');
test('unrepresentable candle averages retain source including future control windows', async function (t) {
  var view = await setup(t);
  for (var sample of [{closes:[0,0,5e-324],period:3},{closes:[0,5e-324],period:2},{closes:[0,5e-324],period:1}]) {
    var rows = sample.closes.map(function (value,i) { return [String(i),value,value,value,value,0]; });
    await view.show({kind:'candles',rows:rows,period:sample.period},true);
    assert.equal(await view.page.locator('.specialised-view output').count(),0);
  }
});
test('representable subnormal and zero averages remain usable', async function (t) {
  var view = await setup(t);
  for (var value of [0,5e-324,1e-320]) {
    await view.show({kind:'candles',rows:[['A',value,value,value,value,0],['B',value,value,value,value,0]],period:2});
    assert.ok((await view.page.locator('.specialised-view output').textContent()).endsWith('MA 2 = '+value));
  }
});

test('exact small windows and bounded maximum series remain renderable', async function (t) {
  var view = await setup(t);
  for (var closes of [[0,1e-323],[1e-320,2e-320],[-5e-324,5e-324]]) {
    var rows = closes.map(function (value,i) { return [String(i),value,value,value,value,0]; });
    await view.show({kind:'candles',rows:rows,period:2});
    var expected = closes[0] < 0 ? '0' : closes[0] === 0 ? '5e-324' : '1.5e-320';
    assert.ok((await view.page.locator('.specialised-view output').textContent()).endsWith('MA 2 = '+expected));
  }
  var rows = Array.from({length:500}, function (_,i) { return [String(i),1e-320,1e-320,1e-320,1e-320,0]; });
  await view.show({kind:'candles',rows:rows,period:500});
  assert.ok((await view.page.locator('.specialised-view output').textContent()).endsWith('MA 500 = 1e-320'));
});
