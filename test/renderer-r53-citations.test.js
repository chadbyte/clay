var test = require('node:test');
var assert = require('node:assert/strict');

var texts = ['A, B', 'A <tag> B', 'A AND B', 'A And B', 'Using --help', 'DNA: CAT--G', "A ``B''", 'A --- B', '日 $100 & {Archive}', 'A \\ B #_~^', 'claybibtex0end'];
function entries() {
  return texts.map(function (text, i) {
    return {id:'ref'+i, type:i % 2 ? 'article-journal' : 'book', title:text, publisher:text,
      author:[{family:text, given:'Jane and Ann'}, {family:'Smith, Jones', given:'Pat'}],
      editor:[{family:'A and B', given:'Jane'}, {literal:text}]};
  });
}
function check(output) {
  var data = JSON.parse(output['CSL JSON']);
  data.forEach(function (entry, i) {
    assert.equal(entry.type, i % 2 ? 'article-journal' : 'book');
    assert.equal(entry.title, texts[i]);
    assert.equal(entry.publisher, texts[i]);
    assert.equal(entry.author[0].family, texts[i]);
    assert.equal(entry.author[0].given, 'Jane and Ann');
    assert.equal(entry.author[1].family, 'Smith, Jones');
    assert.equal(entry.editor[0].family, 'A and B');
    assert.equal(entry.editor[0].given, 'Jane');
    assert.equal(entry.editor[1].literal || entry.editor[1].family, texts[i]);
  });
}

test('field-aware BibTeX encoding preserves text and multipart contributors repeatedly', async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  var input = {csl:entries()};
  for (var generation = 0; generation < 3; generation++) {
    var output = await compute(input);
    check(output);
    input = {bibtex:output.BibTeX};
  }
});

test('keys stay unique after punctuation encoding and preserve explicit keys', async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  var data = ['$10 Club', '$20 Group', 'Archive -- A', 'Archive --- A'].map(function (name) {
    return {type:'book', title:'Report', author:[{literal:name}]};
  });
  data.push({type:'book', title:'Report', 'citation-key':'textdollarReport'});
  var output = await compute({csl:data});
  for (var generation = 0; generation < 3; generation++) {
    var keys = Array.from(output.BibTeX.matchAll(/@book\{([^,]+),/g), function (match) { return match[1]; });
    assert.equal(new Set(keys.map(function (key) { return key.toLowerCase(); })).size, 5);
    assert.ok(keys.includes('textdollarReport'));
    output = await compute({bibtex:output.BibTeX});
    assert.equal(JSON.parse(output['CSL JSON']).length, 5);
  }
});

test('Chrome exports retain fields without changing styles or CSL replay', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var result = await page.evaluate(async function (data) {
    var compute = (await import('/modules/academic-citation-compute.js')).compute;
    var Cite = (await import('/vendor/answer-citation.js')).Cite;
    var original = JSON.stringify(data);
    var cite = new Cite(data);
    var styles = {};
    for (var style of ['APA','MLA','Chicago']) styles[style] = cite.format('bibliography', {format:'text', template:style.toLowerCase()});
    var first = await compute({csl:data});
    var back = await compute({bibtex:first.BibTeX});
    var replay = await compute({csl:JSON.parse(first['CSL JSON'])});
    return {first:first, back:back, replay:replay, styles:styles, unchanged:JSON.stringify(data) === original};
  }, entries());
  assert.equal(result.unchanged, true);
  check(result.first);
  check(result.back);
  check(result.replay);
  for (var style of ['APA','MLA','Chicago']) assert.equal(result.first[style], result.styles[style]);
});

test('punctuation cross-product retains publisher and each personal-name boundary', async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  var values = ['A -- B', 'A --- B', 'A, B', 'A and B', 'A AND B', 'A And B', 'A <tag> B', 'A {B}', 'A $ B', 'A \\ B', "A ``B''"];
  for (var value of values) {
    for (var field of ['publisher', 'author.family', 'author.given', 'editor.family', 'editor.given']) {
      var entry = {type:'book', title:'Reference'};
      var parts = field.split('.');
      if (parts.length === 1) entry[field] = value;
      else {
        entry[parts[0]] = [{family:'Smith', given:'Jane'}];
        entry[parts[0]][0][parts[1]] = value;
      }
      var input = {csl:[entry]};
      for (var generation = 0; generation < 3; generation++) {
        var output = await compute(input);
        var actual = JSON.parse(output['CSL JSON'])[0];
        if (parts.length === 1) assert.equal(actual[field], value, field + ': ' + value);
        else {
          assert.equal(actual[parts[0]].length, 1, field + ': ' + value);
          assert.deepEqual(actual[parts[0]][0], entry[parts[0]][0], field + ': ' + value);
        }
        input = {bibtex:output.BibTeX};
      }
    }
  }
});
