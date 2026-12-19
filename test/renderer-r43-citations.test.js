var test = require('node:test');
var assert = require('node:assert/strict');
var invalid = [];
['{Title}','"Title"','2000','{A} # "B"'].forEach(function (value) {
  ['title={Second}','TITLE="Second"','year=2000','note={N}'].forEach(function (next) {
    [' ', '\n', '\t', ''].forEach(function (separator) {
      invalid.push('@book{a,title=' + value + separator + next + '}');
    });
  });
});
invalid.push('@book{a,title={A} #,year=2000}', '@book{a,title=,year=2000}', '@book{a,title={A} ## {B}}');
var valid = [
  '@book{a,title={Title},year=2000}',
  '@book{a,title="Title",year=2000}',
  '@book{a,title=2000,year=2000}',
  '@book{a,title={A} # " B" # { C},year=2000}',
  '@book{a,title={Outer {title={Inner}}},note="title=word, year=2000"}',
  '@book{a,title={A},month=jan,year=2000}',
  '@book{a,title={A},note={Quoted "text"},}'
];

test('catalogue accepts bounded BibTeX values and rejects missing field separators',async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function check(bibtex) {
    return api.validateSource(JSON.stringify({kind:'citation',bibtex:bibtex,rendererVersion:entry.version}),entry.schema,entry.constraints,entry.version);
  }
  valid.forEach(check);
  invalid.forEach(function (source) { assert.throws(function () { check(source); },undefined,source); });
});

test('production citation worker agrees with bounded value grammar',async function (t) {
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
      results.push([accepted,!!output]);
    }
    return results;
  },valid.concat(invalid));
  rows.forEach(function (row,i) { assert.deepEqual(row,[i < valid.length,i < valid.length],valid.concat(invalid)[i]); });
});
