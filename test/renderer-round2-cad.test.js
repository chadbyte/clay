var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('only a parameter binding can lock a CAD size control', async function (t) {
  var app = await fixture.start(0, {auth:true,mate:true});
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var state = await page.evaluate(async function () {
    var views = await import('/modules/answer-view.js');
    var renderers = await import('/modules/answer-renderers.js');
    var registry = await import('/modules/answer-registry/catalog.js');
    var part = {type:'box',size:[2,3,4],linkedAxes:[true,false,false]};
    var spec = {kind:'cad',title:'Box',parts:[part]};
    var entry = registry.answerCapabilities().find(function (e) { return e.id === 'clay-engineering'; });
    var standalone = await views.buildAnswerView(registry.languages.get(entry.id),JSON.stringify(spec),true);
    part.size[1] = {parameter:'a'};
    var bound = await renderers.boundView({language:entry.id,parameter:'a',spec:spec},5);
    function axes(el) {
      return Array.from(el.querySelectorAll('input[aria-label^="Part 1 "]')).slice(0,3).map(function (input) {
        return [input.value,input.disabled];
      });
    }
    return [axes(standalone),axes(bound[0].element)];
  });
  assert.deepEqual(state,[[['2',false],['3',false],['4',false]],[['2',false],['5',true],['4',false]]]);
});
