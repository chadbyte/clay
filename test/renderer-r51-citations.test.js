var test = require('node:test');
var assert = require('node:assert/strict');

var titles = ['日','x ≥ 2','日 & {Q} \\ path','École — “世界”','العربية Ελληνικά Кириллица','한글 ∑ ≤ ∞ 😀','clayunicode0end 日'];
function references() {
  return titles.map(function (title,i) {
    return {id:'ref'+i,type:'book',title:title,author:[{family:'김민수',given:'하'}],
      editor:[{literal:'世界資料館'}],publisher:'Éditions 世界',issued:{'date-parts':[[2024]]}};
  });
}
function verify(output) {
  var entries = JSON.parse(output['CSL JSON']);
  assert.deepEqual(entries.map(function (entry) { return entry.title; }),titles);
  entries.forEach(function (entry) {
    assert.equal(entry.author[0].family,'김민수');
    assert.equal(entry.author[0].given,'하');
    assert.ok(JSON.stringify(entry.editor).includes('世界資料館'));
    assert.equal(entry.publisher,'Éditions 世界');
  });
  for (var text of ['日','≥','김민수','世界資料館','Éditions 世界','العربية','😀']) {
    assert.ok(output.BibTeX.includes(text),text);
  }
  for (var style of ['APA','MLA','Chicago']) {
    assert.ok(output[style].includes('日'));
    assert.ok(output[style].includes('김민수'));
  }
}

test('mixed-script citations retain Unicode and escaped punctuation across repeated BibTeX imports',async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  var input = {csl:references()};
  for (var generation=0;generation<3;generation++) {
    var output = await compute(input);
    verify(output);
    input = {bibtex:output.BibTeX};
  }
});

test('Chrome citation formatting preserves Unicode in text, names and reusable CSL JSON',async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var rows = await page.evaluate(async function (entries) {
    var compute = (await import('/modules/academic-citation-compute.js')).compute;
    var original = JSON.stringify(entries);
    var first = await compute({csl:entries});
    var back = await compute({bibtex:first.BibTeX});
    var replay = await compute({csl:JSON.parse(first['CSL JSON'])});
    return {first:first,back:back,replay:replay,unchanged:original === JSON.stringify(entries)};
  },references());
  assert.equal(rows.unchanged,true);
  verify(rows.first);
  verify(rows.back);
  verify(rows.replay);
});
