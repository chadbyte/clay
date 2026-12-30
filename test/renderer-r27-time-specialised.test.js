var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

test('note timing distinguishes close starts and durations in beats and seconds',async function (t) {
  var {page,show} = await setup(t);
  var start = 100.00000001, duration = 1.0000000001;
  await show({kind:'midi',bpm:60,events:[[60,start,duration],[60,100,1]]});
  await page.getByText('Note timing',{exact:true}).click();
  var table = page.getByRole('table',{name:'Note timing'});
  var values = await table.locator('tbody tr').evaluateAll(function (rows) {
    return rows.map(function (row) {
      return Array.from(row.cells,function (cell) { return cell.textContent; });
    });
  });
  assert.deepEqual(values,[['60','100','1','100','1'],[60,start,duration,start,duration].map(String)]);
  await page.getByText('Total duration is ' + (start+duration) + ' s').waitFor();
});
