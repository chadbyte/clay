var test = require('node:test');
var assert = require('node:assert/strict');

test('catalogue rejects unsupported field names and lossy issued dates', async function () {
  var api = await import('../lib/public/modules/answer-registry/citations.js');
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
  var validate = (await import('../lib/public/modules/answer-registry/validate.js')).validateSource;
  [{literal:'2021'},{raw:'2021-02-03'},{'date-parts':[['2021']]}].forEach(function (issued) {
    validate(JSON.stringify({kind:'citation',csl:{title:'T',issued:issued}}),entry.schema,entry.constraints,entry.version);
  });
  ['a.b','title!','1title','a/b'].forEach(function (field) {
    assert.throws(function () { api.validateCitation('@book{a,' + field + '={T}}','bibtex'); });
  });
  [{literal:'Spring 2021'},{raw:'unknown'},{'date-parts':[[2020],[2021]]}].forEach(function (issued) {
    assert.throws(function () { api.validateCitation({title:'T',issued:issued},'csl'); });
  });
});

test('bundled parser and scanner agree on field and key alphabets', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var rows = await page.evaluate(async function () {
    var api = await import('/modules/answer-registry/citations.js');
    var Cite = (await import('/vendor/answer-citation.js')).Cite;
    var results = [];
    var characters = Array.from({length:94},function (_, i) { return String.fromCharCode(i+33); }).concat(['é','漢','😀',' ',String.fromCharCode(9)]);
    for (var ch of characters) {
      for (var source of ['@book{a,title={T},a' + ch + 'b={V}}','@book{a' + ch + 'b,title={T}}','@book{' + ch + 'ab,title={T}}','@book{a,title={T},' + ch + 'ab={V}}']) {
        var scanner = true, parser = true;
        try { api.validateCitation(source,'bibtex'); } catch (e) { scanner = false; }
        var field = source.startsWith('@book{a,title=') ? source.slice('@book{a,title={T},'.length,source.indexOf('={V}')).trim() : null;
        var key = source.slice(6,source.indexOf(',')).trim();
        try {
          var parsed = new Cite(source);
          parser = !!parsed.data.length && parsed.data[0]['citation-key'] === key;
        } catch (e) { parser = false; }
        // Closing delimiters can make the vendor ignore the remaining text.
        // Such text is not a field, even if the overall parse succeeds.
        var expected = field === null || field.startsWith('}') ? parser : /^[a-zA-Z_][a-zA-Z0-9_:+-]*$/.test(field);
        results.push({source:source,scanner:scanner,parser:parser,expected:expected});
      }
    }
    return results;
  });
  rows.forEach(function (row) { assert.equal(row.scanner,row.expected,row.source); if (row.scanner) assert.ok(row.parser,row.source); });
});

test('issued dates survive formatted output and BibTeX export', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var rows = await page.evaluate(async function () {
    var compute = (await import('/modules/academic-citation-compute.js')).compute;
    var Cite = (await import('/vendor/answer-citation.js')).Cite;
    var dates = [{literal:'2021'},{raw:'2021'},{raw:'2021-02-03'},{'date-parts':[['2021','2','3']]},{'date-parts':[[2021]]},{'date-parts':[[-20]]}];
    var results = [];
    for (var issued of dates) {
      var output = await compute({csl:{type:'book',title:'Book',issued:issued}});
      results.push({date:new Cite(output.BibTeX).data[0].issued,apa:output.APA});
    }
    return results;
  });
  [[2021],[2021],[2021,2,3],[2021,2,3],[2021],[-20]].forEach(function (parts,i) {
    assert.deepEqual(rows[i].date['date-parts'],[parts]);
    assert.ok(rows[i].apa.includes(String(Math.abs(parts[0]))));
  });
});
