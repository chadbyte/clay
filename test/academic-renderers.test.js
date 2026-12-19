var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('academic maths uses bounded real arithmetic without evaluating scripts', async function () {
  var maths = await import('../lib/public/modules/answer-expression.js');
  assert.equal(maths.evaluate('2^-2 + -3^2'), -8.75);
  assert.equal(maths.evaluate('2^3^2'), 512);
  assert.equal(maths.compile('sin(pi/2)+x^2')({ x:3 }), 10);
  ['alert(1)', 'constructor', 'a.b', 'x', 'log(0)', '2^100000', '1+2)', 'Infinity', '1/0', '1'.repeat(257)].forEach(function (formula) {
    assert.throws(function () { maths.evaluate(formula, {}); });
  });
});

test('academic answers render in chat and reject malformed data without requests', async function (t) {
  var app = await fixture.start(0, { auth:true, mate:true });
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch(process.env.CHROME_PATH ? { executablePath:process.env.CHROME_PATH } : {});
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ viewport:{ width:390, height:800 } });
  page.setDefaultTimeout(4000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  async function show(spec, invalid) {
    await page.evaluate(async function (data) {
      var registry = await import('/modules/answer-renderers.js');
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-clay-academic';
      code.textContent = JSON.stringify(data);
      pre.appendChild(code);
      row.appendChild(pre);
      document.querySelector('main').replaceChildren(row);
      registry.renderAnswerBlocks(row);
    }, spec);
    var view = page.locator(invalid ? 'main pre[data-answer="unavailable"]' : 'main .answer-content');
    await view.waitFor();
    return view.textContent();
  }
  var examples = require('node:fs').readFileSync(require.resolve('../lib/bundled-skills/clay-renderers/academic.md'), 'utf8');
  var samples = examples.split('\n').filter(function (line) { return line.startsWith('- '); });
  for (var line of samples) {
    var pos = line.indexOf('{"kind"');
    await show(JSON.parse(line.slice(pos,line.indexOf('}. ', pos)+1)));
  }
  assert.match(await show({kind:'math', a:[[2,3]], b:[[4],[5]]}), /23/);
  assert.match(await show({kind:'math', from:'m', to:'cm', value:3}), /300 cm/);
  assert.match(await show({kind:'math', polynomial:[1,-2,0,3]}), /9x\^2 − 2/);
  assert.match(await show({kind:'math', complex:[[1,2],[3,4]],operator:'*'}), /-5 \+ 10i/);
  await show({kind:'math', complex:[[1,2],[0,0]],operator:'/'},true);
  assert.match(await show({kind:'geometry', radius:10}), /314\.16/);
  await page.locator('main input').first().press('Home');
  assert.match(await page.locator('main output').textContent(), /Area ≈ 3\.14/);
  assert.match(await show({kind:'geometry', points:[[0,0],[60,0],[0,80]]}), /Area 2400/);
  await page.locator('main input').first().press('End');
  assert.match(await page.locator('main output').textContent(), /Area 1600/);
  await page.getByText('Reset triangle').click();
  assert.match(await page.locator('main output').textContent(), /Area 2400/);
  assert.match(await show({kind:'citation', bibtex:'@article{sample,author={Example, Alex},title={Demo},year=2000,journal="Journal"}'}), /Example, A\. \(2000\)/);
  await page.locator('main select').selectOption('BibTeX');
  assert.match(await page.locator('main .answer-content p').textContent(), /@article/);
  assert.match(await show({kind:'citation',bibtex:'@misc{sample,author={Example, Alex},year=2000}'}), /Example/);
  await show({kind:'citation',csl:[{author:[{family:'Example'}]}]},true);
  var names = Array(101).fill('Example, Alex').join(' and ');
  await show({kind:'citation',csl:[{id:'x',type:'book',title:'First'},{id:'x',type:'book',title:'Second'}]},true);
  await show({kind:'citation',bibtex:'@book{x,title={First}}\n@book{x,title={Second}}'},true);
  await show({kind:'citation',bibtex:'@article{many,author={' + names + '},title={Demo},year=2000}'},true);
  assert.equal(await page.locator('main pre[data-answer="unavailable"]').count(),1);
  assert.match(await show({kind:'text',tei:'<body><p><app><lem>A</lem><rdg wit="B">C</rdg></app><note>x</note></p></body>'}), /A → C/);
  assert.match(await show({kind:'sequence',rows:[{name:'A',sequence:'M-'},{name:'B',sequence:'MA'}]}), /Identical columns/);
  assert.match(await show({kind:'reaction',reactants:[{formula:'H2O',smiles:'O'}],products:[{formula:'H',charge:'+'},{formula:'OH',charge:'-'}]}), /H2O→/);
  assert.equal(await page.locator('main sub').count(),1);
  await show({kind:'structure',atoms:[['C',0,0,0,'A','1','GLY']]});
  assert.equal(await page.locator('main canvas').count(),1);
  await show({kind:'structure',cif:'loop_\n_atom_site.type_symbol\n_atom_site.Cartn_x\n_atom_site.Cartn_y\n_atom_site.Cartn_z\n_atom_site.label_asym_id\n_atom_site.label_seq_id\n_atom_site.label_comp_id\nC 1 2 3 A 1 GLY\n#'});
  await show({kind:'structure',pdb:'ATOM      1  CA  GLY A   1       1.000   2.000   3.000  1.00 10.00           C'});
  await show({kind:'structure',atoms:[['C',null,0,0]]},true);
  await show({kind:'text',tei:'<!DOCTYPE body SYSTEM "/invalid"><body><p>a</p></body>'},true);
  await show({kind:'math',expression:'fetch("/invalid")'},true);
  await show({kind:'math',from:'kg',to:'cm',value:3},true);
  await show({kind:'reaction',reactants:[{formula:'<img src="/invalid">'}],products:[{formula:'H'}]},true);
  assert.equal(app.requests.includes('/invalid'),false);
});

test('citation limits apply after parsing and stop the next formatter on overflow', async function () {
  var source = require('node:fs').readFileSync(require.resolve('../lib/public/modules/academic-citation-compute.js'), 'utf8');
  function moduleUrl(code) {
    return 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
  }
  var vendor = moduleUrl([
    'export var calls = [];',
    'export var parsed = [{title:"Example"}];',
    'export var output = [];',
    'export function Cite() {',
    '  this.data = parsed;',
    '  this.format = function (kind, opts) {',
    '    if (opts && opts.format === "object") {',
    '      return this.data.map(function (entry, i) {',
    '        return {type:"book", label:"example" + i, properties:{title:entry.title}};',
    '      });',
    '    }',
    '    calls.push(opts ? opts.template : kind);',
    '    return output.shift() || "ok";',
    '  };',
    '}'
  ].join('\n'));
  var stub = await import(vendor);
  var validator = require('node:url').pathToFileURL(require.resolve('../lib/public/modules/answer-registry/citations.js')).href;
  var api = await import(moduleUrl(source
    .replace('./answer-registry/citations.js',validator)
    .replace('../vendor/answer-citation.js',vendor)));
  var input = {bibtex:'@article{a,title={Example}}'};
  stub.parsed[0].author = Array(101).fill({family:'Name'});
  await assert.rejects(api.compute(input));
  assert.deepEqual(stub.calls,[]);
  delete stub.parsed[0].author;
  stub.parsed[0].editor = Array(101).fill({family:'Name'});
  await assert.rejects(api.compute(input));
  assert.deepEqual(stub.calls,[]);
  delete stub.parsed[0].editor;
  stub.parsed[0].note = Array(10).fill('x'.repeat(55000));
  await assert.rejects(api.compute(input));
  assert.deepEqual(stub.calls,[]);
  delete stub.parsed[0].note;
  stub.output.push('\n'.repeat(262144));
  await assert.rejects(api.compute(input));
  assert.deepEqual(stub.calls,['apa']);
  stub.calls.length = 0;
  stub.output.push('x'.repeat(262144),'y'.repeat(262144));
  await assert.rejects(api.compute(input));
  assert.deepEqual(stub.calls,['apa','mla']);
  stub.calls.length = 0;
  var sample = await api.compute(input);
  var available = 524288 - JSON.stringify(sample).length + sample.APA.length;
  stub.output.push('a'.repeat(available));
  assert.equal(JSON.stringify(await api.compute(input)).length,524288);
  stub.output.push('a'.repeat(available+1));
  await assert.rejects(api.compute(input));
});

test('maths runs in module workers and validates variables and matrix dimensions', async function (t) {
  var app = await fixture.start(0, {auth:true, mate:true});
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {});
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var jobs = 0;
  page.on('worker',function (worker) {
    if (worker.url().endsWith('/answer-registry/compute-worker.js')) jobs++;
  });
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(function () { performance.setResourceTimingBufferSize(4000); });
  var valid = [
    [{derivative:'sin(t)',variable:'t'},'Symbolic derivative',/cos\(t\)/],
    [{derivative:'x'},'Symbolic derivative',/^1$/],
    [{matrix:[[1,2],[3,4]],operation:'multiply',other:[[2],[1]]},'Matrix operation',/^\[\[4\],\[10\]\]$/],
    [{matrix:[[1],[2]],operation:'add',other:[[3],[4]]},'Matrix operation',/^\[\[4\],\[6\]\]$/],
    [{from:'cm',value:25,to:'m'},'Unit conversion',/^25 cm = 0\.25 m$/],
    [{complex:[[1,2],[3,4]],operator:'*'},'Complex arithmetic',/= \(-5 \+ 10i\)$/]
  ];
  var malformed = [false,null,'',0].map(function (variable) { return {derivative:'x',variable:variable}; });
  malformed.push({derivative:'x',variable:'two'}, {derivative:'e',variable:'e'});
  var invalid = [{derivative:'x/(2-2)'}];
  for (var operation of ['add','subtract','multiply','det','inv']) {
    malformed.push({matrix:[[1],[2]],operation:operation,other:operation === 'multiply' ? [[1],[2]] : [[3,4]]});
  }
  async function preview(input) {
    await page.evaluate(async function (spec) {
      var registry = await import('/modules/answer-renderers.js');
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-clay-academic';
      code.textContent = JSON.stringify(Object.assign({kind:'math'},spec));
      pre.append(code);
      row.append(pre);
      document.querySelector('main').replaceChildren(row);
      registry.renderAnswerBlocks(row);
    },input);
    await page.locator('main .answer-view,main pre[data-answer="unavailable"]').waitFor({timeout:5000});
  }
  for (var item of valid) {
    await preview(item[0]);
    assert.equal(await page.locator('main .answer-view').count(),1,JSON.stringify(item[0]));
    assert.equal(await page.locator('main .answer-view').getAttribute('aria-label'),item[1]);
    assert.match(await page.locator('main output').textContent(),item[2]);
  }
  for (var spec of invalid) {
    await preview(spec);
    assert.equal(await page.locator('main pre[data-answer="unavailable"]').count(),1,JSON.stringify(spec));
  }
  assert.equal(jobs,valid.length+invalid.length);
  // Invalid fields stop at the shared schema before allocating a calculation worker.
  for (var bad of malformed) {
    await preview(bad);
    assert.equal(await page.locator('main pre[data-answer="unavailable"]').count(),1,JSON.stringify(bad));
    assert.equal(jobs,valid.length+invalid.length);
  }
  assert.deepEqual(await page.evaluate(function () {
    return performance.getEntriesByType('resource').filter(function (entry) {
      return /\/(academic-calculation|answer-math)\.js$/.test(entry.name);
    }).map(function (entry) { return entry.name; });
  }),[]);
});
