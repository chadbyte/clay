var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

test('diff layout preserves independently expanded unchanged sections',async function (t) {
  var {page,show} = await setup(t);
  await show({kind:'diff',before:'a\nb\nc\nd\nf\ng\nh',after:'a\nb\nc\ne\nf\ng\nh'});
  var folds = page.locator('main details').filter({hasText:'unchanged lines'});
  await folds.first().locator('summary').press('Enter');
  for (var label of ['Side by side','Inline']) {
    await page.getByRole('button',{name:label,exact:true}).click();
    assert.deepEqual(await folds.evaluateAll(function (nodes) { return nodes.map(function (n) { return n.open; }); }),[true,false]);
  }
  await page.getByRole('button',{name:'Show unchanged'}).click();
  await page.getByRole('button',{name:'Fold unchanged'}).click();
  assert.deepEqual(await folds.evaluateAll(function (nodes) { return nodes.map(function (n) { return n.open; }); }),[false,false]);
});
