var test = require('node:test');
var assert = require('node:assert/strict');
var invalid = ['date={2020},month=jan','date={2020-01},day=2','year=2020,month={September 31}','year=0','date={2024-09-31}','date={2020-00-01}','year=2021,month=feb,day=29','year=2020,month=13','year=2020,month=0','year=2020,day=2','month=jan','year=2020,month={2 29}','date={2020-02-29},year=2021','year=2020,month={feb 29},day=28','year={2020/2021}','date={0000-01-01}'];
var valid = [['date={2020-02-29},year=2020,month=feb,day=29',[2020,2,29]],['year=2020,month={September 30}',[2020,9,30]],['year=2020',[2020]],['year=20#20,month=jan#2',[2020,12]],['year=2020,month=feb,day=29',[2020,2,29]],['year=2020,month={feb 29}',[2020,2,29]],['year=2020,month={February}',[2020,2]],['date={2020-02-29}',[2020,2,29]],['date={2020-02-29},year=2020',[2020,2,29]],['year=-20,month=JAN,day=1',[-20,1,1]]];
['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].forEach(function (month,i) {
  valid.push(['day=1,month=' + month.toUpperCase() + ',year=2024',[2024,i+1,1]]);
  invalid.push('day=32,month=' + month + ',year=2024');
});
function source(fields) { return '@book{a,title={Book},'+fields+'}'; }

test('raw BibTeX date constraints agree with catalogue validation',async function () {
  var entry = (await require('../lib/answer-renderer-reference').reference('catalog')).entries.find(function (item) { return item.id === 'clay-academic'; });
  var validate = (await import('../lib/public/modules/answer-registry/validate.js')).validateSource;
  function check(fields) { validate(JSON.stringify({kind:'citation',bibtex:source(fields)}),entry.schema,entry.constraints,entry.version); }
  invalid.forEach(function (fields) { assert.throws(function () { check(fields); },undefined,fields); });
  valid.forEach(function (item) { check(item[0]); });
});

test('BibTeX calendar components survive production parsing and export',async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var rows = await page.evaluate(async function (inputs) {
    var compute = (await import('/modules/academic-citation-compute.js')).compute;
    var Cite = (await import('/vendor/answer-citation.js')).Cite;
    var out = [];
    for (var input of inputs) {
      try {
        var result = await compute({bibtex:input});
        out.push({parts:JSON.parse(result['CSL JSON'])[0].issued['date-parts'][0],back:new Cite(result.BibTeX).data[0].issued['date-parts'][0]});
      } catch (error) { out.push({error:error.message}); }
    }
    return out;
  },invalid.concat(valid.map(function (item) { return item[0]; })).map(source));
  rows.slice(0,invalid.length).forEach(function (row,i) { assert.ok(row.error,invalid[i]); });
  rows.slice(invalid.length).forEach(function (row,i) {
    assert.deepEqual(row.parts,valid[i][1],valid[i][0]);
    assert.deepEqual(row.back,valid[i][1],valid[i][0]);
  });
});
