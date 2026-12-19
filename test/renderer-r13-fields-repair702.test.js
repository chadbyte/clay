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

function chart() {
  return {
    title:'Sales',mark:'point',
    data:{values:[{url:'East',transform:2,rendererVersion:7,color:'red',constructor:'id'}]},
    encoding:{x:{field:'url',type:'nominal',title:'Region'},y:{field:'transform',type:'quantitative'}}
  };
}

test('Vega-Lite catalogue closes configuration fields but keeps row keys and versioned history', async function () {
  var validate = await validator('vega-lite');
  var valid = chart();
  assert.deepEqual(validate(valid),valid);
  valid.$schema = 'https://vega.github.io/schema/vega-lite/v5.json';
  assert.deepEqual(validate({...valid,rendererVersion:1}),valid);
  assert.throws(function () { validate({...valid,rendererVersion:2}); });
  for (var path of [[],['data'],['encoding'],['encoding','x'],['encoding','y']]) {
    for (var key of ['color','transform','constructor','__proto__','rendererVersion','$schema']) {
      if (!path.length && (key === 'rendererVersion' || key === '$schema')) continue;
      var invalid = chart();
      var target = path.reduce(function (value,part) { return value[part]; },invalid);
      Object.defineProperty(target,key,{value:1,enumerable:true});
      assert.throws(function () { validate(invalid); },path.concat(key).join('.'));
    }
  }
  var grid = await validator('clay-grid');
  grid({title:'History',columns:['A'],rows:[[1]],extra:true});
});

test('legacy and versioned charts replay with arbitrary row names and optional $schema', async function (t) {
  var invalid = chart();
  invalid.encoding.color = {field:'color'};
  await replay(t,'vega-lite',{...chart(),$schema:'https://vega.github.io/schema/vega-lite/v5.json'},invalid);
});

test('published Vega-Lite schema closes options at each level and leaves records open', async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var schema = catalog.entries.find(function (item) { return item.id === 'vega-lite'; }).schema;
  var fields = schema.properties;
  assert.deepEqual(Object.keys(fields).sort(), ['$schema','data','encoding','mark','rendererVersion','title']);
  assert.deepEqual(schema.required, ['title','data','mark','encoding']);
  assert.deepEqual(fields.rendererVersion, {});
  for (var rule of [schema, fields.data, fields.encoding, fields.encoding.properties.x, fields.encoding.properties.y]) {
    assert.equal(rule.additionalProperties, false);
  }
  assert.notEqual(fields.data.properties.values.items.additionalProperties, false);
});
