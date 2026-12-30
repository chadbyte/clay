var test = require('node:test');
var assert = require('node:assert/strict');

function references(count) {
  return Array.from({length:count},function (_,i) {
    return {
      id:'ref'+i,
      type:'book',
      title:'Reference '+i,
      issued:{'date-parts':[[2021]]},
      author:[
        {family:'Beethoven',given:'Ludwig','dropping-particle':'van'},
        {family:'Cruz',given:'Ana','non-dropping-particle':'de la',suffix:'Jr.'},
        {literal:'Archive Institute'}
      ],
      editor:[{family:'Vries',given:'Jan','dropping-particle':'van','non-dropping-particle':'de',suffix:'III'}]
    };
  });
}

function inspect(output,count) {
  var entries = JSON.parse(output['CSL JSON']);
  assert.equal(entries.length,count);
  entries.forEach(function (entry,i) {
    assert.equal(entry.title,'Reference '+i);
    assert.equal(entry._graph,undefined);
    assert.deepEqual(entry.issued['date-parts'],[[2021]]);
    assert.ok(JSON.stringify(entry.author).includes('Archive Institute'));
    assert.ok(JSON.stringify(entry.author).includes('van'));
    assert.ok(JSON.stringify(entry.editor).includes('van'));
  });
  assert.match(output.BibTeX,/Ludwig van/);
  assert.match(output.BibTeX,/Jan van/);
  assert.match(output.BibTeX,/de la Cruz/);
  assert.match(output.BibTeX,/Jr\./);
  assert.match(output.BibTeX,/III/);
  assert.match(output.BibTeX,/Archive Institute/);
  for (var style of ['APA','MLA','Chicago']) {
    assert.match(output[style],/van/);
    assert.match(output[style],/Beethoven/);
  }
}

test('CSL and BibTeX exports remain reusable for one, ten and thirty references',async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  for (var count of [1,10,30]) {
    for (var format of ['csl','bibtex']) {
      var input = {csl:references(count)};
      for (var generation=0;generation<3;generation++) {
        var output = await compute(input);
        inspect(output,count);
        input = format === 'csl' ? {csl:JSON.parse(output['CSL JSON'])} : {bibtex:output.BibTeX};
      }
    }
  }
});

test('Chrome production exports preserve particles without mutating supplied CSL',async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var result = await page.evaluate(async function (entries) {
    var compute = (await import('/modules/academic-citation-compute.js')).compute;
    var original = JSON.stringify(entries);
    var output = await compute({csl:entries});
    var imported = await compute({bibtex:output.BibTeX});
    var replay = await compute({csl:JSON.parse(output['CSL JSON'])});
    return {output:output,imported:imported,replay:replay,unchanged:JSON.stringify(entries) === original};
  },references(30));
  assert.equal(result.unchanged,true);
  inspect(result.output,30);
  inspect(result.imported,30);
  inspect(result.replay,30);
  assert.equal(JSON.parse(result.output['CSL JSON'])[0].author[0]['dropping-particle'],'van');
  assert.equal(JSON.parse(result.output['CSL JSON'])[0].author[0].given,'Ludwig');
});
