var test = require('node:test');
var assert = require('node:assert/strict');
var invalid = [
  {bibtex:'@book{a,title={First}}\n@book{a,title={Second}}'},
  {bibtex:'@book{a,title={First}} @book{a,title={Second}}'},
  {bibtex:'@book(a,title="First") @book(a,title="Second")'},
  {csl:{title:'T',author:[{family:'Doe'},{name:'Bob'}]}},
  {csl:{title:'T',editor:[{family:'Doe'},{name:'Bob'}]}},
  {csl:{title:'T',author:[{}]}},
  {csl:{title:'T',editor:[{family:42}]}},
  {csl:{title:'T',author:[{literal:'  '}]}},
  {csl:{title:'T',author:[{literal:'Organisation',family:'Doe'}]}}
];
var valid = [
  {bibtex:'@book{a,title={First},author={Doe, Jane}} @book{b,title={Second},editor={{Example Institute}}}'},
  {bibtex:'@book{a,title={An {inner} title with @book{a, text}}}'},
  {csl:{title:'T',author:[{family:'Doe',given:'Jane'},{literal:'Example Institute'}]}},
  {csl:{title:'T',editor:[{given:'Plato'},{family:'Doe',given:'Jane','non-dropping-particle':'van',suffix:'Jr.'}]}},
  {csl:{title:'T',author:[],editor:[{literal:'Example Institute'}]}}
];

test('catalogue rejects conflicting BibTeX keys and malformed authors and editors',async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
  var validate = (await import('../lib/public/modules/answer-registry/validate.js')).validateSource;
  for (var history of [false,true]) {
    function check(input) {
      var spec = Object.assign({kind:'citation'},input);
      if (history) spec.rendererVersion = entry.version;
      return validate(JSON.stringify(spec),entry.schema,entry.constraints,entry.version);
    }
    valid.forEach(check);
    invalid.forEach(function (input) { assert.throws(function () { check(input); },undefined,JSON.stringify(input)); });
  }
});

test('local citation rendering and validation worker preserve valid personal and organisation names',async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var results = await page.evaluate(async function (inputs) {
    var citation = await import('/modules/academic-citation-compute.js');
    var catalog = await import('/modules/answer-registry/catalog.js');
    var entry = catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
    var rows = [];
    for (var input of inputs) {
      var output;
      try { output = await citation.compute(input); } catch (error) { output = null; }
      var accepted = await new Promise(function (resolve,reject) {
        var worker = new Worker('/modules/answer-registry/check-worker.js',{type:'module'});
        var timer = setTimeout(function () { worker.terminate(); reject(Error('Validation timed out')); },5000);
        worker.onmessage = function (event) { clearTimeout(timer); worker.terminate(); resolve(event.data !== null); };
        worker.onerror = function (event) { clearTimeout(timer); worker.terminate(); reject(Error(event.message)); };
        worker.postMessage({source:JSON.stringify(Object.assign({kind:'citation',rendererVersion:entry.version},input)),schema:entry.schema,limits:entry.constraints,version:entry.version});
      });
      rows.push({accepted:accepted,output:output});
    }
    return rows;
  },valid.concat(invalid));
  results.forEach(function (result,i) {
    assert.equal(result.accepted,i < valid.length,JSON.stringify(valid.concat(invalid)[i]));
    assert.equal(!!result.output,i < valid.length,JSON.stringify(valid.concat(invalid)[i]));
  });
  assert.match(results[2].output.APA,/Doe/);
  assert.match(results[2].output.APA,/Example Institute/);
  assert.match(results[3].output.APA,/Plato/);
});
