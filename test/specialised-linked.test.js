var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('A2UI slider drives candle period and grid, then complete cases switch',async function(t){
  var app=await fixture.start(0,{auth:true,mate:true});t.after(function(){app.server.close();});
  var browser=await require('playwright').chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});t.after(function(){return browser.close();});
  var page=await browser.newPage({viewport:{width:390,height:800}});page.setDefaultTimeout(6000);await page.goto(app.url);await page.waitForFunction(function(){return !!window.render;});
  var doc=structuredClone(fixture.sample),surface=doc.messages[0].createSurface;
  surface.dataModel={a:2};
  surface.components=[{id:'root',component:'Slider',label:'Period',min:1,max:3,steps:2,value:{'@path':'/a'}}];
  var slot={parameter:'a'};
  doc.view={language:'clay-group',path:'/a',parameter:'a',spec:{views:[
    {language:'clay-specialised',spec:{kind:'candles',rows:[['A',1,4,0,2,10],['B',2,6,1,4,20],['C',4,8,3,7,30]],period:slot}},
    {language:'clay-grid',spec:{title:'Values',columns:['Period'],rows:[[slot]]}}
  ]}};
  await page.evaluate(function(value){window.render(value);},doc);
  await page.getByRole('cell',{name:'2'}).waitFor();
  assert.match(await page.locator('main output').first().textContent(),/MA 2 = 5\.5/);
  assert.equal(await page.getByRole('cell',{name:'2'}).count(),1);
  await page.frameLocator('iframe').getByRole('slider').press('ArrowRight');
  await page.getByRole('cell',{name:'3'}).waitFor();
  assert.match(await page.locator('main output').first().textContent(),/MA 3 = 4\.333333333/);
  assert.equal(await page.getByRole('cell').last().textContent(),'3');
  doc=structuredClone(fixture.sample);
  doc.view={language:'clay-specialised',path:'/choice',cases:[{value:'pilot',spec:{kind:'candles',period:1,rows:[['One',1,3,0,2,1]]}},{value:'all',spec:{kind:'candles',period:1,rows:[['Two',2,5,1,4,1]]}}]};
  await page.evaluate(function(value){window.render(value);},doc);
  await page.locator('main output').filter({hasText:'One · OHLC'}).waitFor();
  await page.frameLocator('iframe').getByText('Everyone',{exact:true}).click();
  await page.locator('main output').filter({hasText:'Two · OHLC'}).waitFor();
  assert.match(await page.locator('main output').textContent(),/^Two/);
});
