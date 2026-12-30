var test = require('node:test');
var assert = require('node:assert/strict');

async function open(t, spec) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(app.url);
  await page.evaluate(async function (spec) {
    var root = document.querySelector('main');
    (await import('/modules/academic-geometry.js')).renderGeometry(root,spec);
  },spec);
  return page;
}

test('tiny construction measurements remain nonzero through keyboard movement', async function (t) {
  var page = await open(t,{kind:'geometry',objects:[
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'point',x:1,y:0},
    {id:'C',type:'freePoint',x:0,y:0.0002},
    {id:'D',type:'measurement',first:'A',second:'C'},
    {id:'S',type:'measurement',measure:'area',points:['A','B','C']}
  ]});
  assert.equal(await page.getByLabel('D measurement').textContent(),'0.0002');
  assert.equal(await page.getByLabel('S measurement').textContent(),'0.0001');
  await page.getByLabel('Point y',{exact:true}).fill('0.0004');
  await page.getByLabel('Point y',{exact:true}).press('Enter');
  assert.equal(await page.getByLabel('D measurement').textContent(),'0.0004');
  assert.equal(await page.getByLabel('S measurement').textContent(),'0.0002');
  await page.getByLabel('Point y',{exact:true}).fill('0');
  await page.getByLabel('Point y',{exact:true}).press('Enter');
  assert.equal(await page.getByLabel('D measurement').textContent(),'0.000');
  assert.equal(await page.getByLabel('S measurement').textContent(),'0.000');
});

test('linked coefficient readings preserve significant digits after keyboard edits', async function (t) {
  var page = await open(t,{kind:'geometry',objects:[{id:'A',type:'freePoint',x:1.0000000001,y:0}],
    linkedPlot:{point:'A',axis:'x',parameter:'a',plot:{kind:'function',title:'Slope',min:0,max:1,expression:'a*x'}}});
  await page.getByText('a = 1.0000000001',{exact:true}).waitFor();
  await page.getByLabel('Point x',{exact:true}).fill('1.0000000002');
  await page.getByLabel('Point x',{exact:true}).press('Enter');
  await page.getByText('a = 1.0000000002',{exact:true}).waitFor();
  assert.equal(await page.getByText('a = 1.0000000001',{exact:true}).count(),0);
});

test('small and nearly straight angles do not masquerade as exact extremes', async function (t) {
  var page = await open(t,{kind:'geometry',objects:[
    {id:'A',type:'point',x:0,y:0},
    {id:'B',type:'point',x:1,y:0},
    {id:'C',type:'freePoint',x:2,y:0.000001},
    {id:'Small',type:'measurement',measure:'angle',points:['B','A','C']},
    {id:'Straight',type:'measurement',measure:'angle',points:['A','B','C']}
  ]});
  var reading = parseFloat(await page.getByLabel('Small measurement').textContent());
  assert.ok(reading > 0 && reading < 0.01);
  assert.equal(await page.getByLabel('Straight measurement').textContent(),'>179.99°');
  await page.getByLabel('Point y',{exact:true}).fill('0');
  await page.getByLabel('Point y',{exact:true}).press('Enter');
  assert.equal(await page.getByLabel('Small measurement').textContent(),'0.00°');
  assert.equal(await page.getByLabel('Straight measurement').textContent(),'180.00°');
});

test('moving a construction point changes the linked curve at a known abscissa', async function (t) {
  var page = await open(t,{kind:'geometry',objects:[{id:'A',type:'freePoint',x:3,y:7}],
    linkedPlot:{point:'A',axis:'x',parameter:'a',plot:{kind:'function',title:'Slope',min:2,max:4,expression:'a*x+1'}}});
  var first = page.locator('.role-mark > *').first();
  await page.getByText('a = 3',{exact:true}).waitFor();
  assert.match(await first.getAttribute('aria-label'),/x: 2; y: 7$/);
  var input = page.getByLabel('Point x',{exact:true});
  await input.fill('5');
  await input.press('Enter');
  await page.getByText('a = 5',{exact:true}).waitFor();
  assert.match(await first.getAttribute('aria-label'),/x: 2; y: 11$/);
});
