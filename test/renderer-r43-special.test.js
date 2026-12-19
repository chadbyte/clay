var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

test('audio table retains small changes in sample amplitude',async function (t) {
  var {page,show} = await setup(t,true);
  var samples = Array.from({length:64},function (_,i) { return i%2 ? 0.500000000001 : 0.5; });
  await show({kind:'audio',rate:8000,samples});
  await page.getByText('Waveform and spectrum',{exact:true}).press('Enter');
  var cells = await page.getByRole('table',{name:'Waveform and spectrum'}).locator('tbody td').allTextContents();
  assert.ok(cells.includes('0.5'));
  assert.ok(cells.includes('0.500000000001'));
});

test('diff layout preserves independently expanded unchanged sections',async function (t) {
  var {page,show} = await setup(t);
  await show({kind:'diff',before:'a\nb\nc\nd\nf\ng\nh',after:'a\nb\nc\ne\nf\ng\nh'});
  var folds = page.locator('main details').filter({hasText:'unchanged lines'});
  await folds.first().locator('summary').press('Enter');
  for (var label of ['Side by side','Inline']) {
    await page.getByRole('button',{name:label,exact:true}).click();
    assert.deepEqual(await folds.evaluateAll(function (nodes) { return nodes.map(function (n) { return n.open; }); }),[true,false]);
  }
});
