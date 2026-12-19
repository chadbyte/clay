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

function documentFor(kind, dynamic) {
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a:0,b:1,first:false,second:true,label:' A ',text1:'first',text2:'second'};
  if (kind === 'Tabs') {
    surface.components = [
      {id:'root',component:'Tabs',tabs:[{title:'A',child:'one'},{title:' A ',child:'two'}]},
      {id:'one',component:'Text',text:'First panel'},
      {id:'two',component:'Text',text:'Second panel'}
    ];
    return doc;
  }
  var labels = ['A',dynamic ? {'@path':'/label'} : ' A '];
  var controls = labels.map(function (label, i) {
    var control = {id:'item' + i,component:kind,label:label};
    control.value = {'@path':kind === 'Slider' ? (i ? '/b' : '/a') : kind === 'CheckBox' ? (i ? '/second' : '/first') : (i ? '/text2' : '/text1')};
    if (kind === 'Slider') Object.assign(control,{min:0,max:10,steps:10});
    return control;
  });
  surface.components = [{id:'root',component:'Column',children:['item0','item1','edit','reading']}].concat(controls,[
    {id:'edit',component:'TextField',label:'Edit label',value:{'@path':'/label'}},
    {id:'reading',component:'Text',text:{'@call':'join',args:{values:['Values: ',{'@path':'/a'},',',{'@path':'/b'}]}}}
  ]);
  return doc;
}

async function names(page, role) {
  var child = page.frames().find(function (entry) { return entry.parentFrame(); });
  var cdp = await page.context().newCDPSession(child);
  var nodes = (await cdp.send('Accessibility.getFullAXTree')).nodes;
  await cdp.detach();
  return nodes.filter(function (entry) { return entry.role?.value === role; }).map(function (entry) { return entry.name?.value; });
}

test('tabs have distinct CDP names, retain selection and replay initial content', async function (t) {
  var page = await open(t);
  var doc = documentFor('Tabs');
  for (var pass = 0; pass < 2; pass++) {
    await page.evaluate(function (doc) { window.render(doc); }, doc);
    var frame = page.frameLocator('iframe');
    await frame.getByRole('tab').first().waitFor();
    assert.equal(await frame.getByRole('tab').first().getAttribute('aria-selected'),'true');
    assert.deepEqual(await names(page,'tab'),['Tab 1: A','Tab 2: A']);
    await frame.getByRole('tab', {name:'Tab 2: A',exact:true}).click();
    await frame.getByText('Second panel',{exact:true}).waitFor();
    assert.equal(await frame.getByRole('tab', {name:'Tab 2: A',exact:true}).getAttribute('aria-selected'),'true');
  }
});

test('sibling sliders, checkboxes and fields have stable unique names including dynamic labels', async function (t) {
  var page = await open(t);
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  for (var kind of ['Slider','CheckBox','TextField']) {
    for (var dynamic of [false,true]) {
      var doc = documentFor(kind,dynamic);
      var once = validate(JSON.stringify(doc));
      assert.deepEqual(validate(JSON.stringify(once)),once);
      await page.evaluate(function (doc) { window.render(doc); },doc);
      var frame = page.frameLocator('iframe');
      var role = kind === 'Slider' ? 'slider' : kind === 'CheckBox' ? 'checkbox' : 'textbox';
      await frame.getByRole(role).first().waitFor();
      var readings = await names(page,role);
      assert.equal(new Set(readings).size,readings.length);
      assert.equal(readings[0],'Control 1: A');
      assert.equal(readings[1],'Control 2: A');
      if (kind === 'Slider') {
        await frame.getByRole(role).nth(1).press('End');
        await frame.getByText('Values: 0,10',{exact:true}).waitFor();
      } else if (kind === 'CheckBox') {
        await frame.getByRole(role).first().check();
        assert.equal(await frame.getByRole(role).first().isChecked(),true);
      }
      if (dynamic) {
        await frame.getByRole('textbox').last().fill('B');
        await frame.getByRole(role,{name:'Control 2: B',exact:true}).waitFor();
        await frame.getByRole('textbox').last().fill(' A ');
        await frame.getByRole(role,{name:'Control 2: A',exact:true}).waitFor();
      }
    }
  }
});


test('label groups preserve unique names and handle nested controls and literal prefixes', async function () {
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  var doc = documentFor('Slider');
  var surface = doc.messages[0].createSurface;
  surface.components[1].label = 'First';
  surface.components[2].label = 'Second';
  assert.equal(validate(JSON.stringify(doc)).messages[0].createSurface.components[1].label,'First');
  surface.components[1].label = 'Control 1: A';
  surface.components[2].label = 'Control 1: A';
  surface.components[0].children = ['nested','item1','edit','reading'];
  surface.components.push({id:'nested',component:'Column',children:['item0']});
  var checked = validate(JSON.stringify(doc));
  assert.deepEqual(validate(JSON.stringify(checked)),checked);
  assert.notEqual(checked.messages[0].createSurface.components[1].label,checked.messages[0].createSurface.components[2].label);
});

test('changing tab titles keep linked case indices and replay selection', async function (t) {
  var page = await open(t);
  var doc = documentFor('Tabs');
  var surface = doc.messages[0].createSurface;
  surface.components[0].tabs[1].title = {'@path':'/label'};
  surface.components[0].id = 'tabs';
  surface.components.unshift({id:'root',component:'Column',children:['edit','tabs']});
  surface.components.push({id:'edit',component:'TextField',label:'Edit title',value:{'@path':'/label'}});
  var linked = require('node:fs').readFileSync(require('node:path').resolve(__dirname,'../lib/a2ui/contract.mjs'),'utf8').includes('validateView');
  if (linked) doc.view = {language:'clay-grid',tabs:'tabs',cases:[
    {value:0,spec:{title:'Selected case',columns:['Case'],rows:[['first-case']]}},
    {value:1,spec:{title:'Selected case',columns:['Case'],rows:[['second-case']]}}
  ]};
  for (var pass = 0; pass < 2; pass++) {
    await page.evaluate(function (doc) { window.render(doc); },doc);
    var frame = page.frameLocator('iframe');
    await frame.getByRole('tab',{name:'Tab 1: A',exact:true}).waitFor();
    if (linked) await page.getByRole('cell',{name:'first-case',exact:true}).waitFor();
    await frame.getByRole('tab',{name:'Tab 2: A',exact:true}).click();
    if (linked) await page.getByRole('cell',{name:'second-case',exact:true}).waitFor();
    await frame.getByRole('textbox').fill('B');
    await frame.getByRole('tab',{name:'Tab 2: B',exact:true,selected:true}).waitFor();
    await frame.getByRole('textbox').fill(' A ');
    await frame.getByRole('tab',{name:'Tab 2: A',exact:true,selected:true}).waitFor();
    assert.deepEqual(await names(page,'tab'),['Tab 1: A','Tab 2: A']);
  }
});
