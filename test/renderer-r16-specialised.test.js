var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

test('chess retains source for impossible positions, rights and variations', async function (t) {
  var view = await setup(t);
  var missing = '4k3/8/8/8/8/8/8/4K3 w K - 0 1';
  await view.show({kind:'pgn',fen:missing,pgn:'1. O-O'},true);
  await view.show({kind:'pgn',pgn:'1. e4',variations:[{fen:missing}]},true);
  for (var fen of [
    '8/8/8/8/8/8/4k3/4K3 w - - 0 1',
    '4k3/8/8/8/8/8/4R3/4K3 w - - 0 1',
    '4k3/4r3/8/8/8/8/8/4K3 b - - 0 1',
    '4k3/8/8/8/8/8/8/3K3R w K - 0 1',
    'R3k3/8/8/8/8/8/8/4K3 b q - 0 1',
    '4k3/8/8/8/8/8/8/4K2R w KK - 0 1',
    '4k3/8/8/8/8/P7/PPPPPPPP/4K3 w - - 0 1',
    '4k3/8/8/8/8/8/PPPPPPPP/Q2QK3 w - - 0 1',
    '4k3/8/8/8/8/8/2n3n1/4K3 w - - 0 1'
  ]) await view.show({kind:'pgn',fen},true);
});

test('en passant must follow a possible double push', async function (t) {
  var view = await setup(t);
  for (var fen of [
    '4k3/8/8/4P3/8/8/8/4K3 w - d6 0 2',
    '4k3/8/8/3PP3/8/8/8/4K3 w - d6 0 2',
    '4k3/3p4/8/3pP3/8/8/8/4K3 w - d6 0 2',
    '4k3/8/3n4/3pP3/8/8/8/4K3 w - d6 0 2',
    '4k3/8/8/3pP3/8/8/8/4K3 w - d6 1 2',
    '4k3/8/8/8/3p4/8/8/4K3 b - e3 0 2',
    '4k3/8/2K5/3p4/8/8/8/8 w - d6 0 2'
  ]) await view.show({kind:'pgn',fen},true);
});

test('legal checks, blocked castling rights and en passant with or without a capturer survive', async function (t) {
  var view = await setup(t);
  for (var [fen,pgn] of [
    ['4k3/4r3/8/8/8/8/8/4K3 w - - 0 1','Kd1'],
    ['r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1','O-O O-O-O'],
    ['4k3/8/8/8/8/8/8/4KB1R w K - 0 1',''],
    ['k3r3/8/8/3pP3/8/8/8/4K3 w - d6 0 2',''],
    ['4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2','exd6'],
    ['4k3/8/8/8/3pP3/8/8/4K3 b - e3 0 1','dxe3'],
    ['4k3/8/8/8/4P3/8/8/4K3 b - e3 0 1',''],
    ['4k3/8/8/3p4/2K5/8/8/8 w - d6 0 2','']
  ]) {
    await view.show({kind:'pgn',fen,pgn});
    await view.page.getByRole('button',{name:'Analyse position'}).click();
    assert.match(await view.page.locator('main output').last().textContent(),/Legal moves/);
  }
});

test('moving averages keep small signed residuals and exact decimal cancellation while scrubbing', async function (t) {
  var view = await setup(t);
  var rows = [1e12,0.00001,-1e12,-1e-8,1e12,0.1,0.2,-0.3].map(function (v,i) {
    return [String(i+1),v,v,v,v,1];
  });
  await view.show({kind:'candles',rows,period:3});
  var slider = view.page.getByRole('slider',{name:'Period'});
  var output = view.page.locator('main output');
  await slider.press('Home');
  assert.match(await output.textContent(),/Insufficient history$/);
  await slider.press('ArrowRight');
  await slider.press('ArrowRight');
  var positive = Number((await output.textContent()).split(' · MA 3 = ')[1]);
  assert.ok(Math.abs(positive / (1e-5 / 3) - 1) < 1e-15);
  await slider.press('ArrowRight');
  await slider.press('ArrowRight');
  var negative = Number((await output.textContent()).split(' · MA 3 = ')[1]);
  assert.ok(Math.abs(negative / (-1e-8 / 3) - 1) < 1e-15);
  await slider.press('End');
  assert.match(await output.textContent(),/MA 3 = 0$/);
});

test('a full candle window keeps the correct scale with subnormal closes', async function (t) {
  var view = await setup(t);
  var rows = Array.from({length:500},function (_,i) {
    var n = i === 0 ? Number.MIN_VALUE : 1e12;
    return [String(i+1),n,n,n,n,0];
  });
  await view.show({kind:'candles',rows,period:500});
  assert.match(await view.page.locator('main output').textContent(),/MA 500 = 998000000000$/);
});
