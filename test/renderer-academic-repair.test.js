var test=require('node:test');
var assert=require('node:assert/strict');
var fixture=require('./fixtures/a2ui-server.cjs');

test('safe TEI prolog and nested prose, alternate PDB sites and persistent residue controls',async function(t){
  var app=await fixture.start(0);
  t.after(function(){app.server.close();});
  var browser=await require('playwright').chromium.launch();
  t.after(function(){return browser.close();});
  var page=await browser.newPage();
  await page.goto(app.url);
  var result=await page.evaluate(async function(){
    var api=await import('/modules/academic-reading.js');
    var root=document.createElement('div');document.querySelector('main').replaceChildren(root);
    api.render(root,{kind:'text',tei:'<?xml version="1.0" encoding="UTF-8"?><TEI><text><body><p>Hello <hi>nested <emph>world</emph></hi><lb/>Again</p></body></text></TEI>'});
    var text=root.textContent, rejected=0;
    for(var xml of ['<!DOCTYPE p><p>x</p>','<p><script>x</script></p>','<p><hi onclick="x">x</hi></p>','<?evil x?><p>x</p>']) {
      try{api.render(document.createElement('div'),{kind:'text',tei:xml});}catch(e){rejected++;}
    }
    root.replaceChildren();
    var structure=await import('/modules/academic-structure.js');
    function atom(id,alt,x){return 'ATOM  '+String(id).padStart(5)+'  CA '+alt+'GLY A   1    '+x.toFixed(3).padStart(8)+'   0.000   0.000  1.00 10.00           C';}
    var title=structure.render(root,{pdb:[atom(1,'A',0),atom(2,'B',5),atom(3,' ',8).replace('GLY A   1','GLY A   2')].join('\n')});
    return {text:text,rejected:rejected,title:title};
  });
  assert.equal(result.text,'Hello nested world\nAgain');
  assert.equal(result.rejected,4);
  assert.match(result.title,/2 atoms/);
  await page.getByLabel('Alternate conformation').selectOption('B');
  await page.getByLabel('Highlight residue').selectOption('A 1 GLY');
  await page.getByLabel('Structure representation').selectOption('Ball and stick');
  await page.frameLocator('main iframe').locator('body[data-ready="true"]').waitFor();
  assert.equal(await page.getByLabel('Highlight residue').isVisible(),true);
  var before=await page.frameLocator('main iframe').locator('canvas').first().evaluate(function (el) { return el.toDataURL(); });
  await page.getByLabel('Highlight residue').selectOption('');
  var after=await page.frameLocator('main iframe').locator('canvas').first().evaluate(function (el) { return el.toDataURL(); });
  assert.notEqual(before,after);
  await page.getByLabel('Highlight residue').selectOption('A 1 GLY');
  await page.getByLabel('Alternate conformation').selectOption('A');
  await page.frameLocator('main iframe').locator('body[data-ready="true"]').waitFor();
  assert.equal(await page.getByLabel('Highlight residue').inputValue(),'A 1 GLY');
  assert.equal(await page.getByLabel('Structure representation').inputValue(),'Ball and stick');
  var title=await page.evaluate(async function () {
    var api=await import('/modules/academic-structure.js');
    var root=document.querySelector('main');root.replaceChildren();
    var fields=['label_atom_id','label_alt_id','type_symbol','Cartn_x','Cartn_y','Cartn_z','label_asym_id','label_seq_id','label_comp_id'];
    var cif=['data_test','loop_'].concat(fields.map(function (field) { return '_atom_site.'+field; }),['CA A C 0 0 0 A 1 GLY','CA B C 4 0 0 A 1 GLY','CA . C 8 0 0 A 2 GLY','#']).join('\n');
    return api.render(root,{cif:cif});
  });
  assert.match(title,/2 atoms/);
  await page.getByLabel('Alternate conformation').selectOption('B');
  await page.getByLabel('Structure representation').selectOption('Ball and stick');
  await page.frameLocator('main iframe').locator('body[data-ready="true"]').waitFor();
});
