var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

async function preview(page, language, spec) {
  await page.evaluate(async function (args) {
    var api = await import('/modules/answer-view.js');
    var catalog = await import('/modules/answer-registry/catalog.js');
    var entry = catalog.languages.get(args.language);
    document.querySelector('main').replaceChildren(await api.buildAnswerView(entry, JSON.stringify(args.spec), true));
  }, {language, spec});
}

test('All residues is distinct from a supplied residue with the same label', async function (t) {
  var page = await openPage(t);
  await preview(page, 'clay-academic', {kind:'structure', atoms:[
    ['C',0,0,0,'All','residues'], ['O',1,0,0,'B']
  ]});
  var select = page.getByLabel('Highlight residue');
  assert.equal(await select.getByRole('option', {name:'All residues', exact:true}).count(), 1);
  assert.equal(await select.getByRole('option', {name:'B', exact:true}).count(), 1);
  await select.selectOption({value:'All residues'});
  assert.equal(await select.inputValue(), 'All residues');
  await page.getByText('Reset view', {exact:true}).click();
  assert.equal(await select.inputValue(), '');
});

test('Points keeps all camera settings when alternating conformations and resets explicitly', async function (t) {
  var page = await openPage(t);
  var fields = ['label_alt_id','type_symbol','Cartn_x','Cartn_y','Cartn_z','label_asym_id','label_seq_id','label_comp_id'];
  var cif = ['data_x','loop_'].concat(fields.map(function (field) { return '_atom_site.' + field; }),
    ['A C 0 0 0 A 1 GLY','B C 1 0 0 A 1 GLY','. O 0 1 2 B 2 GLY','#']).join('\n');
  await preview(page, 'clay-academic', {kind:'structure', cif});
  var choice = page.getByLabel('Alternate conformation');
  var sliders = page.locator('main input[type=range]');
  async function camera() {
    return sliders.evaluateAll(function (controls) {
      return controls.map(function (el) { return el.valueAsNumber; });
    });
  }
  await page.getByLabel('Highlight residue').selectOption('A 1 GLY');
  for (var name of ['Rotate','Tilt','Zoom']) await page.getByRole('slider', {name}).press('End');
  await choice.selectOption('B');
  assert.deepEqual(await camera(), [180,90,500]);
  assert.equal(await page.getByLabel('Highlight residue').inputValue(), 'A 1 GLY');
  assert.match(await page.locator('main details pre').textContent(), /Position: 1, 0, 0/);
  await page.getByText('Reset view', {exact:true}).click();
  await choice.selectOption('A');
  assert.deepEqual(await camera(), [0,0,100]);
});
