var test = require('node:test');
var assert = require('node:assert/strict');
var invalid = [
  '@book{a,title={First},title={Second}}',
  '@book{a,title={First},TITLE={Second}}',
  '@book{a,author={Doe, Jane},AUTHOR={Smith, John},title={T}}',
  '@book{a,year=2020,year=2021,title={T}}',
  '@book{a,note="First",NoTe={Second},title={T}}',
  '@book(a,title="hello")'
];
var valid = [
  '@book{a,title={First}} @book{b,title={Second}}',
  '@book{a,title={Outer {title={Inner}, TITLE={Other}}},note={title={N}}}',
  '@book{a,title="A, title=word",note="An {inner, note=value} string",year=2020}',
  '@book{a,title={A},note={Quoted "word"},author={{Example Institute}},}',
  '@book{a,title={A} # { B},year=2020}'
];

test('BibTeX catalogue rejects duplicate fields and unsupported entry delimiters',async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function check(bibtex) {
    return api.validateSource(JSON.stringify({kind:'citation',bibtex:bibtex,rendererVersion:entry.version}),entry.schema,entry.constraints,entry.version);
  }
  valid.forEach(check);
  invalid.forEach(function (source) { assert.throws(function () { check(source); },undefined,source); });
});

test('citation formatter preserves nested field values and rejects conflicting input',async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var rows = await page.evaluate(async function (inputs) {
    var api = await import('/modules/academic-citation-compute.js');
    var catalog = await import('/modules/answer-registry/catalog.js');
    var entry = catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
    var results = [];
    for (var bibtex of inputs) {
      var output;
      try { output = await api.compute({bibtex:bibtex}); } catch (error) { output = null; }
      var accepted = await new Promise(function (resolve,reject) {
        var worker = new Worker('/modules/answer-registry/check-worker.js',{type:'module'});
        var timer = setTimeout(function () { worker.terminate(); reject(Error('Validation timed out')); },5000);
        worker.onmessage = function (event) { clearTimeout(timer); worker.terminate(); resolve(event.data !== null); };
        worker.onerror = function (event) { clearTimeout(timer); worker.terminate(); reject(Error(event.message)); };
        worker.postMessage({source:JSON.stringify({kind:'citation',bibtex:bibtex}),schema:entry.schema,limits:entry.constraints,version:entry.version});
      });
      results.push({accepted:accepted,output:output});
    }
    return results;
  },valid.concat(invalid));
  rows.forEach(function (row,i) {
    assert.equal(row.accepted,i < valid.length,valid.concat(invalid)[i]);
    assert.equal(!!row.output,i < valid.length,valid.concat(invalid)[i]);
  });
  assert.match(rows[2].output.APA,/A, title=word/);
});
