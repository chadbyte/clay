var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('shared assistant bubbles hide streaming JSON and settle completed or interrupted views', async function () {
  var running = await fixture.start(0, {auth:true});
  var browser = await require('playwright').chromium.launch({headless:true});
  try {
    var page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(running.url);
    await page.getByText('Explore locally', {exact:false}).waitFor();
    await page.addScriptTag({url:'/vendor/markdown/marked.min.js'});
    await page.addScriptTag({url:'/vendor/markdown/purify.min.js'});
    await page.evaluate(async function () {
      window.hljs = {highlightElement:function(){}};
      window.bubbles = await import('/modules/chat-bubble-renderer.js');
      window.row = window.bubbles.createAssistantBubble({name:'Assistant'});
      document.getElementById('messages').replaceChildren(window.row);
    });
    var json = JSON.stringify(fixture.sample);
    async function render(text, done) {
      await page.evaluate(function (args) {
        if (args.done) window.bubbles.finalizeAssistantBubble(window.row,args.text,false);
        else window.bubbles.renderAssistantBubbleText(window.row,args.text,false);
      }, {text:text,done:done});
    }
    for (var length of [1, 30, json.length]) {
      await render('Before\n\n```clay-a2ui\n' + json.slice(0,length), false);
      assert.equal(await page.locator('.a2ui-pending').count(),1);
      assert.equal(await page.locator('pre').isVisible(),false);
      assert.equal(await page.locator('iframe').count(),0);
      assert.ok((await page.locator('#messages').innerText()).includes('Before'));
    }
    var complete = 'Before\n\n```clay-a2ui\n' + json + '\n```\n\nAfter';
    await render(complete,false);
    assert.ok((await page.locator('#messages').innerText()).includes('After'));
    await page.frameLocator('iframe').getByText('Start with one team.',{exact:false}).waitFor();
    await page.frameLocator('iframe').getByText('Everyone',{exact:true}).click();
    await page.evaluate(function(){window.originalFrame=document.querySelector('iframe');});
    var unfinished=complete+'\n\nMore prose\n\n```clay-a2ui\n'+json;
    await render(unfinished,false);
    assert.equal(await page.locator('iframe').count(),1);
    assert.equal(await page.locator('.a2ui-pending').count(),1);
    assert.equal(await page.evaluate(function(){return originalFrame===document.querySelector('iframe');}),true);
    assert.equal(await page.frameLocator('iframe').getByText('Release to everyone together.',{exact:false}).isVisible(),true);
    await render(unfinished+'\n```',true);
    await page.waitForFunction(function(){return document.querySelectorAll('iframe').length===2;});
    assert.equal(await page.evaluate(function(){return originalFrame===document.querySelector('iframe');}),true);
    assert.equal(await page.frameLocator('iframe').first().getByText('Release to everyone together.',{exact:false}).isVisible(),true);
    await render(complete,true);
    assert.equal(await page.locator('.a2ui-pending').count(),0);
    await page.getByText('Response source',{exact:true}).first().click();
    assert.equal(await page.locator('pre').isVisible(),true);
    await render('Before\n\n```clay-a2ui\n{"title":',true);
    assert.equal(await page.locator('.a2ui-pending').count(),0);
    await page.getByText('Interactive view incomplete or unavailable.',{exact:false}).waitFor();
    assert.equal(await page.locator('pre').isVisible(),false);
    await page.getByText('Response source',{exact:true}).first().click();
    assert.equal(await page.locator('pre').innerText(),'{"title":\n');
    await render('```json\n{"ordinary":true}\n```',false);
    assert.equal(await page.locator('pre').isVisible(),true);
    assert.equal(await page.locator('.a2ui-pending').count(),0);
    await page.evaluate(function (args) {
      window.bubbles.renderAssistantBubbleText(window.row,args.text,false,{readOnly:true});
    }, {text:complete});
    assert.equal(await page.locator('pre').isVisible(),true);
    assert.equal(await page.locator('.a2ui-pending').count(),0);
  } finally {await browser.close(); await new Promise(function(resolve){running.server.close(resolve);});}
});

test('closed streaming MIDI keeps its playing context through deltas and finalisation',async function () {
  var running=await fixture.start(0,{auth:true});
  var browser=await require('playwright').chromium.launch({headless:true});
  try {
    var page=await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(running.url);
    await page.getByText('Explore locally',{exact:false}).waitFor();
    await page.addScriptTag({url:'/vendor/markdown/marked.min.js'});
    await page.addScriptTag({url:'/vendor/markdown/purify.min.js'});
    await page.evaluate(async function(){
      window.contexts=[];
      window.AudioContext=class extends AudioContext {
        constructor(){super();contexts.push(this);}
      };
      window.hljs={highlightElement:function(){}};
      window.bubbles=await import('/modules/chat-bubble-renderer.js');
      window.row=bubbles.createAssistantBubble({name:'Assistant'});
      document.getElementById('messages').replaceChildren(row);
    });
    async function render(text,done){
      await page.evaluate(function(args){
        if(args.done) bubbles.finalizeAssistantBubble(row,args.text,false);
        else bubbles.renderAssistantBubbleText(row,args.text,false);
      },{text:text,done:done});
    }
    var fence='```clay-specialised\n'+JSON.stringify({kind:'midi',events:[[60,0,32]],bpm:120});
    var complete=fence+'\n```\n';
    await render(complete,false);
    await page.getByRole('button',{name:'Play',exact:true}).click();
    await page.waitForFunction(function(){return contexts.length===1 && contexts[0].state==='running';});
    await page.evaluate(function(){window.originalPlayer=document.querySelector('.answer-player');window.started=contexts[0].currentTime;});
    var next=complete+'\nAdditional explanation.\n\n'+fence;
    await render(next,false);
    assert.equal(await page.locator('.answer-player').count(),1);
    assert.equal(await page.evaluate(function(){return originalPlayer===document.querySelector('.answer-player');}),true);
    await page.waitForFunction(function(){return contexts[0].currentTime>started;});
    await render(next+'\n```',false);
    await page.waitForFunction(function(){return document.querySelectorAll('.answer-player').length===2;});
    await render(next+'\n```\nFinal explanation.',true);
    assert.deepEqual(await page.evaluate(function(){return [contexts.length,contexts[0].state,originalPlayer===document.querySelector('.answer-player')];}),[1,'running',true]);
    await page.getByRole('button',{name:'Stop',exact:true}).first().click();
    await page.waitForFunction(function(){return contexts[0].state==='closed';});
  } finally {await browser.close();await new Promise(function(resolve){running.server.close(resolve);});}
});
