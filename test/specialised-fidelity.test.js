var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

test('JSON search, leaf and whole-object copy preserve numeric tokens', async function (t) {
  var {page,show} = await setup(t);
  await page.evaluate(function () {
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async function (text) { window.copyResult=text; }}});
  });
  var value='{"id":9007199254740993,"values":[-0,0.123456789123456789,1e-20,"123"],"__proto__":true}';
  await show('{"rendererVersion":1,"kind":"json","value":'+value+'}');
  var view=page.locator('.specialised-view');
  await view.getByText('Value',{exact:true}).first().click();
  assert.equal(await page.evaluate(function(){return window.copyResult;}),value);
  await view.getByRole('searchbox').fill('9007199254740993');
  await view.locator('span').filter({hasText:'9007199254740993'}).getByText('Value').click();
  assert.equal(await page.evaluate(function(){return window.copyResult;}),'9007199254740993');
});

test('spectrum includes endpoints and transients between display columns', async function () {
  var spectrum=await import('../lib/public/modules/specialised-spectrum-data.js');
  for (var index of [0,69,11999]) {
    var samples=Array(12000).fill(0);
    samples[index]=1;
    assert.ok((await spectrum.compute({rate:8000,samples:samples})).peak>.4);
  }
});

test('full precision PCM fits for one second at both sample rate limits', async function (t) {
  var {page,show}=await setup(t);
  for (var rate of [8000,48000]) {
    var samples=Array.from({length:rate},function (_,i){return Math.sin(Math.PI*i/4);});
    await show({kind:'audio',rate:rate,samples:samples});
    assert.match(await page.locator('main small').innerText(),new RegExp('Peak bin '+rate/8+' Hz'));
  }
  await show({kind:'audio',rate:48000,samples:Array(48001).fill(0)},true);
  await show({kind:'json',value:'a'.repeat(100001)},true);
});

test('short MIDI loops use a single native repeating audio buffer',async function(t){
  var {page,show}=await setup(t);
  await page.evaluate(function(){
    window.AudioContext=class extends AudioContext {
      createBufferSource(){window.repeat=super.createBufferSource();return window.repeat;}
    };
  });
  await show({kind:'midi',events:[[69,0,1]],bpm:120});
  await page.getByLabel('End percentage').fill('10');
  await page.getByLabel('Loop').check();
  await page.getByText('Play',{exact:true}).click();
  await page.waitForFunction(function(){return window.repeat && repeat.context.currentTime>.3;});
  assert.deepEqual(await page.evaluate(function(){return [repeat.loop,repeat.buffer.duration,repeat.buffer.getChannelData(0).some(function(v){return v>.1;})];}),[true,.05,true]);
  await page.getByText('Stop',{exact:true}).click();
  await page.waitForFunction(function(){return repeat.context.state==='closed';});
});

test('MusicXML keeps written pitch and plays transposition, grace and ties across measures',async function(t){
  var {page,show}=await setup(t);
  var start='<score-partwise><part><measure><attributes><divisions>1</divisions><transpose><chromatic>-2</chromatic></transpose></attributes>';
  var pitch='<pitch><step>C</step><octave>4</octave></pitch><duration>1</duration>';
  var end='</measure></part></score-partwise>';
  var xml=start+'<note><grace/><pitch><step>D</step><octave>4</octave></pitch></note><note>'+pitch+
    '<tie type="start"/></note></measure><measure><note>'+pitch+'<notations><tied type="stop"/></notations></note>'+end;
  await show({kind:'musicxml',xml:xml});
  assert.deepEqual(await page.evaluate(async function(source){
    var api=await import('/modules/specialised-score.js');
    return api.score(document.createElement('div'),source);
  },xml),{beats:2,events:[[60,0,.125],[58,.125,1.875]]});
  await show({kind:'musicxml',xml:xml.replace('<tie type="start"/>','')},true);
  await show({kind:'musicxml',xml:start+'<note><rest/><duration>1</duration></note>'+end});
  assert.match(await page.locator('main small').innerText(),/Rests/);
  assert.equal(await page.locator('main svg').count(),1);
});
