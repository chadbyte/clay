var test = require('node:test');
var assert = require('node:assert/strict');
var invalid = [
  {doi:'x'},
  {bibtex:'x'},
  {bibtex:'@string{a={b}}'},
  {doi:'10.1234/a b'},
  {csl:{title:'T',id:false}},
  {csl:[{title:'T',id:1},{title:'U',id:'1'}]},
  {csl:{title:'T',author:Array.from({length:101},function () { return {family:'A'}; })}}
];
var valid = [{doi:'10.1234/example'}, {bibtex:'@book{a,title={Title},year={2020}}'},
  {csl:{title:'T',id:1}}, {csl:[{title:'T',id:1},{title:'U',id:'2'}]}];

test('citation catalogue validates the shared DOI, BibTeX and CSL envelope including history', async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  for (var history of [false,true]) {
    function check(input) {
      var data = Object.assign({kind:'citation'},input);
      if (history) data.rendererVersion = entry.version;
      return api.validateSource(JSON.stringify(data),entry.schema,entry.constraints,entry.version);
    }
    valid.forEach(check);
    invalid.forEach(function (input) { assert.throws(function () { check(input); },undefined,JSON.stringify(input)); });
  }
});

test('local citation production and validation worker agree without provider requests', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  await page.route('https://**/*', function (route) { throw Error('Unexpected external request: ' + route.request().url()); });
  var results = await page.evaluate(async function (cases) {
    var api = await import('/modules/academic-reading.js');
    var registry = await import('/modules/answer-registry/catalog.js');
    var entry = registry.entries.find(function (item) { return item.id === 'clay-academic'; });
    var rows = [];
    for (var input of cases) {
      var root = document.createElement('div');
      document.body.appendChild(root);
      try {
        await api.render(root, Object.assign({kind:'citation'},input));
        rows.push(true);
      } catch (error) { rows.push(false); }
      var accepted = await new Promise(function (resolve, reject) {
        var worker = new Worker('/modules/answer-registry/check-worker.js',{type:'module'});
        var timer = setTimeout(function () { worker.terminate(); reject(Error('Validation timed out')); },5000);
        worker.onmessage = function (event) { clearTimeout(timer); worker.terminate(); resolve(event.data !== null); };
        worker.onerror = function (event) { clearTimeout(timer); worker.terminate(); reject(Error(event.message)); };
        worker.postMessage({source:JSON.stringify(Object.assign({kind:'citation',rendererVersion:entry.version},input)),schema:entry.schema,limits:entry.constraints,version:entry.version});
      });
      if (accepted !== rows[rows.length - 1]) throw Error('Worker and rendering disagree');
      root.remove();
    }
    return rows;
  },valid.concat(invalid));
  assert.deepEqual(results,valid.map(function () { return true; }).concat(invalid.map(function () { return false; })));
});
