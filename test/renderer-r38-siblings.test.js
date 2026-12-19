var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function open(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(app.url);
  return page;
}

async function names(page, role) {
  var child = page.frames().find(function (entry) { return entry.parentFrame(); });
  var cdp = await page.context().newCDPSession(child);
  var nodes = (await cdp.send('Accessibility.getFullAXTree')).nodes;
  await cdp.detach();
  return nodes.filter(function (entry) { return entry.role?.value === role; }).map(function (entry) { return entry.name?.value; });
}


function siblings(kind, dynamic) {
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {left:['a'],right:['a'],label:' A '};
  var rightName = dynamic ? {'@path':'/label'} : ' A ';
  surface.components = [
    {id:'root',component:'Column',children:['edit','left','nested']},
    {id:'edit',component:'TextField',label:'Change title',value:{'@path':'/label'}},
    {id:'nested',component:'Column',children:['right']}
  ];
  if (kind === 'Tabs') {
    surface.components.push(
      {id:'left',component:'Tabs',tabs:[{title:'A',child:'one'},{title:'B',child:'two'}]},
      {id:'right',component:'Tabs',tabs:[{title:rightName,child:'three'},{title:' B ',child:'four'}]}
    );
    ['one','two','three','four'].forEach(function (id) {
      surface.components.push({id:id,component:'Text',text:'Panel ' + id});
    });
  } else {
    surface.components.push(
      {id:'left',component:'ChoicePicker',label:'Left choice',variant:'mutuallyExclusive',value:{'@path':'/left'},
        options:[{label:'A',value:'a'},{label:'B',value:'b'}]},
      {id:'right',component:'ChoicePicker',label:'Right choice',variant:'mutuallyExclusive',value:{'@path':'/right'},
        options:[{label:rightName,value:'a'},{label:' B ',value:'b'}]}
    );
  }
  var supportsTabs = require('node:fs').readFileSync(require('node:path').resolve(__dirname,'../lib/a2ui/contract.mjs'),'utf8').includes('validateView');
  if (kind !== 'Tabs' || supportsTabs) {
    doc.view = {language:'clay-grid',cases:[0,1].map(function (i) {
      return {value:kind === 'Tabs' ? i : (i ? 'b' : 'a'),spec:{title:'Selected case',columns:['Selection'],rows:[[i ? 'second-case' : 'first-case']]}};
    })};
    if (kind === 'Tabs') doc.view.tabs = 'left';
    else doc.view.path = '/left';
  }
  return doc;
}

for (var kind of ['Tabs','ChoicePicker']) {
  (function (kind) {
    test('sibling ' + kind + ' names stay distinct through selection, dynamic edits and replay', async function (t) {
      var page = await open(t);
      var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
      for (var dynamic of [false,true]) {
        var doc = siblings(kind,dynamic);
        var validated = validate(JSON.stringify(doc));
        assert.deepEqual(validate(JSON.stringify(validated)),validated);
        for (var pass = 0; pass < 2; pass++) {
          await page.evaluate(function (doc) { window.render(doc); },doc);
          var frame = page.frameLocator('iframe');
          var role = kind === 'Tabs' ? 'tab' : 'radio';
          var prefix = kind === 'Tabs' ? 'Tab' : 'Option';
          var controls = frame.getByRole(role);
          await controls.nth(3).waitFor();
          assert.deepEqual(await names(page,role),[prefix+' 1: A',prefix+' 2: B',prefix+' 3: A',prefix+' 4: B']);
          if (doc.view) await page.getByRole('cell',{name:'first-case',exact:true}).waitFor();
          if (kind === 'Tabs') {
            assert.equal(await controls.nth(0).getAttribute('aria-selected'),'true');
            assert.equal(await controls.nth(2).getAttribute('aria-selected'),'true');
          } else {
            assert.equal(await controls.nth(0).isChecked(),true);
            assert.equal(await controls.nth(2).isChecked(),true);
          }
          await controls.nth(1).click();
          if (doc.view) await page.getByRole('cell',{name:'second-case',exact:true}).waitFor();
          if (kind === 'Tabs') await frame.getByText('Panel three',{exact:true}).waitFor();
          else assert.equal(await controls.nth(2).isChecked(),true);
          await controls.nth(3).click();
          if (kind === 'Tabs') await frame.getByText('Panel four',{exact:true}).waitFor();
          else assert.equal(await controls.nth(3).isChecked(),true);
          if (doc.view) await page.getByRole('cell',{name:'second-case',exact:true}).waitFor();
          if (dynamic) {
            await frame.getByRole('textbox').fill('C');
            await frame.getByRole(role,{name:prefix+' 3: C',exact:true}).waitFor();
            await frame.getByRole('textbox').fill(' A ');
            await frame.getByRole(role,{name:prefix+' 3: A',exact:true}).waitFor();
          }
        }
      }
    });
  })(kind);
}


test('independent multiple-selection pickers preserve checked sets and unique names', async function (t) {
  var page = await open(t);
  var doc = siblings('ChoicePicker',true);
  delete doc.view;
  doc.messages[0].createSurface.components.forEach(function (item) {
    if (item.component === 'ChoicePicker') item.variant = 'multipleSelection';
  });
  await page.evaluate(function (doc) { window.render(doc); },doc);
  var frame = page.frameLocator('iframe');
  var choices = frame.getByRole('checkbox');
  await choices.nth(3).waitFor();
  assert.deepEqual(await names(page,'checkbox'),['Option 1: A','Option 2: B','Option 3: A','Option 4: B']);
  await choices.nth(1).check();
  assert.equal(await choices.nth(0).isChecked(),true);
  assert.equal(await choices.nth(2).isChecked(),true);
  assert.equal(await choices.nth(3).isChecked(),false);
  await choices.nth(2).uncheck();
  assert.equal(await choices.nth(0).isChecked(),true);
  assert.equal(await choices.nth(1).isChecked(),true);
  await frame.getByRole('textbox').fill('B');
  await frame.getByRole('checkbox',{name:'Option 3: B',exact:true}).waitFor();
  assert.deepEqual(await names(page,'checkbox'),['Option 1: A','Option 2: B','Option 3: B','Option 4: B']);
});
