var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

async function mount(page, value) {
  await page.evaluate(async function (raw) {
    var doc = structuredClone(window.sample);
    doc.view = {language:'clay-specialised',path:'/choice',cases:[
      {value:'pilot',spec:{kind:'json',value:{id:1}}},
      {value:'all',spec:{kind:'json',value:'TOKEN'}}
    ]};
    var main = document.querySelector('main');
    main.innerHTML = '<div class="msg-assistant"><pre><code class="language-clay-a2ui"></code></pre></div>';
    main.querySelector('code').textContent = JSON.stringify(doc).replace('"TOKEN"',function () { return raw; });
    (await import('/modules/a2ui-chat.js')).renderA2uiBlocks(main);
  },value);
}

test('A2UI switches to the original numeric tokens and copies them exactly',async function(t){
  var {page}=await setup(t);
  await page.evaluate(function(){
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async function(text){window.copied=text;}}});
  });
  var raw='{"id":9007199254740993,"decimal":0.123456789123456789,"other":[-0,1e-32]}';
  await mount(page,raw);
  var view=page.locator('main .specialised-view');
  await view.getByText('id: 1',{exact:false}).waitFor();
  await page.frameLocator('iframe').getByText('Everyone',{exact:true}).click();
  await view.getByText('id: 9007199254740993',{exact:false}).waitFor();
  await view.getByText('Value',{exact:true}).first().click();
  assert.equal(await page.evaluate(function(){return window.copied;}),raw);
});

test('duplicate names including escaped aliases retain source in standalone and linked answers',async function(t){
  var {page,show}=await setup(t);
  var duplicate='[{"id":1,"\\u0069d":2}]';
  var source='{"kind":"json","value":'+duplicate+'}';
  await show(source,true);
  assert.equal(await page.locator('main pre code').textContent(),source);
  await mount(page,duplicate);
  assert.equal(await page.locator('main iframe').count(),0);
  assert.ok((await page.locator('main pre code').textContent()).includes(duplicate));
  await show({kind:'json',value:[{id:1},{id:2}]});
});

test('silent tab beats and the MIDI end of track determine the audible loop length',async function(t){
  var {page,show}=await setup(t);
  await page.evaluate(function(){
    window.AudioContext=class extends AudioContext {
      createBufferSource(){window.loopPlayer=super.createBufferSource();return window.loopPlayer;}
    };
  });
  var rest=[null,null,null,null];
  var track=[0,144,60,127,96,128,60,0,96,255,47,0];
  var smf=Buffer.from([77,84,104,100,0,0,0,6,0,0,0,1,0,96,77,84,114,107,0,0,0,track.length].concat(track)).toString('base64');
  for (var spec of [{kind:'tab',instrument:'bass',frets:[[0,null,null,null],rest]},{kind:'midi',smf:smf}]) {
    await show(spec);
    assert.match(await page.locator('main small').innerText(),/2 beats/);
    await page.getByLabel('Loop').check();
    await page.getByText('Play',{exact:true}).click();
    await page.getByText('Playing',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(function(){
      var samples=loopPlayer.buffer.getChannelData(0);
      return [loopPlayer.buffer.duration,samples.slice(0,16000).some(function(v){return v>.01;}),
        samples.slice(16000).every(function(v){return v===0;})];
    }),[1,true,true]);
    await page.getByText('Stop',{exact:true}).click();
  }
  await show({kind:'tab',instrument:'bass',frets:[rest,rest]});
  assert.match(await page.locator('main small').innerText(),/Rests · 2 beats/);
});

test('repeat bars expand synchronously and unsupported repeat patterns fall back',async function(t){
  var {page,show}=await setup(t);
  var forward='<barline location="left"><repeat direction="forward"/></barline>';
  var back='<barline location="right"><repeat direction="backward"/></barline>';
  function part(step,markers){
    return '<part><measure><attributes><divisions>1</divisions></attributes>'+(markers?forward:'')+
      '<note><pitch><step>'+step+'</step><octave>4</octave></pitch><duration>1</duration></note>'+
      (markers?back:'')+'</measure></part>';
  }
  var xml='<score-partwise>'+part('C',true)+part('E',false)+'</score-partwise>';
  await show({kind:'musicxml',xml:xml});
  assert.deepEqual(await page.evaluate(async function(source){
    return (await import('/modules/specialised-score.js')).score(document.createElement('div'),source).events;
  },xml),[[60,0,1],[60,1,1],[64,0,1],[64,1,1]]);
  await show({kind:'musicxml',xml:xml.replace('direction="backward"','direction="backward" times="3"')});
  assert.match(await page.locator('main small').innerText(),/3 beats/);
  for (var bad of [xml.replace(back,''),xml.replace(back,'<barline><ending number="1"/></barline>'+back),
    xml.replace('direction="backward"','direction="backward" times="99"')]) {
    await show({kind:'musicxml',xml:bad},true);
  }
});

test('main line fork buttons announce distinct moves and a single selection',async function(t){
  var {page,show}=await setup(t,true);
  await show({kind:'pgn',pgn:'1. e4 e5 (1... c5) 2. Nf3 (2. Nc3) Nc6'});
  var nav=page.getByRole('navigation',{name:'Move variations'});
  for (var label of ['Main line, move 3 Nf3','Main line, move 2 e5']) {
    var target=nav.getByRole('button',{name:label,exact:true});
    await target.press('Enter');
    assert.equal(await target.getAttribute('aria-pressed'),'true');
    assert.equal(await nav.getByRole('button',{pressed:true}).count(),1);
  }
});
