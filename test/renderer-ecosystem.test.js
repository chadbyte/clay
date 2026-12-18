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

var sources = [
  {language:'clay-grid',spec:{title:'Sites',columns:['Site'],rows:[['A'],['B']]}},
  {language:'geojson',spec:{type:'FeatureCollection',features:['A','B'].map(function (name,i) {
    return {type:'Feature',properties:{name:name},geometry:{type:'Point',coordinates:[i,i]}};
  })}},
  {language:'vega-lite',spec:{title:'Sites',mark:'bar',data:{values:[{a:'A',b:1},{a:'B',b:2}]},
    encoding:{x:{field:'a',type:'nominal'},y:{field:'b',type:'quantitative'}}}}
];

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

sources.forEach(function (source) {
  test(source.language + ' selection updates the control, grid and calculation', async function (t) {
    var page = await setup(t);
    await page.evaluate(function (doc) { window.render(doc); }, linked(source));
    await page.getByRole('cell',{name:'North'}).waitFor();
    var mark = page.locator('main [data-answer-index="1"]').first();
    await mark.click();
    await page.getByRole('cell',{name:'South'}).waitFor();
    assert.equal(await page.locator('main output').first().textContent(), 'a*3 = 6');
    await page.locator('main [data-answer-index="0"]').first().press('Enter');
    await page.getByRole('cell',{name:'North'}).waitFor();
    await page.frameLocator('iframe').getByText('Everyone',{exact:true}).click();
    await page.getByRole('cell',{name:'South'}).waitFor();
  });
});

test('one slider drives academic maths, CAD and a moving average together', async function (t) {
  var page = await setup(t);
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a:2};
  surface.components = [{id:'root',component:'Slider',label:'Scale',min:1,max:3,steps:2,value:{'@path':'/a'}}];
  var slot = {parameter:'a'};
  doc.view = {language:'clay-group',path:'/a',parameter:'a',spec:{views:[
    {language:'clay-academic',spec:{kind:'math',expression:'a*3',variables:{a:2}}},
    {language:'clay-engineering',spec:{kind:'cad',title:'Box',parts:[{type:'box',size:[slot,2,4]}]}},
    {language:'clay-specialised',spec:{kind:'candles',rows:[['A',1,4,0,2,10],['B',2,6,1,4,20],['C',4,8,3,7,30]],period:slot}}
  ]}};
  await page.evaluate(function (value) { window.render(value); },doc);
  for (var i of [2,3]) {
    if (i === 3) await page.frameLocator('iframe').getByRole('slider').press('ArrowRight');
    await page.locator('main output').filter({hasText:i === 2 ? 'MA 2 = 5.5' : 'MA 3 = 4.333333333'}).waitFor();
    await page.locator('main output').filter({hasText:'a*3 = ' + i*3}).waitFor();
    assert.equal(await page.getByLabel('Part 1 X').inputValue(),String(i));
  }
});
