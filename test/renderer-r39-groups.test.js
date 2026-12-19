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



function example(dynamic) {
  var doc = structuredClone(fixture.sample);
  doc.messages[0].createSurface.dataModel = {toggle:false,choices:[],label:' Blue ',edit:''};
  doc.messages[0].createSurface.components = [
    {id:'root',component:'Column',children:['single','nested','edit']},
    {id:'single',component:'CheckBox',label:'Blue',value:{'@path':'/toggle'}},
    {id:'nested',component:'Column',children:['picker']},
    {id:'picker',component:'ChoicePicker',label:'Colours',variant:'multipleSelection',value:{'@path':'/choices'},options:[
      {label:dynamic ? {'@path':'/label'} : ' Blue ',value:'blue'},
      {label:'Checkbox 1: Blue',value:'lookalike'}
    ]},
    {id:'edit',component:'TextField',label:'Edit',value:{'@path':'/label'}}
  ];
  return doc;
}

test('mixed checkbox families have distinct stable CDP names and independent state', async function (t) {
  var page = await open(t);
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  for (var dynamic of [false,true]) {
    var doc = example(dynamic);
    var checked = validate(JSON.stringify(doc));
    assert.deepEqual(validate(JSON.stringify(checked)),checked);
    for (var replay = 0; replay < 2; replay++) {
      await page.evaluate(function (doc) { window.render(doc); },doc);
      var frame = page.frameLocator('iframe');
      var boxes = frame.getByRole('checkbox');
      await boxes.nth(2).waitFor();
      assert.deepEqual(await names(page,'checkbox'),['Checkbox 1: Blue','Checkbox 2: Blue','Checkbox 3: Checkbox 1: Blue']);
      assert.equal(await boxes.nth(0).isChecked(),false);
      assert.equal(await boxes.nth(1).isChecked(),false);
      await boxes.nth(0).check();
      assert.equal(await boxes.nth(1).isChecked(),false);
      await boxes.nth(1).check();
      assert.equal(await boxes.nth(0).isChecked(),true);
      if (dynamic) {
        await frame.getByRole('textbox').fill('Checkbox 1: Blue');
        await frame.getByRole('checkbox',{name:'Checkbox 2: Checkbox 1: Blue',exact:true}).waitFor();
        var labels = await names(page,'checkbox');
        assert.equal(new Set(labels).size,labels.length);
      }
    }
  }
});

test('explicit accessibility labels participate in cross-family collisions', async function (t) {
  var page = await open(t);
  var doc = example(false);
  doc.messages[0].createSurface.components[1].label = 'Visible label';
  doc.messages[0].createSurface.components[1].accessibility = {label:'Blue'};
  await page.evaluate(function (doc) { window.render(doc); },doc);
  await page.frameLocator('iframe').getByRole('checkbox').nth(2).waitFor();
  var labels = await names(page,'checkbox');
  assert.equal(new Set(labels).size,labels.length);
});

test('picker filter fields and standalone text fields have distinct names', async function (t) {
  var page = await open(t);
  var doc = example(false);
  var surface = doc.messages[0].createSurface;
  surface.dataModel.other = [];
  surface.components[0].children.push('other');
  surface.components[3].filterable = true;
  surface.components[4].label = 'Filter 1: options';
  surface.components.push({id:'other',component:'ChoicePicker',label:'Other colours',filterable:true,
    variant:'multipleSelection',value:{'@path':'/other'},options:[{label:'Blue',value:'blue'}]});
  await page.evaluate(function (doc) { window.render(doc); },doc);
  var frame = page.frameLocator('iframe');
  await frame.getByRole('textbox').nth(2).waitFor();
  var labels = await names(page,'textbox');
  assert.equal(new Set(labels).size,labels.length);
  await frame.getByRole('textbox').first().fill('no match');
  assert.equal(await frame.getByRole('checkbox').count(),2);
});

test('chip options remain separate buttons across independent pickers', async function (t) {
  var page = await open(t);
  var doc = example(false);
  var surface = doc.messages[0].createSurface;
  surface.dataModel.other = [];
  surface.components[0].children.push('other');
  surface.components[3].displayStyle = 'chips';
  surface.components.push({id:'other',component:'ChoicePicker',label:'Other colours',displayStyle:'chips',
    variant:'multipleSelection',value:{'@path':'/other'},options:[{label:'Blue',value:'blue'}]});
  await page.evaluate(function (doc) { window.render(doc); },doc);
  var frame = page.frameLocator('iframe');
  await frame.getByRole('button').nth(2).waitFor();
  var labels = await names(page,'button');
  assert.equal(new Set(labels).size,labels.length);
  await frame.getByRole('button').first().click();
  assert.equal(await frame.getByRole('button').last().getAttribute('aria-pressed'),'false');
});


test('single filter names and distinct input roles retain their existing names', async function (t) {
  var page = await open(t);
  var doc = example(false);
  var surface = doc.messages[0].createSurface;
  var picker = surface.components[3];
  picker.filterable = true;
  surface.dataModel.amount = '2';
  surface.components = [
    {id:'root',component:'Column',children:['picker','number','text']},picker,
    {id:'number',component:'TextField',variant:'number',label:'Amount',value:{'@path':'/amount'}},
    {id:'text',component:'TextField',label:'Amount',value:{'@path':'/edit'}}
  ];
  await page.evaluate(function (doc) { window.render(doc); },doc);
  var frame = page.frameLocator('iframe');
  await frame.getByRole('textbox',{name:'Filter options',exact:true}).waitFor();
  await frame.getByRole('spinbutton',{name:'Amount',exact:true}).waitFor();
  await frame.getByRole('textbox',{name:'Amount',exact:true}).waitFor();
});
