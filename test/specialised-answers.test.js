var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var fixture = require('./fixtures/a2ui-server.cjs');

test('specialised examples, local controls and malformed inputs', async function (t) {
  var server = await fixture.start(0);
  t.after(function () { server.server.close(); });
  var browser = await require('playwright').chromium.launch(process.env.CHROME_PATH ? { executablePath:process.env.CHROME_PATH } : {});
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(server.url);
  await page.waitForFunction(function () { return !!window.render; });
  var samples = fs.readFileSync('lib/bundled-skills/clay-renderers/specialised.md','utf8').match(/\{"kind":.+\}$/gm).map(JSON.parse);
  samples.push({kind:'audio',rate:8000,samples:Array(64).fill(0)});
  assert.equal(samples.length,10);
  var results = await page.evaluate(async function (items) {
    var api = await import('/modules/specialised-index.js');
    var body = document.querySelector('main');
    body.replaceChildren();
    var outputs = [];
    for (var sample of items) {
      var view = document.createElement('div');
      body.append(view);
      try { outputs.push(await api.render(view,JSON.stringify(sample))); }
      catch (error) { outputs.push(error.stack); }
    }
    return outputs;
  },samples);
  assert.deepEqual(results,['Changes','JSON explorer','Price and volume','Chess replay','Go replay','MIDI notes','MIDI notes','Tablature','MusicXML excerpt','Waveform and spectrogram']);
  await page.getByText('Next',{exact:true}).first().click();
  assert.match(await page.locator('main').innerText(),/1 \/ 3 · e4/);
  await page.getByText('Side by side',{exact:true}).click();
  assert.equal(await page.getByText('Inline',{exact:true}).count(),1);
  await page.getByPlaceholder('Find key or value').fill('absent');
  assert.equal(await page.getByText('No matches').count(),1);
  await page.evaluate(function () {
    window.contexts = [];
    window.AudioContext = class extends AudioContext {
      constructor() {
        super();
        window.contexts.push(this);
      }
    };
  });
  await page.getByText('Play',{exact:true}).first().click();
  await page.getByText('Stop',{exact:true}).first().click();
  assert.equal(await page.getByText('Stopped',{exact:true}).count(),1);
  await page.getByText('Play',{exact:true}).first().click();
  await page.getByText('Reset playback',{exact:true}).first().click();
  await page.getByText('Play',{exact:true}).first().click();
  await page.locator('main').evaluate(function (main) { main.replaceChildren(); });
  await page.waitForFunction(function () {
    return window.contexts.length === 3 && window.contexts.every(function (ctx) { return ctx.state === 'closed'; });
  },null,{timeout:1500});
  assert.equal(await page.evaluate(async function () {
    var api = await import('/modules/specialised-index.js');
    for (var bad of [{kind:'musicxml',xml:'<!DOCTYPE x>'},{kind:'audio',rate:8000,samples:[0]},
      {kind:'candles',rows:[['a',1,0,1,2,0]]},{kind:'midi',events:[[300,2,1]]},{kind:'midi',smf:'TVRoZAAAAAYAAAABAGBNVHJrAAAADACQPFBggDwAAP8v'},
      {kind:'sgf',sgf:'(;SZ[9];B[zz])'},{kind:'pgn',pgn:'1. e5'},
      {kind:'json',value:Array(1001).fill(0)},{kind:'diff',before:'\n'.repeat(501),after:''}]) {
      try { await api.render(document.createElement('div'),JSON.stringify(bad)); return false; }
      catch (error) {}
    }
    return true;
  }),true);
});

test('multipart MusicXML shares bar boundaries, chord onsets and trailing rests across voices', async function (t) {
  var server = await fixture.start(0);
  t.after(function () { server.server.close(); });
  var browser = await require('playwright').chromium.launch(process.env.CHROME_PATH ? { executablePath:process.env.CHROME_PATH } : {});
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(server.url);
  var xml = '<score-partwise><part-list><score-part id="A"><part-name>Keys</part-name></score-part></part-list>' +
    '<part id="A"><measure><attributes><divisions>1</divisions></attributes>' +
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>' +
    '<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration></note>' +
    '<backup><duration>1</duration></backup><forward><duration>1</duration></forward>' +
    '<note><pitch><step>G</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice></note></measure>' +
    '<measure><note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration></note></measure></part>' +
    '<part id="B"><measure><attributes><divisions>2</divisions></attributes>' +
    '<note><pitch><step>B</step><octave>3</octave></pitch><duration>6</duration></note></measure>' +
    '<measure><note><rest/><duration>4</duration></note></measure></part></score-partwise>';
  var result = await page.evaluate(async function (xml) {
    var api = await import('/modules/specialised-score.js');
    var root = document.createElement('div');
    var parsed = api.score(root,xml);
    var badInputs = [xml.replace('<backup><duration>1','<backup><duration>2'),
      xml.replace('<note><pitch>', '<note><chord/><pitch>'),
      xml.replace('<duration>1</duration></note><backup>', '<duration>2</duration></note><backup>'),
      xml.replace('<score-partwise>', '<score-partwise xmlns="http://www.w3.org/1999/xhtml">')];
    return {parsed:parsed, labels:Array.from(root.querySelectorAll('svg'),function (svg) { return svg.getAttribute('aria-label'); }),
      rejected:badInputs.every(function (bad) {
        try { api.score(root,bad); return false; } catch (error) { return true; }
      })};
  },xml);
  assert.deepEqual(result.parsed,{events:[[60,0,1],[64,0,1],[62,3,1],[55,1,1],[59,0,3]],beats:5});
  assert.deepEqual(result.labels,['Keys · Staff 1 · Voice 1','Keys · Staff 1 · Voice 2','Part 2 · Staff 1 · Voice 1']);
  assert.ok(result.rejected);
});

test('bounded diff and frequency workers return known groups and bins', async function (t) {
  var server = await fixture.start(0);
  t.after(function () { server.server.close(); });
  var browser = await require('playwright').chromium.launch(process.env.CHROME_PATH ? { executablePath:process.env.CHROME_PATH } : {});
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(server.url);
  var result = await page.evaluate(async function () {
    var run = (await import('/modules/answer-calculation.js')).runCalculation;
    var before = Array(499).fill('keep').concat('old').join('\n');
    var after = Array(499).fill('keep').concat('new').join('\n');
    var diff = await run('diff',{before:before,after:after});
    var samples = Array.from({length:12000},function (_,i) {
      return [0,1,0,-1][i%4];
    });
    var spectrum = await run('spectrum',{samples:samples,rate:8000});
    var denied = 0;
    for (var item of [['diff',{before:before+'\n',after:after}],
        ['spectrum',{samples:Array(48001).fill(0),rate:8000}],
        ['spectrum',{samples:[null].concat(samples.slice(1)),rate:8000}]]) {
      try { await run(item[0],item[1]); }
      catch (error) { denied++; }
    }
    return [diff.length,diff[0].same,diff[0].old.length,diff[1],spectrum.frequency,
      spectrum.powers.length,spectrum.powers.every(function (bins) {
        return bins.length === 33 && bins.indexOf(Math.max.apply(Math,bins)) === 16;
      }),denied];
  });
  assert.deepEqual(result,[2,true,499,{same:false,old:['old'],next:['new']},2000,160,true,3]);
});
