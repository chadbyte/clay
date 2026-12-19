var test = require('node:test');
var setup = require('./fixtures/specialised-page.cjs');

test('a double check needs room for a discovered attack', async function (t) {
  var view = await setup(t);
  // The bishop can move from e7 to b4 to uncover the e8 rook.
  await view.show({kind:'pgn',fen:'4r2k/8/8/8/1b6/8/8/4K3 w - - 1 30'});
  await view.show({kind:'pgn',fen:'7k/8/8/8/3rKr2/8/8/8 w - - 0 30'},true);
  await view.show({kind:'pgn',fen:'7k/8/8/3b1b2/4K3/8/8/8 w - - 0 30'},true);
});
