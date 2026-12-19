var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');
test('same-name MusicXML parts remain distinct in scores, notes and rests', async function (t) {
  var view = await setup(t);
  var result = await view.page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    var names = ['Violin',' Violin ','Part 1: Violin'];
    var xml = '<score-partwise><part-list>' + names.map(function (name,i) {
      return '<score-part id="P'+i+'"><part-name>'+name+'</part-name></score-part>';
    }).join('') + '</part-list>' + names.map(function (_,i) {
      return '<part id="P'+i+'"><measure><attributes><divisions>1</divisions></attributes>' +
        '<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>' +
        '<note><rest/><duration>1</duration></note></measure></part>';
    }).join('') + '</score-partwise>';
    var notation = {pitches:new Map(),rests:[]};
    (await import('/modules/specialised-score.js')).score(root,xml,notation);
    var rendered = document.createElement('div');
    root.append(rendered);
    await (await import('/modules/specialised-music.js')).music(rendered,{kind:'musicxml',xml:xml});
    var timing = rendered.textContent;
    rendered.remove();
    return {timing:timing,labels:Array.from(root.querySelectorAll('svg'),function (svg) {return svg.getAttribute('aria-label');}),
      pitches:Array.from(notation.pitches.values()),rests:notation.rests};
  });
  assert.equal(new Set(result.labels).size,3);
  ['Part 1: Violin','Part 2: Violin','Part 3: Part 1: Violin'].forEach(function (name) {
    assert.ok(result.timing.replace(/\s+/g, ' ').includes(name), result.timing);
  });
  assert.equal(new Set(result.pitches).size,3);
  assert.equal(new Set(result.rests).size,3);
});
