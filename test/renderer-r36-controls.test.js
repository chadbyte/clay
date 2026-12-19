var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function open(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(app.url);
  return page;
}

function calculation(operation, values) {
  var doc = structuredClone(fixture.sample);
  doc.messages[0].createSurface.components = [{id:'root',component:'Text',text:{'@call':'join',args:{
    values:['Result: ',{'@call':'calculate',args:{operation:operation,values:values}}]
  }}}];
  return doc;
}

test('compiled calculate preserves decimal cancellation and intermediate magnitudes on replay', async function (t) {
  var page = await open(t);
  for (var item of [
    ['add',[1e16,1,-1e16],1],
    ['subtract',[1e16,1,1e16],-1],
    ['multiply',[1e-200,1e-200,1e200,1e200],1],
    ['divide',[1e-200,1e200,1e-200,1e-200],1],
    ['add',[1e308,1e308,-1e308],1e308],
    ['add',[0.1,0.2],0.3],
    ['divide',[1,8],0.125],
    ['divide',[1,3],1/3],
    ['divide',[2,3],2/3],
    ['divide',[-2,3],-2/3],
    ['add',[1e16,1],1e16],
    ['divide',[5e-324,1.5],5e-324],
    ['divide',[5e-324,2],5e-324],
    ['multiply',[5e-324,1],5e-324],
    ['min',[0,-2,3],-2],
    ['max',[0,-2,3],3]
  ]) {
    for (var pass = 0; pass < 2; pass++) {
      await page.evaluate(function (doc) { window.render(doc); }, calculation(item[0],item[1]));
      var text = page.frameLocator('iframe').getByText('Result: ' + item[2], {exact:true});
      await text.waitFor();
    }
  }
});

test('calculate refuses overflow, nonzero underflow and invalid divisions', async function (t) {
  var page = await open(t);
  for (var item of [
    ['multiply',[1e308,10]], ['multiply',[1e-200,1e-200]],
    ['divide',[5e-324,3]], ['divide',[1,0]], ['divide',[0,0]],
    ['add',Array(31).fill(1)], ['unknown',[1]]
  ]) {
    await page.evaluate(function (doc) { window.render(doc); }, calculation(item[0],item[1]));
    await page.waitForFunction(function () { return !document.querySelector('iframe'); });
    assert.match(await page.locator('main').innerText(), /source|unavailable/i);
  }
});

function choices(dynamic) {
  var doc = structuredClone(fixture.sample);
  doc.messages[0].createSurface.dataModel = {choice:['one'],label:' A '};
  doc.messages[0].createSurface.components = [
    {id:'root',component:'Column',children:dynamic ? ['edit','choice'] : ['choice']},
    {id:'choice',component:'ChoicePicker',label:'Choice',variant:'mutuallyExclusive',
      value:{'@path':'/choice'},options:[{label:'A',value:'one'},
        {label:dynamic ? {'@path':'/label'} : ' A ',value:'two'},
        {label:'Option 1: A',value:'three'}]}
  ];
  if (dynamic) doc.messages[0].createSurface.components.push({id:'edit',component:'TextField',label:'Label',value:{'@path':'/label'}});
  return doc;
}

test('contract and runtime disambiguate static and changing choice labels consistently', async function (t) {
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  var page = await open(t);
  for (var dynamic of [false,true]) {
    var doc = choices(dynamic);
    var once = validate(JSON.stringify(doc));
    assert.deepEqual(validate(JSON.stringify(once)), once, 'validation is idempotent');
    await page.evaluate(function (doc) { window.render(doc); },doc);
    var frame = page.frameLocator('iframe');
    await frame.getByRole('radio', {name:'Option 1: A',exact:true}).waitFor();
    await frame.getByRole('radio', {name:'Option 2: A',exact:true}).check();
    assert.equal(await frame.getByRole('radio', {name:'Option 2: A',exact:true}).isChecked(),true);
    var cdp = await page.context().newCDPSession(page.frames().find(function (entry) { return entry.parentFrame(); }));
    var nodes = (await cdp.send('Accessibility.getFullAXTree')).nodes;
    assert.deepEqual(nodes.filter(function (entry) { return entry.role?.value === 'radio'; }).map(function (entry) { return entry.name.value; }),
      ['Option 1: A','Option 2: A','Option 3: Option 1: A']);
    await cdp.detach();
    if (dynamic) {
      await frame.getByRole('textbox', {name:'Label',exact:true}).fill('B');
      await frame.getByRole('radio', {name:'Option 2: B',exact:true}).waitFor();
      await frame.getByRole('textbox', {name:'Label',exact:true}).fill(' A ');
      await frame.getByRole('radio', {name:'Option 2: A',exact:true}).waitFor();
    }
  }
});


test('bounded arithmetic preserves finite identities, exact zero and long cancellation controls', async function () {
  var calculate = (await import('../lib/a2ui/exact-calculation.mjs')).calculate;
  for (var value of [0,0.1,-0.1,0.9999999999999999,1.0000000000000002,1e-310,5e-324,Number.MAX_VALUE]) {
    assert.equal(calculate({operation:'add',values:[value,0]}),value);
    assert.equal(calculate({operation:'multiply',values:[value,1]}),value);
    assert.equal(calculate({operation:'divide',values:[value,1]}),value);
    assert.equal(calculate({operation:'subtract',values:[value,value]}),0);
  }
  assert.equal(calculate({operation:'multiply',values:Array(15).fill(1e-300).concat(Array(15).fill(1e300))}),1);
  assert.equal(calculate({operation:'multiply',values:[1e308,1e308,0]}),0);
  assert.throws(function () { calculate({operation:'divide',values:[0,0,1]}); });
  assert.throws(function () { calculate({operation:'add',values:Array(31).fill(1)}); });
  assert.throws(function () { calculate({operation:'multiply',values:['1',2]}); });
});
