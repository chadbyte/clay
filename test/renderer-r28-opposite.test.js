var test = require('node:test');
var setup = require('./fixtures/specialised-page.cjs');

test('opposing line attacks cannot arise from a single move', async function (t) {
  var view = await setup(t);
  await view.show({kind:'pgn',fen:'4r2k/8/8/8/1b6/8/8/4K3 w - - 1 30'});
  for (var fen of [
    '7k/8/8/8/r3K2r/8/8/8 w - - 0 30',
    '4r2k/8/8/8/4K3/8/8/4q3 w - - 0 30',
    '7k/1b6/8/8/4K3/8/6b1/8 w - - 0 30',
    '7K/8/8/8/R3k2R/8/8/8 b - - 0 30'
  ]) await view.show({kind:'pgn',fen},true);
});
