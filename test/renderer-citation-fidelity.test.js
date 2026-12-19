var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs/promises');

function reference(token, index) {
  return {
    type:['book','article-journal','webpage','chapter'][index % 4],
    'citation-key':'src-' + index,
    title:'Reference ' + index,
    author:[{family:'Rangi', given:'Ana'}],
    issued:{'date-parts':[[2000 + index]]},
    DOI:'10.1234/a' + token + 'b',
    URL:'https://example.org/a' + token + 'b?q=1&lang=en#part'
  };
}

function checkReferences(data, originals) {
  assert.equal(data.length, originals.length);
  originals.forEach(function (original, index) {
    var item = data[index];
    for (var key of ['citation-key','title','DOI','URL','author','issued']) {
      assert.deepEqual(item[key], original[key], original.title + ' ' + key);
    }
  });
}

test('citation exports preserve reserved octets and literal identifiers over three imports', async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  var tokens = ['%2F','%3F','$','@string(b)','%2f','%252F','%23','%25','%26','%3D','%20',
    '%C3%A9','@STRING(b)','@comment(b)','@preamble(b)','+',';','(v2)',',','%00'];
  for (var offset = 0; offset < 4; offset++) {
    var originals = tokens.map(function (token, i) { return reference(token, i + offset); });
    delete originals[16].URL;
    delete originals[17].DOI;
    var snapshot = structuredClone(originals);
    var input = {csl:originals};
    for (var pass = 0; pass <= 3; pass++) {
      var formats = await compute(input);
      checkReferences(JSON.parse(formats['CSL JSON']), snapshot);
      assert.equal(typeof formats.BibTeX, 'string');
      snapshot.forEach(function (item) {
        if (item.URL) assert.ok(formats.BibTeX.includes('url = {' + item.URL + '}'));
        if (item.DOI) assert.ok(formats.BibTeX.includes('doi = {' + item.DOI + '}'));
      });
      input = {bibtex:formats.BibTeX};
    }
    assert.deepEqual(originals, snapshot);
  }
});

test('handwritten BibTeX distinguishes literal data from top-level directives', async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  var source = '@book{one,title={A @string(b) example},URL="https://example.org/a%2Fb",doi={10.1234/a$b}}\n' +
    '@misc{two,title={B},url={https://example.org/a@string(b)},doi={10.1234/a%3Fb}}';
  var formats = await compute({bibtex:source});
  var entries = JSON.parse(formats['CSL JSON']);
  assert.equal(entries[0].title, 'A @string(b) example');
  assert.equal(entries[0].URL, 'https://example.org/a%2Fb');
  assert.equal(entries[0].DOI, '10.1234/a$b');
  assert.equal(entries[1].URL, 'https://example.org/a@string(b)');
  assert.equal(entries[1].DOI, '10.1234/a%3Fb');
  assert.ok(formats.BibTeX);
  for (var directive of ['@string{a={b}}','@STRING(a="b")','@preamble{"text"}']) {
    await assert.rejects(compute({bibtex:source + '\n' + directive}));
  }
});

test('legacy URL duplicates and concatenated atoms keep their source meaning', async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  var url = 'https://example.org/a$b';
  var duplicate = 'howpublished={' + url + '},url={' + url + '}';
  var source = [
    '@misc{first,title={One},' + duplicate + '}',
    '@misc{second,title={Two},publisher={Real},' + duplicate + '}',
    '@book{third,title={Three},url={https://example.org/a%2F} # 123,doi={10.1234/a%3F} # jan}'
  ].join('\n');
  var result = await compute({bibtex:source});
  var data = JSON.parse(result['CSL JSON']);
  assert.equal(data[0].URL, url);
  assert.equal(data[0].publisher, undefined);
  assert.equal(data[1].publisher, 'Real');
  assert.equal(data[2].URL, 'https://example.org/a%2F123');
  assert.equal(data[2].DOI, '10.1234/a%3F01');
  assert.ok(result.BibTeX);
});

test('catalogue and calculation reject ambiguous identifiers before journal expansion', async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  var validate = (await import('../lib/public/modules/answer-registry/validate.js')).validateSource;
  var entry = (await import('../lib/public/modules/answer-registry/catalog.js')).languages.get('clay-academic');
  for (var field of ['url','DOI']) {
    for (var token of ['{a b}', '{a%2F} # acmcs', 'ACMCS', '{a{b}}']) {
      var source = '@article{x,title={T},' + field + '=' + token + '}';
      assert.throws(function () {
        validate(JSON.stringify({kind:'citation',bibtex:source}), entry.schema, entry.constraints, entry.version);
      }, undefined, source);
      await assert.rejects(compute({bibtex:source}));
    }
  }
  var valid = await compute({bibtex:'@article{x,title={T},journal=acmcs,url={https://example.org/acmcs}}'});
  assert.equal(JSON.parse(valid['CSL JSON'])[0].URL, 'https://example.org/acmcs');
});

test('a changed title or an oversized export only removes BibTeX', async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  async function format(title) {
    var result = await compute({csl:{type:'book','citation-key':'a',title:title}});
    assert.equal(JSON.parse(result['CSL JSON'])[0].title, title);
    assert.ok(result.APA && result.MLA && result.Chicago);
    return result.BibTeX;
  }
  var overhead = (await format('T')).length - 1;
  var limit = 'X'.repeat(30000 - overhead);
  assert.equal((await format(limit)).length, 30000);
  assert.equal(await format(limit + 'X'), undefined);
  // The bundled parser collapses repeated spaces in text fields.
  assert.equal(await format('A  B'), undefined);
});

test('BibTeX checks each contributor while allowing documented name forms', async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  for (var key of ['author','editor']) {
    var item = {title:'T',type:'book'};
    item[key] = [{literal:'A and B'}, {family:'Smith',given:'Jane','dropping-particle':'de'}];
    var formats = await compute({csl:item});
    assert.ok(formats.BibTeX);
    var back = JSON.parse((await compute({bibtex:formats.BibTeX}))['CSL JSON'])[0][key];
    assert.equal(back.length, 2);
    assert.equal(back[0].literal || back[0].family, 'A and B');
    assert.equal(back[1].given, 'Jane de');
    item[key][1].given = 'A  B';
    var changed = await compute({csl:item});
    assert.equal(changed.BibTeX, undefined);
    assert.deepEqual(JSON.parse(changed['CSL JSON'])[0][key], item[key]);
  }
});

test('Chrome offers only usable citation downloads and keeps style selection available', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({viewport:{width:360,height:740}});
  page.setDefaultTimeout(10000);
  await page.goto(app.url);
  async function render(input) {
    await page.evaluate(async function (data) {
      var api = await import('/modules/answer-view.js');
      var catalog = await import('/modules/answer-registry/catalog.js');
      var entry = catalog.languages.get('clay-academic');
      var source = JSON.stringify(Object.assign({kind:'citation',rendererVersion:entry.version}, data));
      document.querySelector('main').replaceChildren(await api.buildAnswerView(entry, source, true));
    }, input);
    await page.getByLabel('Citation format').waitFor();
  }
  async function download(name) {
    var pending = page.waitForEvent('download', {timeout:5000});
    await page.getByRole('button', {name:name,exact:true}).click({timeout:5000});
    return fs.readFile(await (await pending).path(), 'utf8');
  }
  var originals = ['%2F','%3F','$','@string(b)'].map(reference);
  await render({csl:originals});
  var bib = await download('Download BibTeX');
  await render({bibtex:bib});
  checkReferences(JSON.parse(await download('Download CSL JSON')), originals);

  // Escaping a short literal title takes the BibTeX file past the input limit.
  var large = [{type:'book',title:'$'.repeat(2600)}];
  await render({csl:large});
  assert.equal(await page.getByRole('button', {name:'Download BibTeX'}).count(), 0);
  assert.deepEqual(await page.locator('main option').allTextContents(), ['APA','MLA','Chicago','CSL JSON']);
  await page.getByLabel('Citation format').selectOption('MLA');
  assert.ok(await page.locator('main p').textContent());
  assert.match(await page.locator('main').textContent(), /BibTeX unavailable/);
  assert.equal(JSON.parse(await download('Download CSL JSON'))[0].title, large[0].title);
});

test('citation output budget drops the optional file before refusing required formats', async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  // Pretty printing nested metadata expands a small, valid input near the result limit.
  var rows = Array.from({length:100}, function () { return Array(190).fill(0); });
  var item = {type:'book', title:'T', 'citation-key':'budget', extra:[[[[[[[rows]]]]]]], pad:''};
  var initial = await compute({csl:item});
  assert.ok(initial.BibTeX);
  var padding = 524288 - JSON.stringify(initial).length;
  item.pad = 'x'.repeat(padding);
  var exact = await compute({csl:item});
  assert.equal(JSON.stringify(exact).length, 524288);
  assert.equal(exact.BibTeX, initial.BibTeX);
  item.pad += 'x';
  var required = await compute({csl:item});
  assert.equal(required.BibTeX, undefined);
  assert.ok(required.APA && required.MLA && required.Chicago);
  assert.deepEqual(JSON.parse(required['CSL JSON']), [item]);
  item.pad += 'x'.repeat(524288 - JSON.stringify(required).length);
  assert.equal(JSON.stringify(await compute({csl:item})).length, 524288);
  item.pad += 'x';
  assert.ok(JSON.stringify({kind:'citation',rendererVersion:1,csl:item}).length < 100000);
  await assert.rejects(compute({csl:item}), /Citation output exceeds limit/);
});
