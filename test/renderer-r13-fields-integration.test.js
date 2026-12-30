var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function validator(language) {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === language; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  return function (spec) {
    return JSON.parse(api.validateSource(JSON.stringify(spec),entry.schema,entry.constraints,entry.version));
  };
}

async function replay(t, language, valid, invalid) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  for (var pass = 0; pass < 2; pass++) {
    await page.evaluate(async function (input) {
      var main = document.querySelector('main');
      main.className = 'msg-assistant';
      main.replaceChildren();
      input.specs.forEach(function (spec) {
        var pre = document.createElement('pre'), code = document.createElement('code');
        code.className = 'language-' + input.language;
        code.textContent = JSON.stringify(spec);
        pre.append(code);
        main.append(pre);
      });
      (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
    }, {language, specs:[valid, {...valid,rendererVersion:1}, invalid]});
    await page.waitForFunction(function () {
      return document.querySelectorAll('main .answer-content svg').length === 2 &&
        document.querySelectorAll('main pre[data-answer="unavailable"]').length === 1;
    }, null, {timeout:10000});
    assert.equal(await page.locator('main pre[data-answer="unavailable"] code').textContent(), JSON.stringify(invalid));
  }
}

var samples = {
  function:{expression:'a*x',min:0,max:1,parameters:{a:2}},
  histogram:{values:[1]},box:{values:[['A',1]]},interval:{values:[['A',1,2]]},
  heatmap:{values:[['A','B',1]]},vector:{values:[[0,0,1,2]]},
  sankey:{values:[['A','B',2]]},contour:{values:[[1,2],[3,4]]},
  surface:{values:[[1,2],[3,4]]},scatter3d:{values:[[0,1,2]]}
};

test('each plot catalogue variant admits only its own fields and the version envelope', async function () {
  var validate = await validator('clay-plot');
  for (var kind of Object.keys(samples)) {
    var valid = {kind,title:'Chart',...samples[kind]};
    assert.deepEqual(validate(valid),valid);
    assert.deepEqual(validate({...valid,rendererVersion:1}),valid);
    assert.throws(function () { validate({...valid,rendererVersion:2}); });
    var extra = kind === 'function' ? {values:[1]} : samples.function;
    for (var [key,value] of Object.entries({...extra,$schema:1,constructor:1,other:1})) {
      assert.throws(function () { validate({...valid,[key]:value}); },kind + '.' + key);
    }
  }
});

test('function plots replay with and without rendererVersion, retaining mixed input as source', async function (t) {
  var valid = {title:'Curve',kind:'function',...samples.function};
  await replay(t,'clay-plot',valid,{...valid,values:[1]});
});

test('published plot variants describe the allowed fields without changing required inputs', async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var schema = catalog.entries.find(function (item) { return item.id === 'clay-plot'; }).schema;
  assert.deepEqual(schema.required, ['title','kind']);
  assert.deepEqual(Object.keys(schema.variants).sort(), Object.keys(samples).sort());
  for (var [kind,rule] of Object.entries(schema.variants)) {
    assert.equal(rule.additionalProperties, false, kind);
    assert.equal(rule.keyPattern, undefined);
    assert.deepEqual(Object.keys(rule.properties).sort(), ['title','kind','rendererVersion'].concat(Object.keys(samples[kind])).sort());
    assert.deepEqual(rule.required, kind === 'function' ? ['expression','min','max'] : ['values']);
  }
});
