var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

function rows(values) {
  return values.map(function (value, i) { return [String(i + 1), value, value, value, value, 0]; });
}

test('moving-average readings preserve integer and decimal precision across rows and zoom', async function (t) {
  var view = await setup(t);
  var values = [10000000001, 10000000003, 1.000000000001];
  for (var pass = 0; pass < 2; pass++) {
    await view.show({kind:'candles', rows:rows(values), period:1});
    var cursor = view.page.getByRole('slider', {name:'Period', exact:true});
    var output = view.page.locator('main output');
    await cursor.press('Home');
    assert.ok((await output.textContent()).endsWith('MA 1 = 10000000001'));
    await cursor.press('ArrowRight');
    assert.ok((await output.textContent()).endsWith('MA 1 = 10000000003'));
    await cursor.press('End');
    assert.ok((await output.textContent()).endsWith('MA 1 = 1.000000000001'));
    await view.page.getByRole('slider', {name:'Zoom', exact:true}).press('End');
    assert.ok((await output.textContent()).endsWith('MA 1 = 1.000000000001'));
  }
});

test('multi-row averages preserve significant residuals and ordinary values', async function (t) {
  var view = await setup(t);
  for (var sample of [
    {values:[10000000001,10000000003], expected:'10000000002'},
    {values:[1.000000000001,1.000000000003], expected:'1.000000000002'},
    {values:[1,2], expected:'1.5'},
    {values:[-1,1], expected:'0'},
    {values:[5e-324,5e-324], expected:'5e-324'}
  ]) {
    await view.show({kind:'candles', rows:rows(sample.values), period:2});
    assert.ok((await view.page.locator('main output').textContent()).endsWith('MA 2 = '+sample.expected));
  }
});

test('repeating decimal residuals retain computed precision while scrubbing', async function (t) {
  var view = await setup(t);
  await view.show({kind:'candles',rows:rows([1e12,0.00001,-1e12,-1e-8,1e12,0.1,0.2,-0.3]),period:3});
  var cursor = view.page.getByRole('slider',{name:'Period',exact:true});
  var output = view.page.locator('main output');
  await cursor.press('Home');
  await cursor.press('ArrowRight');
  await cursor.press('ArrowRight');
  var first = Number((await output.textContent()).split(' = ')[1]);
  assert.ok(Math.abs(first / (1e-5 / 3) - 1) < 1e-15);
  await cursor.press('ArrowRight');
  await cursor.press('ArrowRight');
  var second = Number((await output.textContent()).split(' = ')[1]);
  assert.ok(Math.abs(second / (-1e-8 / 3) - 1) < 1e-15);
  await cursor.press('End');
  assert.ok((await output.textContent()).endsWith('MA 3 = 0'));
});
