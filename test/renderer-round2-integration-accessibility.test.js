var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  return page;
}

test('map layers and syntax trees expose distinct and complete names', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    (await import('/modules/answer-geojson.js')).render(root, JSON.stringify({type:'FeatureCollection', features:['Site A', 'Site  A'].map(function (layer, i) {
      return {type:'Feature', properties:{layer:layer}, geometry:{type:'Point', coordinates:[i, i]}};
    })}));
  });
  assert.equal(await page.getByRole('checkbox', {name:'Layer 2: Site A', exact:true}).count(), 1);
  await page.getByRole('checkbox', {name:'Layer 2: Site A', exact:true}).uncheck();
  assert.equal(await page.locator('[data-layer="Site  A"]').evaluate(function (el) { return el.style.display; }), 'none');
  var label = await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    await (await import('/modules/answer-graphviz.js')).render(root, JSON.stringify({kind:'syntax', title:'Sentence', nodes:[{id:'s', label:'S'}, {id:'n', label:'Noun'}], edges:[['s', 'n']]}));
    return {title:root.querySelector('canvas').getAttribute('aria-label'), description:root.querySelector('canvas').getAttribute('aria-description')};
  });
  assert.equal(label.title, 'Sentence');
  assert.match(label.description, /Noun/);
  assert.match(label.description, /1.*2/);
});
