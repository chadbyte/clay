var test = require('node:test');
var assert = require('node:assert/strict');
var macros = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec','acmcs','acta','cacm','ibmjrd','ibmsj','ieeese','ieeetc','ieeetcad','ipl','jacm','jcss','scp','sicomp','tocs','tods','tog','toms','toois','toplas','tcs'];
var valid = macros.concat(macros.map(function (name) { return name.toUpperCase(); })).concat([
  '123','-12','001','-001','2020 # { suffix}','{prefix } # jan','jan # 2020','12 # 34','10000000000000000'
]);
var invalid = ['hello','january','+12','0x10','1_000','Infinity','{Known} # unknown','unknown # {Known}','1.5','1e3','9007199254740993','9999999999999999999999999999999999999'];

test('citation catalogue permits only resolved built-ins and representable integer atoms',async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function check(atom) {
    return api.validateSource(JSON.stringify({kind:'citation',bibtex:'@book{a,title=' + atom + '}',rendererVersion:entry.version}),entry.schema,entry.constraints,entry.version);
  }
  valid.forEach(check);
  invalid.forEach(function (atom) { assert.throws(function () { check(atom); },undefined,atom); });
});

test('scanner retains bundled Citation.js macros and numeric concatenation semantics',async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var rows = await page.evaluate(async function (inputs) {
    var api = await import('/modules/academic-citation-compute.js');
    var Cite = (await import('/vendor/answer-citation.js')).Cite;
    var results = [];
    for (var atom of inputs) {
      var source = '@book{a,title=' + atom + '}';
      try {
        var output = await api.compute({bibtex:source});
        var title = JSON.parse(output['CSL JSON'])[0].title;
        var expected = new Cite(source).data[0].title;
        results.push({ok:true,title:title,expected:expected});
      } catch (error) { results.push({ok:false}); }
    }
    return results;
  },valid.concat(invalid));
  rows.forEach(function (row,i) {
    assert.equal(row.ok,i < valid.length,valid.concat(invalid)[i]);
    if (row.ok) {
      assert.ok(row.title,valid[i]);
      assert.equal(row.title,row.expected,valid[i]);
    }
  });
  assert.equal(rows[valid.indexOf('12 # 34')].title,'1234');
  assert.equal(rows[valid.indexOf('{prefix } # jan')].title,'prefix 01');
});
