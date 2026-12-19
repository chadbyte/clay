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

test('GIS names are distinct and J2000 coordinates retain magnitude', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    (await import('/modules/engineering-space.js')).gis(root, {layers:['A', ' A '].map(function (name, i) {
      return {name:name, type:'points', points:[[i, i]]};
    })});
  });
  assert.equal(await page.getByRole('checkbox', {name:'Layer 2: A', exact:true}).count(), 1);
  await page.getByRole('checkbox', {name:'Layer 2: A', exact:true}).uncheck();
  var text = await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    var objects = [{name:'Sirius', ra:101, dec:-16, mag:-1.46}];
    (await import('/modules/engineering-space.js')).sky(root, {kind:'sky', frame:'J2000', epoch:'J2000', source:'Supplied', objects:objects});
    (await import('/modules/engineering-planets.js')).galactic(root, objects);
    return root.textContent;
  });
  assert.match(text, /Magnitude/);
  assert.match(text, /-1.46/);
});
