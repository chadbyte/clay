var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

test('diff folds unchanged context in both layouts',async function(t) {
  var {page,show}=await setup(t,true);
  await show({kind:'diff',before:'a\nb\nc\nold',after:'a\nb\nc\nnew'});
  var body=page.locator('.specialised-view');
  await body.getByText('3 unchanged lines').tap();
  assert.match(await body.innerText(),/a\s+b\s+c/);
  await body.getByText('Side by side').tap();
  await body.getByText('Show unchanged').tap();
  assert.equal(await body.locator('details').count(),0);
  var old=await body.getByText('- old').boundingBox();
  var next=await body.getByText('+ new').boundingBox();
  assert.ok(next.x>old.x && next.y===old.y);
});

test('JSON pages entries, finds deep values and copies escaped paths and values',async function(t) {
  var {page,show}=await setup(t,true);
  var data=Array(900).fill(0);
  data[899]={'a.b':'needle'};
  await page.evaluate(function(){
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async function(s){window.copied=s;}}});
  });
  await show({kind:'json',value:data});
  var body=page.locator('.specialised-view');
  assert.equal(await body.getByText('Path',{exact:true}).count(),51);
  await body.getByText('Show more').tap();
  assert.equal(await body.getByText('Path',{exact:true}).count(),101);
  await body.getByRole('searchbox').fill('needle');
  var entry=body.locator('span').filter({hasText:'needle'});
  await entry.getByText('Path').tap();
  assert.equal(await page.evaluate(function(){return window.copied;}),'$[899]["a.b"]');
  await entry.getByText('Value').tap();
  assert.equal(await page.evaluate(function(){return window.copied;}),'"needle"');
  assert.ok(!await page.evaluate(function(){return performance.getEntriesByType('resource').some(function(r){return /answer-chess|specialised-music/.test(r.name);});}));
});

test('price range keeps historical moving averages and supports touch selection',async function(t) {
  var {page,show}=await setup(t,true);
  var rows=Array.from({length:60},function(_,i){return ['Day '+i,i,i+2,i,i+1,i*10];});
  await show({kind:'candles',period:3,rows:rows});
  for(var pair of [['First row','6'],['Last row','10']]){
    await page.getByLabel(pair[0]).fill(pair[1]);
    await page.getByLabel(pair[0]).press('Tab');
  }
  assert.equal(await page.locator('main small').textContent(),'Day 5 – Day 9');
  await page.locator('main canvas').tap({position:{x:5,y:10}});
  assert.match(await page.locator('main output').textContent(),/Day 5 .*Volume 50 · MA 3 = 5$/);
  await page.getByLabel('Period').press('ArrowLeft');
  assert.equal(await page.locator('main small').textContent(),'Day 4 – Day 8');
  await page.getByLabel('Zoom').press('End');
  assert.equal(await page.locator('main small').textContent(),'Day 4 – Day 4');
});

test('MIDI files preserve one-tick notes at high resolution and reject zero-length notes', async function (t) {
  var {page,show} = await setup(t);
  var bytes = Buffer.from('TVRoZAAAAAYAAAABAGBNVHJrAAAADACQPFBggDwAAP8vAA==','base64');
  bytes.writeUInt16BE(960,12);
  bytes[26] = 1;
  await show({kind:'midi',smf:bytes.toString('base64')});
  assert.match(await page.locator('.specialised-view').innerText(), /MIDI 60–60/);
  bytes[26] = 0;
  await show({kind:'midi',smf:bytes.toString('base64')},true);
});

test('a 1 kHz signal paints the waveform and the corresponding spectrogram band', async function (t) {
  var {page,show} = await setup(t,true);
  var samples = Array.from({length:256},function (_,i) { return Math.sin(Math.PI*i/4); });
  await show({kind:'audio',samples:samples,rate:8000});
  assert.match(await page.locator('main small').innerText(), /Peak bin 1000 Hz/);
  var result = await page.locator('main canvas').evaluate(function (canvas) {
    var ctx = canvas.getContext('2d');
    function brightness(bin) {
      var colour = ctx.getImageData(100,238-bin*4,1,1).data;
      return colour[0]+colour[1]+colour[2];
    }
    var waveform = ctx.getImageData(0,0,canvas.width,100).data;
    return [waveform.some(function (v,i) { return i%4===3 && v>0; }),
      brightness(8)>brightness(4) && brightness(8)>brightness(12)];
  });
  assert.deepEqual(result,[true,true]);
});
