var test = require('node:test');
var setup = require('./fixtures/specialised-page.cjs');

test('double checks allow an uncovered line, promotion and en passant but require a possible origin',async function (t) {
  var view = await setup(t);
  for (var fen of [
    '4r2k/8/8/8/1b6/8/8/4K3 w - - 1 30',
    '3Rk3/8/8/8/8/8/8/K3R3 b - - 0 30',
    '4R3/8/2BP4/8/4k3/8/8/K7 b - - 0 30'
  ]) await view.show({kind:'pgn',fen});
  for (var fen of [
    '4r2k/8/8/8/r3K3/8/8/8 w - - 1 30',
    '7k/1b6/8/8/4K3/8/2b5/8 w - - 1 30'
  ]) await view.show({kind:'pgn',fen},true);
});
