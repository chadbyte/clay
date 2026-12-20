var test = require('node:test');
var assert = require('node:assert/strict');

var names = ['A -- B','A --- B',"A ``B''","O'Brien",'A < B > C | D','The $100 Group','A & B','A % B','A # B','A_B','A {B}','A } B','A \\ B','A ~ B','A ^ B','A and B','世界 $100 & {Archive}','Literal \\textdollar{} group'];

function inputs(key,representation) {
  return names.map(function (name,i) {
    var entry = {id:'group'+i,type:'book',title:'Book '+i};
    entry[key] = [{[representation]:name}];
    return entry;
  });
}
function check(output,key) {
  var entries = JSON.parse(output['CSL JSON']);
  assert.equal(entries.length,names.length);
  entries.forEach(function (entry,i) {
    assert.equal(entry[key].length,1);
    assert.equal(entry[key][0].literal || entry[key][0].family,names[i]);
  });
}

test('literal and family-only author/editor punctuation survives repeated BibTeX export',async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  for (var key of ['author','editor']) {
    for (var representation of ['literal','family']) {
      var input = {csl:inputs(key,representation)};
      for (var generation=0;generation<3;generation++) {
        var output = await compute(input);
        check(output,key);
        input = {bibtex:output.BibTeX};
      }
    }
  }
});

test('Chrome preserves organisation punctuation in styles, CSL and BibTeX reimport',async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var key of ['author','editor']) {
    var result = await page.evaluate(async function (args) {
      var compute = (await import('/modules/academic-citation-compute.js')).compute;
      var original = JSON.stringify(args);
      var Cite = (await import('/vendor/answer-citation.js')).Cite;
      var citation = new Cite(args);
      var styles = {};
      for (var style of ['APA','MLA','Chicago']) {
        styles[style] = citation.format('bibliography',{format:'text',template:style.toLowerCase()});
      }
      var first = await compute({csl:args});
      var back = await compute({bibtex:first.BibTeX});
      return {first:first,back:back,styles:styles,unchanged:JSON.stringify(args) === original};
    },inputs(key,'literal'));
    assert.equal(result.unchanged,true);
    check(result.first,key);
    check(result.back,key);
    for (var style of ['APA','MLA','Chicago']) {
      assert.equal(result.first[style],result.styles[style]);
      assert.ok(result.first[style].includes('The $100 Group'));
    }
  }
});
