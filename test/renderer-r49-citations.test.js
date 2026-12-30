var test = require('node:test');
var assert = require('node:assert/strict');

var invalid = [
  {literal:'Archive',given:''},
  {literal:'Archive',family:' '},
  {family:'Snow',given:'Jane',literal:' '},
  {given:'Plato',literal:''},
  {literal:'Archive',suffix:''},
  {literal:'Archive','non-dropping-particle':'van'},
  {literal:'Archive','dropping-particle':' '},
  {literal:'Archive',family:'Snow'},
  {suffix:'Jr.'},
  {given:' ',family:''}
];
var valid = [
  {literal:'Archive'},
  {given:'Plato'},
  {family:'Snow'},
  {family:'Snow',given:''},
  {given:'Plato',family:''},
  {family:'Snow',given:'Jane',suffix:'Jr.'},
  {literal:'Archive','parse-names':false}
];

test('citation catalogue rejects competing name representations including blank alternatives',async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
  var validate = (await import('../lib/public/modules/answer-registry/validate.js')).validateSource;
  for (var key of ['author','editor']) {
    for (var version of [undefined,1]) {
      function check(person) {
        var csl = {type:'book',title:'Book'};
        csl[key] = [person];
        validate(JSON.stringify({kind:'citation',rendererVersion:version,csl:csl}),entry.schema,entry.constraints,entry.version);
      }
      invalid.forEach(function (person) { assert.throws(function () { check(person); },undefined,JSON.stringify(person)); });
      valid.forEach(check);
    }
  }
});

test('production styles and exports preserve single personal and organisation names',async function (t) {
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
    for (var key of ['author','editor']) {
      for (var person of inputs) {
        var csl = {type:'book',title:'Book'};
        csl[key] = [person];
        try {
          var output = await compute({csl:csl});
          rows.push({styles:[output.APA,output.MLA,output.Chicago],back:new Cite(output.BibTeX).data[0][key],csl:JSON.parse(output['CSL JSON'])[0][key]});
        } catch (error) {
          rows.push({error:error.message});
        }
      }
    }
    return rows;
  },invalid.concat(valid));
  for (var offset of [0,invalid.length+valid.length]) {
    rows.slice(offset,offset+invalid.length).forEach(function (row) { assert.ok(row.error); });
    rows.slice(offset+invalid.length,offset+invalid.length+valid.length).forEach(function (row,i) {
      assert.ok(!row.error,JSON.stringify(row));
      var name = valid[i].literal || valid[i].family || valid[i].given;
      row.styles.forEach(function (style) { assert.ok(style.includes(name),style); });
      assert.ok(JSON.stringify(row.back).includes(name),JSON.stringify(row.back));
      assert.ok(JSON.stringify(row.csl).includes(name),JSON.stringify(row.csl));
    });
  }
});
