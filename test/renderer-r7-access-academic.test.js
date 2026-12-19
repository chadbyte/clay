var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  return page;
}

test('atom coordinates remain readable across representations and conformations', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    (await import('/modules/academic-structure.js')).render(root, {atoms:[['C',0,0,0], ['N',1.4,0,0]]});
  });
  var summary = page.getByText('Atom coordinates', {exact:true});
  await summary.waitFor({timeout:3000});
  await summary.press('Enter');
  assert.match(await page.locator('main details pre').textContent(), /Atom 2 · N · Position: 1.4, 0, 0/);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    var fields = ['label_atom_id','label_alt_id','type_symbol','Cartn_x','Cartn_y','Cartn_z','label_asym_id','label_seq_id','label_comp_id'];
    var cif = ['data_test','loop_'].concat(fields.map(function (field) { return '_atom_site.' + field; }),
      ['CA A C 0 0 0 A 1 GLY','CA B C 4 0 0 A 1 GLY','N . N 1.4 0 0 A 1 GLY','#']).join('\n');
    (await import('/modules/academic-structure.js')).render(root, {cif:cif});
  });
  await page.getByLabel('Alternate conformation').selectOption('B');
  await page.getByText('Atom coordinates', {exact:true}).press('Enter');
  assert.match(await page.locator('main details pre').textContent(), /Atom 1 · C · Position: 4, 0, 0/);
  for (var mode of ['Ball and stick', 'Backbone cartoon', 'Points']) {
    await page.getByLabel('Structure representation').selectOption(mode);
    assert.equal(await page.locator('main details pre').isVisible(), true, mode);
    assert.match(await page.locator('main details pre').textContent(), /Residue: A 1 GLY/);
  }
});

test('PDB coordinates and the maximum atom table stay bounded', async function (t) {
  var page = await openPage(t);
  var result = await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    var api = await import('/modules/academic-structure.js');
    function atom(id, x) {
      return 'ATOM  ' + String(id).padStart(5) + '  CA  GLY A   1    ' +
        x.toFixed(3).padStart(8) + '   0.000   0.000  1.00 10.00           C';
    }
    api.render(root, {pdb:[atom(1, 0), atom(2, 1.4)].join('\n')});
    var pdb = root.querySelector('details pre').textContent;
    root.replaceChildren();
    api.render(root, {atoms:Array.from({length:1500}, function (_, index) { return ['C', index * 2, 0, 0]; })});
    return {pdb:pdb, lines:root.querySelector('details pre').textContent.split('\n').length,
      nodes:root.querySelectorAll('*').length};
  });
  assert.match(result.pdb, /Atom 2 · C · Position: 1.400, 0.000, 0.000/);
  assert.equal(result.lines, 1500);
  assert.ok(result.nodes < 100);
});
