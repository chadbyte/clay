var test = require('node:test');
var assert = require('node:assert/strict');
var cases = [];
['_','-','.',':','+','?q=one&x=two','#part','%20'].forEach(function (punctuation) {
  ['Smith-2021','Smith:2021','Smith.2021','Smith+2021'].forEach(function (key) {
    cases.push({type:'book',title:'Using --help', 'citation-key':key,
      DOI:'10.1234/a'+punctuation+'b', URL:'https://example.org/a'+punctuation+'b',
      author:[{family:'A and B',given:'Jane, Ann'}]});
  });
});
async function verify(compute) {
  for (var entry of cases) {
    var input = {csl:[entry]};
    for (var cycle=0;cycle<3;cycle++) {
      var output = await compute(input);
      var back = JSON.parse(output['CSL JSON'])[0];
      for (var field of ['DOI','URL','title','citation-key']) assert.equal(back[field],entry[field],field+' '+JSON.stringify(entry));
      assert.deepEqual(back.author,entry.author);
      assert.ok(output.BibTeX.includes('@book{'+entry['citation-key']+','));
      input = {bibtex:output.BibTeX};
    }
  }
  for (var particle of ['a and b','a, b']) {
    await assert.rejects(compute({csl:[{type:'book',title:'T',author:[{family:'Smith',given:'Jane','non-dropping-particle':particle}]}]}));
  }
}
test('exhaustive identifier and key cross-product retains exact source fields',async function () {
  await verify((await import('../lib/public/modules/academic-citation-compute.js')).compute);
});
test('Chrome production preserves verbatim identifiers and explicit keys',async function (t) {
  var app=await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser=await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page=await browser.newPage();
  await page.goto(app.url);
  var parity = await page.evaluate(async function () {
    var compute=(await import('/modules/academic-citation-compute.js')).compute;
    var validate=(await import('/modules/answer-registry/validate.js')).validateSource;
    var catalog=await import('/modules/answer-registry/catalog.js');
    var entry=catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
    var examples=[
      {title:'T',type:'book','citation-key':'Smith-2021',DOI:'10.1234/a_b-c',URL:'https://example.org/?q=a_b',author:[{family:'Smith','non-dropping-particle':'van'}]},
      {title:'T','citation-key':'two words'},
      {title:'T',DOI:'10.1234/a b'},
      {title:'T',URL:'https://example.org/{a}'},
      {title:'T',editor:[{family:'Smith','non-dropping-particle':'a and b'}]}
    ];
    var results=[];
    for (var example of examples) {
      for (var source of [example,[example]]) {
        var accepted=true, rendered=true;
        try { validate(JSON.stringify({kind:'citation',csl:source}),entry.schema,entry.constraints,entry.version); } catch (_) { accepted=false; }
        try { await compute({csl:source}); } catch (_) { rendered=false; }
        results.push([accepted,rendered]);
      }
    }
    return results;
  });
  assert.deepEqual(parity,[[true,true],[true,true]].concat(Array.from({length:8},function () { return [false,false]; })));
  for (var entry of cases) {
    var back=await page.evaluate(async function (entry) {
      var compute=(await import('/modules/academic-citation-compute.js')).compute;
      var first=await compute({csl:[entry]});
      return JSON.parse((await compute({bibtex:first.BibTeX}))['CSL JSON'])[0];
    },entry);
    for (var field of ['DOI','URL','citation-key']) assert.equal(back[field],entry[field]);
    assert.deepEqual(back.author,entry.author);
  }
});

test('explicit keys reject malformed types and syntax; mixed duplicates remain reusable', async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  for (var key of ['two words','A,B','','a\u0000b','a\u007fb','a\nb','%bad','(bad','a=b','a@b','a"b','a\\b','a{b',true,1,null,[],{}]) {
    for (var prefix of [[],[{type:'book',title:'T','citation-key':'Smith-2021'}]]) {
      await assert.rejects(compute({csl:prefix.concat([{type:'book',title:'T','citation-key':key}])}),JSON.stringify(key));
    }
  }
  var input={csl:['Smith-2021','smith-2021','Smith-2021_2',undefined].map(function (key) {
    var entry={type:'book',title:'T'};
    if (key !== undefined) entry['citation-key']=key;
    return entry;
  })};
  for (var cycle=0;cycle<3;cycle++) {
    var output=await compute(input);
    var keys=Array.from(output.BibTeX.matchAll(/@book\{([^,]+),/g),function (match) { return match[1].toLowerCase(); });
    assert.equal(new Set(keys).size,4);
    assert.ok(keys.includes('smith-2021_2'));
    input={bibtex:output.BibTeX};
  }
  for (var key of ['Smith-2021','Smith:2021','Smith.2021','Smith+2021']) {
    var output=await compute({bibtex:'@book{'+key+',title={T}}'});
    assert.ok(output.BibTeX.includes('@book{'+key+','));
  }
  await assert.rejects(compute({bibtex:'@book{two words,title={T}}'}));
});

test('shared citation rules and discoverable schemas match production for single and array CSL', async function () {
  var shared = await import('../lib/public/modules/answer-registry/citations.js');
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-academic'; });
  var properties = shared.citationSchemas.csl.properties;
  var inputs = [
    [{title:'T',type:'book','citation-key':'Smith-2021',DOI:'10.1234/a_b-c',URL:'https://example.org/a_b?q=x-y&z=2',author:[{family:'Smith',given:'Jane','non-dropping-particle':'van'}]},true],
    [{title:'T','citation-key':'two words'},false],
    [{title:'T','citation-key':1},false],
    [{title:'T','citation-key':'a\u0000b'},false],
    [{title:'T',DOI:'10.1234/a b'},false],
    [{title:'T',URL:'https://example.org/{a}'},false],
    [{title:'T',DOI:42},false]
  ];
  for (var role of ['author','editor']) {
    for (var particle of ['a and b','a AND b','a, b','a{b','a\\b','a\nand b']) {
      var input={title:'T'};
      input[role]=[{family:'Smith',given:'Jane','non-dropping-particle':particle}];
      inputs.push([input,false]);
    }
  }
  for (var row of inputs) {
    for (var source of [row[0],[row[0]],[{title:'Control',type:'book'},row[0]]]) {
      var list=Array.isArray(source)?source:[source];
      var checks=[
        function () { shared.validateCitation(source,'csl'); },
        function () { shared.validateEntries(list,true); },
        function () { shared.validateEntries(list,false); },
        function () { api.validateSource(JSON.stringify({kind:'citation',csl:source}),entry.schema,entry.constraints,entry.version); }
      ];
      checks.forEach(function (check) {
        if (row[1]) assert.doesNotThrow(check); else assert.throws(check,undefined,JSON.stringify(source));
      });
      if (row[1]) await compute({csl:source}); else await assert.rejects(compute({csl:source}));
    }
  }
  for (var field of ['citation-key','DOI','URL']) {
    assert.equal(properties[field].type,'string');
    assert.ok(properties[field].pattern);
  }
  var particlePattern=properties.author.items.properties['non-dropping-particle'].pattern;
  assert.ok(particlePattern);
  assert.equal(new RegExp(particlePattern).test('a AND b'),false);
  assert.equal(new RegExp(particlePattern).test('van'),true);
  assert.equal(new RegExp(properties['citation-key'].pattern).test('a\u0000b'),false);
  assert.equal(new RegExp(properties.DOI.pattern).test('10.1234/a_b-c'),true);
  assert.equal(new RegExp(properties.URL.pattern).test('https://example.org/{a}'),false);
});
