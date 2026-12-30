var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('GeoJSON holes and multipart geometry preserve areas, containment and separate routes', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var result = await page.evaluate(async function () {
    var api = await import('/modules/engineering-index.js');
    var root = document.createElement('div');
    document.querySelector('main').append(root);
    function square(x,y,size) { return [[x,y],[x+size,y],[x+size,y+size],[x,y+size],[x,y]]; }
    var features = [
      {type:'Feature',properties:{name:'Land'},geometry:{type:'MultiPolygon',coordinates:[[square(0,0,4),square(1,1,2)],[square(6,0,1)]]}},
      {type:'Feature',properties:{name:'Sites'},geometry:{type:'MultiPoint',coordinates:[[.5,.5],[2,2],[6.5,.5],[9,9]]}},
      {type:'Feature',properties:{name:'Routes'},geometry:{type:'MultiLineString',coordinates:[[[0,0],[1,0]],[[6,0],[7,0]]]}}
    ];
    await api.render(root,JSON.stringify({kind:'gis',geojson:{type:'FeatureCollection',features:features}}));
    var spatial = await import('/modules/engineering-spatial.js');
    var rings = [square(0,0,4).slice(0,-1),square(1,1,2).slice(0,-1)];
    var boundary = spatial.polygonContains(rings,[1,2]);
    var refused = false;
    try { spatial.validatePolygons([[rings[0],square(3,3,2).slice(0,-1)]]); } catch (error) { refused = true; }
    return {boundary:boundary,refused:refused,text:root.textContent,paths:root.querySelectorAll('path[fill-rule="evenodd"]').length,lines:root.querySelectorAll('polyline').length};
  });
  assert.match(result.text,/Sites inside or on boundary: 2\/4/);
  assert.match(result.text,/Routes · 222\.390 km/);
  var rad = Math.PI/180, r=6371.0088;
  var area = r*r*rad*(4*Math.sin(4*rad)-2*(Math.sin(3*rad)-Math.sin(rad))+Math.sin(rad));
  assert.ok(result.text.includes(area.toFixed(3)+' km²'));
  assert.equal(result.boundary,true);
  assert.equal(result.refused,true);
  assert.equal(result.paths,2);
  assert.equal(result.lines,2);
});

test('FITS rejects scaling overflow while retaining genuine blanks', async function () {
  var decode = (await import('../lib/public/modules/engineering-fits-data.js')).decode;
  function image(scale,zero,blank) {
    var bytes=Buffer.alloc(5760);
    var cards=['SIMPLE  = T','BITPIX  = 16','NAXIS   = 2','NAXIS1  = 2','NAXIS2  = 1','BSCALE  = '+scale,'BZERO   = '+zero];
    if(blank) cards.push('BLANK   = 2');
    bytes.write(cards.concat('END').map(function (c) { return c.padEnd(80); }).join('').padEnd(2880));
    bytes.writeInt16BE(1,2880);bytes.writeInt16BE(2,2882);
    return bytes.toString('base64');
  }
  await assert.rejects(decode(image('1E308','-1E308',false)),/Invalid engineering data/);
  var valid=await decode(image('2','1',true));
  assert.equal(valid.pixels[0],3);
  assert.ok(Number.isNaN(valid.pixels[1]));
});
