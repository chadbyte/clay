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

test('Atom coordinates stay open or closed as the conformation changes', async function (t) {
  var page = await openPage(t);
  var fields = ['label_alt_id','type_symbol','Cartn_x','Cartn_y','Cartn_z','label_asym_id','label_seq_id','label_comp_id'];
  var cif = ['data_x','loop_'].concat(fields.map(function (field) { return '_atom_site.' + field; }),
    ['A C 0 0 0 A 1 GLY','B C 1 0 0 A 1 GLY','. O 0 1 2 B 2 GLY','#']).join('\n');
  await preview(page, 'clay-academic', {kind:'structure', cif});
  var choice = page.getByLabel('Alternate conformation');
  var summary = page.getByText('Atom coordinates',{exact:true});
  var region = page.getByRole('region',{name:'Source atom coordinates'});
  await summary.click();
  await choice.selectOption('B');
  assert.ok(await region.isVisible());
  assert.match(await region.innerText(),/Position: 1, 0, 0/);
  await summary.click();
  await choice.selectOption('A');
  assert.ok(!(await region.isVisible()));
});
