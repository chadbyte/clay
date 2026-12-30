var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function setup(t) {
  var app = await fixture.start(0, { auth:true, mate:true });
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({viewport:{width:390,height:800}});
  page.setDefaultTimeout(6000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}
function linked(source) {
  var doc = structuredClone(fixture.sample);
  doc.view = {language:'clay-group',path:'/choice',selectFrom:0,cases:['pilot','all'].map(function (value,i) {
    return {value:value,spec:{views:[source,
      {language:'clay-academic',spec:{kind:'math',expression:'a*3',variables:{a:i+1}}},
      {language:'clay-grid',spec:{title:'Result',columns:['Location'],rows:[[i?'South':'North']]}}
    ]}};
  })};
  return doc;
}

test('small linked chart marks remain pointer- and keyboard-selectable at mobile width', async function (t) {
  var page = await setup(t);
  var source = {language:'vega-lite',spec:{title:'Tiny values',mark:'bar',data:{values:[{a:'A',b:2},{a:'B',b:0}]},encoding:{x:{field:'a',type:'nominal'},y:{field:'b',type:'quantitative'}}}};
  await page.evaluate(function (value) { window.render(value); }, linked(source));
  await page.getByRole('cell', { name:'North' }).waitFor();
  var mark = page.locator('main [data-answer-index="1"]').first();
  assert.equal(await mark.getAttribute('aria-pressed'), 'false');
  await mark.evaluate(function (el) { el.scrollIntoView({block:'center'}); });
  var hit = page.locator('main rect[data-hit-index="1"]');
  await hit.waitFor();
  var box = await mark.boundingBox();
  assert.ok(box && box.width > 0 && box.height === 0);
  await hit.click({position:{x:Math.floor((await hit.boundingBox()).width / 2),y:9}});
  await page.getByRole('cell', { name:'South' }).waitFor();
  assert.equal(await mark.getAttribute('aria-pressed'), 'true');
  await page.locator('main [data-answer-index="0"]').first().press('Enter');
  await page.getByRole('cell', { name:'North' }).waitFor();
});

test('duplicate grid labels remain distinct across sort and filter', async function (t) {
  var page=await setup(t);
  var source={language:'clay-grid',spec:{title:'Repeated labels',columns:['Name','Place'],rows:[['Same','North'],['Same','South']]}};
  await page.evaluate(function(doc){window.render(doc);},linked(source));
  var buttons=page.locator('main button[aria-label^="Select Same"]');
  await buttons.first().waitFor();
  assert.equal(await buttons.count(),2);
  var name=await buttons.nth(1).getAttribute('aria-label');
  assert.notEqual(await buttons.first().getAttribute('aria-label'),name);
  await page.getByRole('button',{name:'Place'}).click();
  await page.getByRole('button',{name:'Place'}).click();
  assert.equal(await buttons.first().getAttribute('aria-label'),name);
  await page.getByRole('searchbox').first().fill('South');
  assert.equal(await buttons.count(),1);
  assert.equal(await buttons.first().getAttribute('aria-label'),name);
});

test('coincident map points have independent accessible controls', async function (t) {
  var page = await setup(t);
  var source = {language:'geojson',spec:{type:'FeatureCollection',features:['A','A'].map(function (name) {
    return {type:'Feature',properties:{name:name},geometry:{type:'Point',coordinates:[0,0]}};
  })}};
  await page.evaluate(function (doc) { window.render(doc); },linked(source));
  var summary = page.getByText('Select a map feature');
  await summary.evaluate(function (el) { el.scrollIntoView({block:'center'}); });
  await summary.click();
  await page.locator('button[data-answer-index="1"]').click();
  await page.getByRole('cell',{name:'South'}).waitFor();
  await page.locator('button[data-answer-index="0"]').click();
  await page.getByRole('cell',{name:'North'}).waitFor();
});

test('equal display names retain distinct chart and timeline choices', async function (t) {
  var page = await setup(t);
  for (var source of [
    {language:'vega-lite',spec:{title:'Codes',mark:'point',data:{values:[{a:1,b:2},{a:'1',b:5}]},
      encoding:{x:{field:'a',type:'nominal'},y:{field:'b',type:'quantitative'}}}},
    {language:'clay-timeline',spec:{title:'Dates',events:[{label:'A',start:'2026-02-01'},{label:'A',start:'2026-02-01'}]}}
  ]) {
    await page.evaluate(function (doc) { window.render(doc); },linked(source));
    await page.getByRole('cell',{name:'North'}).waitFor();
    var target = source.language === 'vega-lite' ? 'main svg .role-mark ' : 'main .answer-timeline button';
    var names = await page.locator(target + '[data-answer-index]').evaluateAll(function (items) {
      return items.map(function (item) { return item.getAttribute('aria-label'); });
    });
    assert.equal(names.length,2);
    assert.notEqual(names[0],names[1]);
    await page.locator(target + '[data-answer-index="1"]').press('Enter');
    await page.getByRole('cell',{name:'South'}).waitFor();
  }
});

test('dragging a construction point updates its plot and preserves the linked group', async function (t) {
  var page = await setup(t);
  var doc = linked({language:'clay-grid',spec:{title:'Sites',columns:['Site'],rows:[['A'],['B']]}});
  doc.view.cases.forEach(function (item) {
    item.spec.views[1] = {language:'clay-academic',spec:{kind:'geometry',objects:[{id:'A',type:'freePoint',x:1,y:2}],
      linkedPlot:{point:'A',axis:'x',parameter:'a',plot:{kind:'function',title:'Slope',min:-1,max:1,expression:'a*x'}}}};
  });
  await page.evaluate(function (value) { window.render(value); },doc);
  var host = page.locator('clay-geometry-board');
  var curve = host.locator('.role-mark path').first();
  await curve.waitFor();
  var before = await curve.getAttribute('d');
  var canvas = host.locator('.geometry-canvas');
  await canvas.evaluate(function (el) { el.scrollIntoView({block:'center'}); });
  await canvas.hover();
  var coords = await host.evaluate(function (el) {
    var board = el._geometryBoard;
    var rect = el.querySelector('.geometry-canvas').getBoundingClientRect();
    var point = board.objectsList.find(function (obj) { return obj.name === 'A' && obj.coords; });
    return [rect.x + point.coords.scrCoords[1], rect.y + point.coords.scrCoords[2]];
  });
  await page.mouse.move(coords[0],coords[1]);
  await page.mouse.down();
  await page.mouse.move(coords[0]-60,coords[1],{steps:8});
  await page.mouse.up();
  await page.waitForFunction(function (previous) {
    var path = document.querySelector('clay-geometry-board .role-mark path');
    return path && path.getAttribute('d') !== previous;
  },before);
  await page.getByRole('cell',{name:'North'}).waitFor();
  await page.locator('main [data-answer-index="1"]').first().press('Enter');
  await page.getByRole('cell',{name:'South'}).waitFor();
  assert.equal(await host.count(),1);
});

test('supplied chart labels cannot imitate a generated row suffix', async function (t) {
  var page = await setup(t);
  var doc = linked({language:'vega-lite',spec:{title:'Codes',mark:'point',
    data:{values:[{a:1,b:2},{a:'1',b:5},{a:'1, row 1',b:7}]},
    encoding:{x:{field:'a',type:'nominal'},y:{field:'b',type:'quantitative'}}}});
  doc.view.cases.push({value:'third',spec:structuredClone(doc.view.cases[0].spec)});
  function extend(value) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value) && value.length === 2 && value[0]?.value === 'pilot') {
      value.push({...value[0],value:'third',label:'Third'});
    }
    Object.values(value).forEach(extend);
  }
  extend(doc.messages);
  await page.evaluate(function (value) { window.render(value); },doc);
  await page.getByRole('cell',{name:'North'}).waitFor();
  function labels(items) {
    return items.map(function (item) {
      return {index:item.dataset.answerIndex, name:item.getAttribute('aria-label')};
    });
  }
  var marks = await page.locator('main svg .role-mark [data-answer-index]').evaluateAll(labels);
  assert.equal(marks.length,3);
  assert.deepEqual(marks.map(function (mark) { return mark.index; }).sort(),['0','1','2']);
  assert.ok(marks.every(function (mark) { return mark.name?.trim(); }));
  assert.equal(new Set(marks.map(function (mark) { return mark.name; })).size,3);

  // ResizeObserver may add separate touch controls for overlapping marks after layout.
  await page.evaluate(function () {
    return new Promise(function (resolve) {
      requestAnimationFrame(function () { requestAnimationFrame(resolve); });
    });
  });
  var buttons = await page.locator('main button[data-answer-index]').evaluateAll(labels);
  assert.equal(new Set(buttons.map(function (button) { return button.index; })).size,buttons.length);
  var rows = doc.view.cases[0].spec.views[0].spec.data.values;
  buttons.forEach(function (button) {
    var mark = marks.find(function (item) { return item.index === button.index; });
    assert.ok(mark);
    var index = Number(button.index);
    assert.equal(button.name,'Select row ' + (index + 1) + ', X ' + mark.name.slice('Select '.length) + ', Y ' + rows[index].b);
  });
});
