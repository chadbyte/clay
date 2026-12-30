var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function pageFor(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  page.setDefaultTimeout(7000);
  return page;
}

async function mount(page, min, max, steps, value, cases) {
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a: value};
  var slider = {id: 'root', component: 'Slider', label: 'A', min: min, max: max, value: {'@path': '/a'}};
  if (steps !== undefined) slider.steps = steps;
  surface.components = [slider];
  if (cases) doc.view = {path: '/a', language: 'clay-grid', cases: [min, max].map(function (n) {
    return {value: n, spec: {title: 'Value', columns: ['a'], rows: [[n]]}};
  })};
  await page.evaluate(function (doc) { window.render(doc); }, doc);
  var input = page.frameLocator('iframe').getByRole('slider');
  await input.waitFor();
  return input;
}

async function reading(page) {
  return Number(await page.frameLocator('iframe').locator('.a2ui-slider-value').textContent());
}

test('right and middle pointers do not mutate a precise continuous value', async function (t) {
  var page = await pageFor(t);
  var input = await mount(page, 0, 1.0000000000000002, undefined, 1);
  for (var button of ['right', 'middle']) {
    await input.click({button: button, position: {x: 40, y: 8}});
    assert.equal(await reading(page), 1);
  }
});

test('narrow explicit ranges support pointer endpoints and keyboard progress through distinct stops', async function (t) {
  var page = await pageFor(t);
  var max = 1.0000000000000002;
  var input = await mount(page, 1, max, 1, 1, true);
  await input.scrollIntoViewIfNeeded();
  var box = await input.boundingBox();
  await input.click({position: {x: box.width - 1, y: box.height / 2}});
  await page.getByRole('cell', {name: String(max), exact: true}).waitFor();
  assert.equal(await reading(page), max);
  // Keep a real primary drag, with fresh geometry and actionability checks
  // after the linked preview has changed the parent page layout.
  await input.scrollIntoViewIfNeeded();
  box = await input.boundingBox();
  await input.dragTo(input, {
    sourcePosition: {x: box.width - 1, y: box.height / 2},
    targetPosition: {x: 1, y: box.height / 2}
  });
  await page.getByRole('cell', {name: '1', exact: true}).waitFor();
  assert.equal(await reading(page), 1);
  input = await mount(page, 1, 1.000000000000001, 10, 1);
  var previous = 1;
  for (var i = 0; i < 4; i++) {
    await input.press('ArrowRight');
    var value = await reading(page);
    assert.ok(value > previous, 'each press must reach the next distinct stop');
    assert.equal(await input.getAttribute('aria-valuetext'), String(value));
    previous = value;
  }
  await input.press('End');
  assert.equal(await reading(page), 1.000000000000001);
  await input.press('ArrowLeft');
  assert.ok(await reading(page) < 1.000000000000001);
  await input.press('Home');
  assert.equal(await reading(page), 1);
  input = await mount(page, 1, max, undefined, 1);
  await input.press('ArrowRight');
  assert.equal(await reading(page), max);
  await input.press('ArrowLeft');
  assert.equal(await reading(page), 1);
});

test('foreign pointer IDs and cancelled gestures cannot publish an endpoint', async function (t) {
  var page = await pageFor(t);
  var input = await mount(page, 0, 1.0000000000000002, undefined, 1);
  await input.evaluate(function (input) {
    var options = {bubbles: true, pointerId: 41, isPrimary: true, button: 0, clientX: input.getBoundingClientRect().right};
    input.dispatchEvent(new PointerEvent('pointerdown', options));
    input.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, options, {pointerId: 42})));
  });
  assert.equal(await reading(page), 1);
  await input.evaluate(function (input) {
    var options = {bubbles: true, pointerId: 41, isPrimary: true, button: 0, clientX: input.getBoundingClientRect().right};
    input.dispatchEvent(new PointerEvent('pointercancel', options));
    input.dispatchEvent(new PointerEvent('pointerup', options));
  });
  assert.equal(await reading(page), 1);
  await input.press('End');
  assert.equal(await reading(page), 1.0000000000000002);
});
