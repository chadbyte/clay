var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

test('PCM loops the selected samples in one audio context until stopped or disposed',async function(t){
  var {page,show}=await setup(t);
  await page.evaluate(function(){
    window.contexts=[];
    window.AudioContext=class extends AudioContext {
      constructor(){super();window.contexts.push(this);}
      createBufferSource(){
        window.player=super.createBufferSource();
        window.meter=this.createAnalyser();
        window.player.connect(window.meter);
        return window.player;
      }
    };
  });
  await show({kind:'audio',rate:8000,samples:Array.from({length:8000},function(_,i){return [0,1,0,-1][i%4];})});
  assert.equal(await page.evaluate(function(){return contexts.length;}),0);
  assert.equal(await page.locator('.answer-player output').textContent(),'');
  assert.equal(await page.getByRole('button',{name:'Reset playback',exact:true}).getAttribute('title'),'Reset playback');
  await page.getByLabel('Start percentage').fill('25');
  await page.getByLabel('End percentage').fill('75');
  await page.getByLabel('Loop').check();
  await page.getByText('Play',{exact:true}).click();
  await page.getByText('Expand',{exact:true}).click();
  function signalActive(){
    var samples=new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(samples);
    return contexts[0].state==='running' && samples.some(function(value){return value>.9;});
  }
  await page.waitForFunction(signalActive);
  await page.getByText('Close',{exact:true}).click();
  await page.waitForFunction(function(){return contexts[0].currentTime>0.6;});
  await page.waitForFunction(signalActive);
  assert.deepEqual(await page.evaluate(function(){return [contexts.length,player.loop,player.loopStart,player.loopEnd];}),[1,true,.25,.75]);
  assert.deepEqual(await page.locator('.answer-trims label span').allTextContents(),['25%','75%']);
  assert.equal(await page.locator('.answer-progress progress').getAttribute('aria-label'),'Playback progress');
  await page.getByRole('button',{name:'Pause',exact:true}).click();
  await page.waitForFunction(function(){return contexts[0].state==='suspended';});
  var paused=await page.evaluate(function(){return contexts[0].currentTime;});
  await page.waitForTimeout(650);
  assert.equal(await page.evaluate(function(){return contexts[0].currentTime;}),paused);
  await page.getByRole('button',{name:'Resume',exact:true}).click();
  await page.waitForFunction(function(value){return contexts[0].currentTime>value;},paused);
  assert.equal(await page.evaluate(function(){return contexts.length;}),1);
  await page.getByText('Stop',{exact:true}).click();
  await page.waitForFunction(function(){return contexts[0].state==='closed';});
  await page.getByText('Play',{exact:true}).click();
  await page.waitForFunction(function(){return contexts[0].state==='closed' && contexts[1].state==='running';});
  for (var name of ['Reset playback','Reset']) {
    var count=await page.evaluate(function(){return contexts.length;});
    await page.getByRole('button',{name:name,exact:true}).click();
    await page.waitForFunction(function(){return contexts.every(function(c){return c.state==='closed';});});
    assert.equal(await page.getByLabel('Loop').isChecked(),false);
    assert.equal(await page.getByLabel('Start percentage').inputValue(),'0');
    assert.equal(await page.getByLabel('End percentage').inputValue(),'100');
    assert.equal(await page.evaluate(function(){return contexts.length;}),count);
    await page.getByLabel('Loop').check();
    await page.getByText('Play',{exact:true}).click();
    await page.waitForFunction(function(n){return contexts.length===n+1 && contexts[n].state==='running';},count);
  }
  await page.locator('main').evaluate(function(el){el.replaceChildren();});
  await page.waitForFunction(function(){return contexts.length===4 && contexts.every(function(c){return c.state==='closed';});});
});

test('pause preserves non-loop playback beyond its wall-clock duration',async function(t){
  var {page,show}=await setup(t);
  await page.evaluate(function(){
    window.contexts=[];
    window.AudioContext=class extends AudioContext {
      constructor(){super();contexts.push(this);}
    };
  });
  await show({kind:'midi',events:[[60,0,4]],bpm:120});
  await page.getByRole('button',{name:'Play',exact:true}).click();
  await page.waitForFunction(function(){return document.querySelector('.answer-progress progress').value>0;});
  await page.getByRole('button',{name:'Pause',exact:true}).click();
  await page.getByRole('button',{name:'Resume',exact:true}).waitFor();
  var value=await page.locator('progress').evaluate(function(el){return el.value;});
  await page.waitForTimeout(2200);
  assert.equal(await page.locator('progress').evaluate(function(el){return el.value;}),value);
  assert.equal(await page.evaluate(function(){return contexts[0].state;}),'suspended');
  await page.getByRole('button',{name:'Resume',exact:true}).click();
  await page.waitForFunction(function(){return contexts[0].state==='closed';});
  assert.equal(await page.evaluate(function(){return contexts.length;}),1);
  assert.equal(await page.getByRole('button',{name:'Pause',exact:true}).isDisabled(),true);
});
