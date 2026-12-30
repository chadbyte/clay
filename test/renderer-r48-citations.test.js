var test = require('node:test');
var assert = require('node:assert/strict');
var invalid = ['date=20#20,month=feb','date={-44}','date={-0044}','date={-0044-03-15}','date={-44},year=-44','date={44},year=-44','date={0000}','date={1000000}','year=-1000000','date={2020-02-30}'];
var valid = [['date={999999-12-31}',[999999,12,31]],['date={0001-01-01}',[1,1,1]],['year=-999999,month=dec,day=31',[-999999,12,31]],['year=-44',[-44]],['year={-0044},month=mar,day=15',[-44,3,15]],['date={0001}',[1]],['date={999999}',[999999]],['date={2020-02-29},year=2020,month=feb,day=29',[2020,2,29]]];
function source(fields) { return '@book{a,title={Book},' + fields + '}'; }

test('catalogue distinguishes supported BCE years from unsupported negative BibTeX dates',async function () {
  var entry = (await require('../lib/answer-renderer-reference').reference('catalog')).entries.find(function (item) { return item.id === 'clay-academic'; });
  var validate = (await import('../lib/public/modules/answer-registry/validate.js')).validateSource;
  function check(fields) { validate(JSON.stringify({kind:'citation',bibtex:source(fields)}),entry.schema,entry.constraints,entry.version); }
  invalid.forEach(function (fields) { assert.throws(function () { check(fields); },undefined,fields); });
  valid.forEach(function (item) { check(item[0]); });
});

test('production styles and exported dates retain supported year semantics',async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var rows = await page.evaluate(async function (inputs) {
    var compute = (await import('/modules/academic-citation-compute.js')).compute;
    var Cite = (await import('/vendor/answer-citation.js')).Cite;
    var rows = [];
    for (var source of inputs) {
      try {
        var output = await compute({bibtex:source});
        rows.push({parts:JSON.parse(output['CSL JSON'])[0].issued['date-parts'][0],back:new Cite(output.BibTeX).data[0].issued['date-parts'][0],styles:[output.APA,output.MLA,output.Chicago]});
      } catch (error) { rows.push({error:error.message}); }
    }
    return rows;
  },invalid.concat(valid.map(function (item) { return item[0]; })).map(source));
  rows.slice(0,invalid.length).forEach(function (row,i) { assert.ok(row.error,invalid[i]); });
  rows.slice(invalid.length).forEach(function (row,i) {
    assert.deepEqual(row.parts,valid[i][1]);
    assert.deepEqual(row.back,valid[i][1]);
    row.styles.forEach(function (text) {
      assert.ok(text.includes(String(Math.abs(valid[i][1][0]))),text);
      if (valid[i][1][0] < 0) assert.match(text,/B\.?C/);
    });
  });
});
