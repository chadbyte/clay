var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

test('mate takes precedence over the fifty-move draw at halfmove 100', async function (t) {
  var view = await setup(t);
  for (var move of ['Qg7#', 'Qe7']) {
    await view.show({kind:'pgn', fen:'7k/5Q2/6K1/8/8/8/8/8 w - - 99 60', pgn:move});
    await view.page.getByRole('button', {name:'Next', exact:true}).click();
    await view.page.getByRole('button', {name:'Analyse position'}).click();
    var result = await view.page.locator('main').innerText();
    assert.match(result, move === 'Qg7#' ? /Checkmate: true .* Draw: false/ : /Checkmate: false .* Draw: true/);
  }
});
