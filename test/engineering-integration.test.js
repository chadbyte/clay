var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function setup(t, mobile) {
  var app = await fixture.start(0, {auth:true});
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({viewport:{width:mobile ? 360 : 1280,height:800},hasTouch:!!mobile});
  page.setDefaultTimeout(6000);
  var errors = [];
  page.on('pageerror', function (error) { errors.push(error.message); });
  page.on('request', function (req) {
    if (new URL(req.url()).origin !== app.url) errors.push(req.url());
  });
  t.after(function () { assert.deepEqual(errors, []); });
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  if (mobile) await page.locator('#theme').tap();
  async function show(spec, invalid) {
    await page.evaluate(async function (data) {
      var api = await import('/modules/answer-renderers.js');
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-clay-engineering';
      code.textContent = JSON.stringify(data);
      pre.appendChild(code);
      row.appendChild(pre);
      document.querySelector('main').replaceChildren(row);
      api.renderAnswerBlocks(row);
    }, spec);
    await page.locator(invalid ? 'main pre[data-answer="unavailable"]' : 'main .engineering-view').waitFor();
    assert.ok(await page.evaluate(function () { return document.documentElement.scrollWidth <= innerWidth; }));
  }
  return {page:page,show:show,requests:app.requests};
}

test('protocol sample cursor follows digital and bus state, including X and Z', async function (t) {
  var {page,show,requests} = await setup(t,true);
  var spec = {kind:'timing',sampleNs:2.5,signals:[{name:'CLK',bits:'01xz'},{name:'DATA',bus:['ADDR','ADDR','ACK','END']}]};
  await show(spec);
  assert.equal(await page.locator('main path title').count(),3);
  await page.getByLabel('Sample').press('End');
  assert.equal(await page.locator('main output').textContent(),'4 · 7.5 ns · CLK Z, DATA END');
  await page.getByLabel('Sample').press('ArrowLeft');
  assert.match(await page.locator('main output').textContent(),/CLK X, DATA ACK/);
  await page.getByRole('button',{name:'Reset',exact:true}).tap();
  await page.getByText('1 · 0 ns · CLK 0, DATA ADDR').waitFor();
  assert.ok(!requests.some(function (path) { return /answer-(three|astronomy|projection)\.js/.test(path); }));
  spec.signals[1].bus.pop();
  await show(spec,true);
  await show({kind:'timing',signals:Array(16).fill({name:'LIMIT',bits:'01'.repeat(48)})});
  await page.getByLabel('Sample').press('End');
  assert.match(await page.locator('main output').textContent(),/^96 · LIMIT 1/);
});

test('rotated gates connect to wires and explicit junctions at their terminals', async function (t) {
  var {page,show} = await setup(t);
  var types = ['and','or','xor','nand','nor','xnor','not','ground','inductor'];
  await show({kind:'circuit',wires:[[110,40,110,70],[90,40,90,70],[100,130,100,160]],junctions:[[100,160]],
    parts:types.map(function (type,i) { return {type:type,x:100+60*i,y:100,angle:90}; })});
  assert.equal(await page.locator('main circle').getAttribute('cy'),'160');
  await page.getByText('Individual gate truth tables').click();
  assert.deepEqual(await page.locator('main tr').nth(2).locator('td').allTextContents(),
    ['0','1','0','1','1','1','0','0','1']);
  var endpoints = await page.locator('main path').evaluateAll(function (paths) {
    return paths.map(function (path) {
      var matrix = path.transform.baseVal.consolidate().matrix;
      return [0,path.getTotalLength()].map(function (n) {
        var p = path.getPointAtLength(n).matrixTransform(matrix);
        return [Math.round(p.x),Math.round(p.y)];
      });
    });
  });
  endpoints.slice(0,6).forEach(function (pair,i) {
    assert.deepEqual(pair,[[110+i*60,70],[100+i*60,130]]);
  });
  await show({kind:'circuit',parts:[{type:'or',x:40,y:40}],wires:[[0,0,2,2]],junctions:[[641,0]]},true);
});

test('CAD edits preserve the camera and resize the live rotated section', async function (t) {
  var {page,show} = await setup(t,true);
  await show({kind:'cad',title:'Mount',parts:[{type:'box',size:[40,20,10],rotation:[0,Math.PI/2,0]}]});
  await page.getByLabel('Rotate').press('ArrowRight');
  var svg = await page.locator('main svg').elementHandle();
  var before = await svg.innerHTML();
  await page.getByText('Horizontal section · XZ').tap();
  await page.getByLabel('Section Y').press('ArrowRight');
  await page.getByLabel('Part 1 X').press('ArrowRight');
  assert.equal(await page.getByLabel('Rotate').inputValue(),'31');
  assert.equal(await page.getByLabel('Section Y').inputValue(),'50.01');
  assert.ok(await svg.evaluate(function (el) { return el.isConnected; }));
  assert.notEqual(await svg.innerHTML(),before);
  var bounds = await page.locator('details svg path').evaluate(function (path) {
    var b = path.getBBox();
    return [Math.round(b.width),Math.round(b.height)];
  });
  assert.deepEqual(bounds,[10,41]);
});

test('non-orthogonal fractional sites use the full lattice and reject impossible angles', async function (t) {
  var {page,show} = await setup(t);
  var data = {kind:'crystal',title:'Hexagonal',cell:[2,2,6],angles:[90,90,120],atoms:[{xyz:[1,1,0.5]}]};
  await show(data);
  var objects = await page.evaluate(async function (spec) {
    return (await import('/modules/engineering-solid.js')).lattice(spec);
  },data);
  assert.equal(objects.length,13);
  assert.deepEqual(objects[12].position.map(function (x) { return +x.toFixed(5); }),[1,1.73205,3]);
  data.angles = [5,5,120];
  await show(data,true);
});

test('GIS compares visible GeoJSON layers and validates spherical area and distance', async function (t) {
  var {page,show} = await setup(t,true);
  function feature(name,type,coordinates) {
    return {type:'Feature',properties:{name:name},geometry:{type:type,coordinates:coordinates}};
  }
  var map = {kind:'gis',geojson:{type:'FeatureCollection',features:[
    feature('Area','Polygon',[[[0,0],[1,0],[1,1],[0,1],[0,0]]]),
    feature('Route','LineString',[[0,0],[1,0]]),
    feature('Sites','MultiPoint',[[0.5,0.5],[1,0],[2,1]])]}};
  await show(map);
  assert.match(await page.locator('main').innerText(),/12363\.718 km²/);
  assert.match(await page.locator('main').innerText(),/111\.195 km/);
  assert.match(await page.locator('main output').textContent(),/2\/3/);
  await page.getByLabel('Sites').tap();
  assert.equal(await page.locator('main output').textContent(),'');
  map.geojson.features[0].geometry.coordinates = [[[0,0],[1,1],[0,1],[1,0],[0,0]]];
  await show(map,true);
});

test('GIS projects UTM zones in both hemispheres and Web Mercator metres', async function (t) {
  var {page,show} = await setup(t);
  async function project(crs,outputCrs,point) {
    await show({kind:'gis',crs:crs,outputCrs:outputCrs,layers:[{name:'Site',type:'points',points:[point]}]});
    return page.locator('main .engineering-view pre').textContent();
  }
  assert.equal(await project('EPSG:4326','EPSG:32631',[3,0]),'500000.00, 0.00');
  assert.equal(await project('EPSG:32760','EPSG:4326',[500000,10000000]),'177.000000, 0.000000');
  assert.equal(await project('EPSG:4326','EPSG:3857',[1,0]),'111319.49, 0.00');
  assert.equal(await project('EPSG:3857','EPSG:4326',[111319.49,0]),'1.000000, 0.000000');
  await show({kind:'gis',outputCrs:'EPSG:32631',layers:[{type:'points',name:'Site',points:[[3,-1]]}]},true);
});

test('sky lines wrap at RA zero and the J2000 Galactic pole maps to latitude 90', async function (t) {
  var {page,show} = await setup(t,true);
  await show({kind:'sky',source:'Fixture',epoch:'J2000',frame:'J2000',objects:[
    {name:'Pole',ra:192.85948,dec:27.12825,mag:2},{name:'A',ra:359,dec:1,mag:1},{name:'B',ra:1,dec:2,mag:3}],lines:[[1,2]]});
  assert.equal(await page.locator('main line').count(),2);
  assert.ok(Math.abs(Number(await page.locator('main td').nth(4).textContent()) - 90) < 0.001);
  await page.getByLabel('Centre RA').press('Home');
  assert.equal(await page.locator('main line').count(),1);
  await show({kind:'planets',utc:'2099-12-31T01:00:00Z',bodies:['Jupiter','Moon','Pluto']});
  assert.equal(await page.getByLabel(/Days from/).getAttribute('max'),'0');
});

function fits(bits, values) {
  var file = Buffer.alloc(5760);
  var cards = ['SIMPLE  = T','BITPIX  = '+bits,'NAXIS   = 2','NAXIS1  = 2','NAXIS2  = 2','END'];
  file.write(cards.map(function (card) { return card.padEnd(80); }).join('').padEnd(2880));
  var method = new Map([[8,'writeUInt8'],[16,'writeInt16BE'],[32,'writeInt32BE'],[-32,'writeFloatBE'],[-64,'writeDoubleBE']]);
  values.forEach(function (value,i) { file[method.get(bits)](value,2880+i*Math.abs(bits)/8); });
  return { kind:'fits',source:'Test image',base64:file.toString('base64') };
}

test('all supported FITS sample types decode exactly, rejecting duplicate header cards',async function () {
  var decode = (await import('../lib/public/modules/engineering-fits-data.js')).decode;
  for (var bits of [8,16,32,-32,-64]) {
    var values = bits === 8 ? [0,1,128,255] : bits > 0 ? [-256,0,1024,32767] : [-1.25,0,0.5,123.25];
    var decoded = await decode(fits(bits,values).base64);
    assert.deepEqual(Array.from(decoded.pixels),values);
  }
  var bad = Buffer.from(fits(8,[0,1,2,3]).base64,'base64');
  bad.write('NAXIS1  = 2'.padEnd(80)+'END'.padEnd(80),400);
  await assert.rejects(decode(bad.toString('base64')));
});

test('FITS flips the Y axis, reads scaled pixels and changes the display without changing data',async function (t) {
  var {page,show} = await setup(t,true);
  await show(fits(-32,[0,1,2,NaN]));
  var canvas = page.locator('main canvas');
  async function rgba(x,y) {
    return canvas.evaluate(function (el, pos) {
      return Array.from(el.getContext('2d').getImageData(pos[0],pos[1],1,1).data);
    },[x,y]);
  }
  assert.deepEqual(await rgba(0,0),[255,255,255,255]);
  assert.deepEqual(await rgba(1,0),[0,0,0,0]);
  assert.deepEqual(await rgba(1,1),[128,128,128,255]);
  await canvas.tap({position:{x:20,y:20}});
  await page.getByText('Pixel (1, 2) · 2').waitFor();
  await page.getByLabel('White level').fill('4');
  await page.getByLabel('White level').press('Tab');
  assert.deepEqual(await rgba(1,1),[64,64,64,255]);
  await page.getByLabel('Brightness').press('End');
  assert.deepEqual(await rgba(1,1),[255,255,255,255]);
  await page.getByRole('button',{name:'Reset display'}).tap();
  await page.getByLabel('Contrast').press('End');
  assert.deepEqual(await rgba(1,1),[128,128,128,255]);
  await page.getByLabel('Black level').fill('5');
  await page.getByLabel('Black level').press('Tab');
  await page.getByText('White level must exceed black level.').waitFor();
  await page.getByLabel('Pixel X').press('End');
  await page.getByText('Pixel (2, 2) · Blank').waitFor();
});

test('FITS worker, bitmap and preview reservations release across history cycles',async function (t) {
  var {page,show} = await setup(t);
  await page.evaluate(function () {
    window.activeJobs = new Set();
    window.Worker = class extends Worker {
      constructor(url, options) { super(url,options); window.activeJobs.add(this); }
      terminate() { window.activeJobs.delete(this); super.terminate(); }
    };
  });
  for (var i=0;i<3;i++) {
    await show(fits(16,[1,2,3,4]));
    var handle = await page.locator('main .engineering-view').elementHandle();
    await page.getByRole('button',{name:'Expand',exact:true}).click();
    await page.getByRole('button',{name:'Close',exact:true}).click();
    assert.equal(await handle.evaluate(function (el) { return el.previewController.signal.aborted; }),false);
    await page.locator('main').evaluate(function (el) { el.replaceChildren(); });
    assert.equal(await handle.evaluate(function (el) { return el.previewController.signal.aborted; }),true);
  }
  assert.equal(await page.evaluate(async function () {
    var api = await import('/modules/answer-registry/resources.js');
    var limits = (await import('/modules/answer-registry/catalog.js')).hostLimits;
    var release = api.reserve(null,limits.liveBytes,limits.liveElements);
    release();
    return window.activeJobs.size;
  }),0);
});

test('one A2UI slider drives CAD dimensions and a grid, while cases switch GIS layers',async function(t) {
  var {page} = await setup(t,true);
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a:2};
  surface.components = [{id:'root',component:'Slider',label:'Width',min:1,max:5,steps:4,value:{'@path':'/a'}}];
  var slot = {parameter:'a'};
  doc.view = {language:'clay-group',path:'/a',parameter:'a',spec:{views:[
    {language:'clay-engineering',spec:{kind:'cad',title:'Box',parts:[{type:'box',size:[slot,2,4]}]}},
    {language:'clay-grid',spec:{title:'Sizes',columns:['Width'],rows:[[slot]]}}
  ]}};
  await page.evaluate(function (value) { window.render(value); },doc);
  await page.getByRole('cell',{name:'2'}).waitFor();
  assert.equal(await page.getByLabel('Part 1 X').inputValue(),'2');
  await page.frameLocator('iframe').getByRole('slider').press('ArrowRight');
  await page.getByRole('cell',{name:'3'}).waitFor();
  assert.equal(await page.getByLabel('Part 1 X').inputValue(),'3');
  var linked = page.getByLabel('Part 1 X');
  assert.ok(await linked.isDisabled());
  assert.ok(await page.getByLabel('Part 1 Y').isEnabled());
  await linked.evaluate(function (input) {
    input.value = 4;
    input.dispatchEvent(new Event('input'));
  });
  assert.equal(await linked.inputValue(),'3');
  assert.equal(await page.getByRole('cell').last().textContent(),'3');
  await page.frameLocator('iframe').getByRole('slider').press('ArrowRight');
  await page.getByRole('cell',{name:'4'}).waitFor();
  assert.equal(await linked.inputValue(),'4');
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  doc.view.spec.views[0].spec.url = 'https://example.invalid/';
  assert.throws(function () { validate(JSON.stringify(doc)); });
  doc = structuredClone(fixture.sample);
  doc.view = {language:'clay-engineering',path:'/choice',cases:['pilot','all'].map(function (value,i) {
    return {value:value,spec:{kind:'gis',layers:[{name:value,type:'points',points:[[i,0]]}]}};
  })};
  await page.evaluate(function (value) { window.render(value); },doc);
  await page.getByRole('checkbox',{name:'pilot'}).waitFor();
  await page.frameLocator('iframe').getByText('Everyone',{exact:true}).tap();
  await page.getByRole('checkbox',{name:'all'}).waitFor();
});

test('invalid engineering inputs keep literal source without executing or loading data', async function (t) {
  var {show,page} = await setup(t);
  var bad = [
    {kind:'cad',parts:[{type:'box',size:[0,1,1]}],title:'Zero'},
    {kind:'cad',parts:[{type:'box',size:[1,1,1],color:'url(https://example.invalid)'}],title:'Unsafe'},
    {kind:'crystal',title:'Cell',cell:[1,1,1],atoms:[{xyz:[0,0,1.01]}]},
    {kind:'timing',signals:[{name:'bus',bus:['too long to display']}]},
    {kind:'sky',source:'Test',epoch:'J2000',objects:[{name:'x',mag:2,ra:45,dec:91}]},
    {kind:'planets',utc:'2025-01-01T00:00:00Z',bodies:['Sun','Sun']},
    {kind:'fits',source:'Test',base64:'not a file'},
    {kind:'gis',crs:'+proj=longlat',layers:[{type:'points',name:'a',points:[[1,1]]}]},
    {kind:'circuit',parts:[{type:'and',x:10,y:120}],wires:[[1,1,1,1]]},
    {kind:'timing',rendererVersion:2,signals:[{name:'CLK',bits:'01'}]}
  ];
  for (var spec of bad) {
    await show(spec,true);
    assert.equal(await page.locator('main code').textContent(),JSON.stringify(spec));
  }
  await show({kind:'timing',signals:[{name:'bus',bus:['<img src=x>']}]});
  assert.equal(await page.locator('main img').count(),0);
});

test('offset CAD parts stay centred after returning to their original size', async function (t) {
  var {page,show} = await setup(t);
  await show({kind:'cad',title:'Offset',parts:[{type:'box',size:[40,20,30],position:[500,700,-200]}]});
  var paths = page.locator('main svg');
  var initial = await paths.innerHTML();
  await page.getByLabel('Part 1 X').press('ArrowRight');
  await page.getByLabel('Part 1 X').press('ArrowLeft');
  assert.ok(initial === await paths.innerHTML(), 'A reversible edit must restore the same projection');
});

test('UTM rejects opposite meridians and out-of-zone input and output', async function (t) {
  var {show} = await setup(t);
  for (var point of [[-177,0],[7,0],[10,82]]) {
    await show({kind:'gis',outputCrs:'EPSG:32631',layers:[{name:'Site',type:'points',points:[point]}]},true);
  }
  await show({kind:'gis',crs:'EPSG:32631',layers:[{name:'Site',type:'points',points:[[899000,0]]}]},true);
  await show({kind:'gis',outputCrs:'EPSG:32760',layers:[{name:'Edge',type:'points',points:[[-180,-20]]}]});
});

test('thin widely separated parts can both be sectioned by slider or exact height', async function (t) {
  var {page,show} = await setup(t,true);
  await show({kind:'cad',title:'Offset',parts:[-1000,1000].map(function (y) {
    return {type:'box',size:[1,1,1],position:[0,y,0]};
  })});
  await page.getByText('Horizontal section · XZ').tap();
  var path = page.locator('main details svg path');
  var height = page.getByLabel('Cut at (mm)');
  for (var key of ['Home','End']) {
    await page.getByLabel('Section Y').press(key);
    assert.equal(await path.count(),1);
  }
  for (var value of ['-1000','0','1000']) {
    await height.fill(value);
    await height.press('Tab');
    assert.equal(await path.count(),value === '0' ? 0 : 1);
  }
});

test('FITS keeps the supplied observation timestamp and reports missing time', async function (t) {
  var {page,show} = await setup(t);
  var data = fits(16,[1,2,3,4]);
  await show(data);
  assert.match(await page.locator('main small').innerText(),/Observation time unavailable/);
  var file = Buffer.from(data.base64,'base64');
  file.write("DATE-OBS= '2024-03-15T12:30:00' / supplied".padEnd(80) + "TIMESYS = 'UTC'".padEnd(80) + 'END',400);
  data.base64 = file.toString('base64');
  await show(data);
  assert.match(await page.locator('main small').innerText(),/2024-03-15T12:30:00 \(UTC\)/);
});

test('UTM accepts its own centimetre output at zone and latitude boundaries', async function (t) {
  var {page,show} = await setup(t);
  async function project(crs,outputCrs,point) {
    await show({kind:'gis',crs:crs,outputCrs:outputCrs,layers:[{name:'Edge',type:'points',points:[point]}]});
    return (await page.locator('main .engineering-view pre').textContent()).split(', ').map(Number);
  }
  for (var entry of [['EPSG:32631',[0,0]],['EPSG:32631',[6,84]],['EPSG:32701',[-180,-80]],['EPSG:32660',[180,84]]]) {
    var metres = await project('EPSG:4326',entry[0],entry[1]);
    assert.deepEqual(await project(entry[0],'EPSG:4326',metres),entry[1]);
  }
  await show({kind:'gis',crs:'EPSG:32631',layers:[{name:'Outside',type:'points',points:[[166021.42,0]]}]},true);
});

test('Web Mercator rejects wrapped coordinates and retains both antimeridian edges', async function (t) {
  var {show,page} = await setup(t);
  for (var sign of [-1,1]) {
    var spec = {kind:'gis',crs:'EPSG:3857',outputCrs:'EPSG:4326',layers:[{name:'Map',type:'points',points:[[sign*21000000,0]]}]};
    await show(spec,true);
    spec.layers[0].points = [[sign*Math.PI*6378137,0]];
    await show(spec);
    assert.equal(await page.locator('main .engineering-view pre').textContent(),sign*180+'.000000, 0.000000');
  }
});

test('CAD cuts include both box faces and retain typed heights across resize and reopening', async function (t) {
  var {page,show} = await setup(t);
  await show({kind:'cad',title:'Box',parts:[{type:'box',size:[10,10,10]}]});
  var toggle = page.getByText('Horizontal section · XZ');
  await toggle.click();
  var exact = page.getByLabel('Cut at (mm)');
  var size = page.getByLabel('Part 1 Y');
  for (var value of ['-5','5','2']) {
    await exact.fill(value);
    await exact.press('Tab');
    assert.deepEqual(await page.locator('main details svg path').evaluate(function (path) {
      var box = path.getBBox();
      return [box.width,box.height];
    }),[10,10]);
  }
  await size.press('ArrowRight');
  assert.equal(await exact.inputValue(),'2');
  await toggle.click();
  await toggle.click();
  await size.press('Home');
  assert.equal(await exact.inputValue(),'2');
  assert.match(await page.locator('main details output').textContent(),/No intersection/);
  await page.getByLabel('Section Y').press('Home');
  assert.equal(await exact.inputValue(),'-0.5');
  await size.press('ArrowRight');
  assert.equal(await exact.inputValue(),'-1');
});

test('every gate output follows its labelled inputs, including a standalone inverter', async function (t) {
  var {page,show} = await setup(t);
  var parts = ['and','or','xor','nand','nor','xnor','not'].map(function (type,i) {
    return {type:type,x:60+80*i,y:100,angle:(i%4)*90};
  });
  var wires = Array.from({length:160},function (_,i) { return [0,i,10,i]; });
  async function table() {
    await page.getByText('Individual gate truth tables').click();
    return page.locator('main tr').evaluateAll(function (rows) {
      return rows.map(function (tr) { return Array.from(tr.cells,function (c) { return c.textContent; }); });
    });
  }
  await show({kind:'circuit',parts:parts,wires:wires});
  assert.equal(await page.locator('main line').count(),160);
  assert.deepEqual(await table(),[
    ['A','B','AND','OR','XOR','NAND','NOR','XNOR','NOT A'],
    ['0','0','0','0','0','1','1','1','1'],
    ['0','1','0','1','1','1','0','0','1'],
    ['1','0','0','1','1','1','0','0','0'],
    ['1','1','1','1','0','0','0','1','0']
  ]);
  var terminals = await page.locator('main path').evaluateAll(function (paths) {
    return paths.slice(0,4).map(function (path) {
      var end = path.getPointAtLength(path.getTotalLength()).matrixTransform(path.transform.baseVal.consolidate().matrix);
      return [Math.round(end.x), Math.round(end.y)];
    });
  });
  assert.deepEqual(terminals,[[90,100],[140,130],[190,100],[300,70]]);
  await show({kind:'circuit',parts:parts.slice(-1),wires:wires.slice(0,1)});
  assert.deepEqual(await table(),[['A','NOT A'],['0','1'],['1','0']]);
  await show({kind:'circuit',parts:parts,wires:wires.concat([[0,160,10,160]])},true);
});

test('planet time shifts preserve J2000 readings and equal marker sizes within date limits', async function (t) {
  var {page,show} = await setup(t);
  var astro = require('astronomy-engine');
  var bodies = ['Sun','Mars','Jupiter'];
  var start = '2000-01-01T12:00:00Z';
  await show({kind:'planets',utc:start,bodies:bodies});
  var slider = page.getByLabel(/Days from/);
  for (var shift of [-365,365]) {
    await slider.press(shift < 0 ? 'Home' : 'End');
    var when = new Date(Date.parse(start)+shift*86400000);
    assert.ok((await page.locator('main').innerText()).includes(when.toISOString()));
    var sizes = await page.locator('main circle').evaluateAll(function (dots) {
      return dots.map(function (dot) { return dot.r.baseVal.value; });
    });
    assert.equal(sizes.length,3);
    assert.ok(sizes[0]>0 && new Set(sizes).size===1);
    // Use simultaneous heliocentric positions, allowing for light travel and aberration.
    var earth = astro.HelioVector('Earth',when);
    for (var body of bodies.slice(1)) {
      var planet = astro.HelioVector(body,when);
      var x = planet.x-earth.x, y = planet.y-earth.y, z = planet.z-earth.z;
      var cells = await page.locator('main tr').filter({hasText:body}).first().locator('td').allTextContents();
      assert.equal(cells[0],body);
      assert.ok(Math.abs(+cells[1]-(Math.atan2(y,x)*180/Math.PI+360)%360)<0.05);
      assert.ok(Math.abs(+cells[2]-Math.atan2(z,Math.hypot(x,y))*180/Math.PI)<0.05);
      assert.ok(Math.abs(+cells[3]-Math.hypot(x,y,z))<0.001);
    }
  }
  await show({kind:'planets',utc:'1900-01-01T12:00:00Z',bodies:bodies});
  assert.equal(await slider.getAttribute('min'),'0');
});

test('central CAD cuts retain both horizontal diameters of curved parts', async function (t) {
  var {page,show} = await setup(t);
  for (var type of ['sphere','cylinder']) {
    await show({kind:'cad',title:'Section',parts:[{type:type,size:[40,20,30]}]});
    await page.getByText('Horizontal section · XZ').click();
    var cut = page.getByLabel('Cut at (mm)');
    assert.equal(Number(await cut.inputValue()),0);
    async function dimensions() {
      return page.locator('main details svg path').evaluate(function (path) {
        var bounds = path.getBBox();
        return [bounds.width,bounds.height];
      });
    }
    assert.deepEqual(await dimensions(),[40,30]);
    await cut.fill('5');
    await cut.press('Tab');
    var size = await dimensions();
    if (type === 'cylinder') assert.deepEqual(size,[40,30]);
    else {
      // At half the vertical radius a faceted sphere lies just inside the ideal ellipse.
      [40,30].forEach(function (diameter,i) {
        var ideal = diameter*Math.sqrt(3)/2;
        assert.ok(size[i] <= ideal && size[i] > ideal*0.98);
      });
    }
  }
});
