var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function open(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(app.url);
  return page;
}

async function mount(page, values, steps) {
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a: values[0]};
  surface.components = [{id: 'root', component: 'Slider', label: 'A', min: values[0],
    max: values.at(-1), steps: steps, value: {'@path': '/a'}}];
  if (steps !== undefined) doc.view = {language: 'clay-grid', path: '/a', cases: values.map(function (value) {
    return {value: value, spec: {title: 'Reading', columns: ['a'], rows: [[value]]}};
  })};
  await page.evaluate(function (doc) { window.render(doc); }, doc);
  var slider = page.frameLocator('iframe').getByRole('slider');
  await slider.waitFor();
  if (steps !== undefined) await page.getByRole('cell', {name: String(values[0]), exact: true}).waitFor();
  await slider.scrollIntoViewIfNeeded();
  return slider;
}

test('narrow endpoints have different thumb images and exact linked accessible values', async function (t) {
  var page = await open(t);
  var max = 1.0000000000000002;
  var slider = await mount(page, [1, max], 1);
  await slider.press('Home');
  var home = await slider.screenshot();
  await slider.press('End');
  await page.getByRole('cell', {name: String(max), exact: true}).waitFor();
  var end = await slider.screenshot();
  assert.equal(home.equals(end), false, 'the physical thumb must travel between endpoints');
  assert.equal(await slider.inputValue(), '1');
  assert.equal(await slider.getAttribute('aria-valuetext'), String(max));
  assert.equal(await slider.getAttribute('aria-valuemin'), '1');
  assert.equal(await slider.getAttribute('aria-valuemax'), String(max));
  await slider.press('Home');
  assert.equal(await slider.inputValue(), '0');
  await page.getByRole('cell', {name: '1', exact: true}).waitFor();
});

test('narrow quarter-track clicks select interior stops with distinct thumb images', async function (t) {
  var page = await open(t);
  var values = [1, 1.0000000000000024, 1.000000000000005, 1.0000000000000075, 1.00000000000001];
  var slider = await mount(page, values, 4);
  var images = [];
  for (var i = 1; i <= 3; i++) {
    // Screenshots and linked previews can move the iframe. Locator clicks
    // recheck its hit target instead of using stale page coordinates.
    await slider.scrollIntoViewIfNeeded();
    var box = await slider.boundingBox();
    // Deliberately invalidate page coordinates, as delayed iframe layout can.
    // The relative quarter position must still hit the actual slider.
    await page.evaluate(function (offset) {
      var frame = document.querySelector('iframe');
      frame.style.transform = 'translateY(' + offset + 'px)';
      frame.getBoundingClientRect();
    }, i % 2 ? 80 : 0);
    await slider.click({position: {x: box.width * i / 4, y: box.height / 2}});
    await page.getByRole('cell', {name: String(values[i]), exact: true}).waitFor();
    assert.equal(await slider.getAttribute('aria-valuetext'), String(values[i]));
    assert.equal(Number(await slider.inputValue()), i / 4);
    images.push(await slider.screenshot());
  }
  assert.equal(images[0].equals(images[1]), false);
  assert.equal(images[1].equals(images[2]), false);
});

test('normalised continuous tracks preserve interiors while broad native tracks keep their domain', async function (t) {
  var page = await open(t);
  var slider = await mount(page, [1, 1.00000000000001]);
  var box = await slider.boundingBox();
  await slider.click({position: {x: box.width / 2, y: box.height / 2}});
  var value = Number(await slider.getAttribute('aria-valuetext'));
  assert.ok(value > 1 && value < 1.00000000000001);
  assert.ok(Number(await slider.inputValue()) > 0.4 && Number(await slider.inputValue()) < 0.6);
  slider = await mount(page, [0, 25, 50, 75, 100], 4);
  await slider.press('End');
  assert.equal(await slider.inputValue(), '100');
  await slider.press('Home');
  await slider.press('ArrowRight');
  await page.getByRole('cell', {name: '25', exact: true}).waitFor();
  assert.equal(await slider.inputValue(), '25');
});
