var test = require('node:test');
var assert = require('node:assert/strict');
var invalid = [{literal:'0'},{literal:'-0'},{raw:'0000-01-01'},{'date-parts':[[0]]},{'date-parts':[['0000',1,1]]},{raw:'2021-02-29'},{raw:'2020-13-01'},{'date-parts':[[2020,1,0]]},{'date-parts':[[1000000]]},{'date-parts':[[-1000000]]}];
var parts = [[-999999],[-20],[-1],[-1,2,28],[1],[99],[9999],[10000],[999999],[2020,2],[2020,2,29],[2021,12,31]];

test('catalogue refuses year zero and invalid calendar boundaries in every CSL form',async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
  var validate = (await import('../lib/public/modules/answer-registry/validate.js')).validateSource;
  function check(issued) {
    validate(JSON.stringify({kind:'citation',csl:{type:'book',title:'Boundary',issued:issued}}),entry.schema,entry.constraints,entry.version);
  }
  invalid.forEach(function (issued) { assert.throws(function () { check(issued); },undefined,JSON.stringify(issued)); });
  parts.forEach(function (date) { check({'date-parts':[date]}); });
});

test('all citation styles retain nonzero eras and exports retain complete dates',async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var results = await page.evaluate(async function (data) {
    var compute = (await import('/modules/academic-citation-compute.js')).compute;
    var Cite = (await import('/vendor/answer-citation.js')).Cite;
    var good = [], bad = [];
    for (var date of data.parts) {
      var text = String(date[0]) + date.slice(1).map(function (n) { return '-' + String(n).padStart(2,'0'); }).join('');
      for (var issued of [{'date-parts':[date]},{'date-parts':[date.map(String)]},{literal:text},{raw:text}]) {
        var original = JSON.stringify(issued);
        var output = await compute({csl:{type:'book',title:'Boundary',issued:issued}});
        good.push({parts:date,styles:[output.APA,output.MLA,output.Chicago],back:new Cite(output.BibTeX).data[0].issued['date-parts'],json:JSON.parse(output['CSL JSON'])[0].issued['date-parts'],unchanged:original === JSON.stringify(issued)});
      }
    }
    for (var issued of data.invalid) {
      try { await compute({csl:{type:'book',title:'Boundary',issued:issued}}); bad.push(false); }
      catch (e) { bad.push(true); }
    }
    return {good:good,bad:bad};
  },{parts:parts,invalid:invalid});
  results.bad.forEach(function (rejected) { assert.equal(rejected,true); });
  results.good.forEach(function (row) {
    assert.deepEqual(row.back,[row.parts]);
    assert.deepEqual(row.json,[row.parts]);
    assert.ok(row.unchanged);
    row.styles.forEach(function (text) {
      assert.ok(text.includes(String(Math.abs(row.parts[0]))),text);
      assert.doesNotMatch(text,/n\.d\./);
      if (row.parts[0] < 0) assert.match(text,/B\.?C/);
    });
  });
});
