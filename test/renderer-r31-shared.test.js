var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

function slider(id, path, min, max, steps) {
  var control = {id: id, component: 'Slider', label: id, min: min, max: max, value: {'@path': path}};
  if (steps !== undefined) control.steps = steps;
  return control;
}

test('shared slider semantics are checked before any model alignment', async function () {
  var align = (await import('../lib/a2ui/slider-ranges.mjs')).alignSliders;
  [[0, 3, 2], [0, 4, 3], [1, 3, 3]].forEach(function (other) {
    var surface = {dataModel: {o: {a: 1.2}, b: 1.2}, components: [
      slider('prior', '/b', 0, 3, 3),
      slider('one', '/o/a', 0, 3, 3),
      slider('two', '/o/a', other[0], other[1], other[2])
    ]};
    assert.throws(function () { align(surface); }, /shared slider/i);
    assert.deepEqual(surface.dataModel, {o: {a: 1.2}, b: 1.2});
  });
  var valid = {dataModel: {o: {values: [1.6]}}, components: [
    slider('one', '/o/values/0', 0, 3), slider('two', '/o/values/0', 0, 3, 3)
  ]};
  align(valid);
  assert.equal(valid.dataModel.o.values[0], 2);
  var continuous = {dataModel: {a: 0.1}, components: [
    slider('one', '/a', 0, 0.5), slider('two', '/a', 0, 0.5)
  ]};
  align(continuous);
  assert.equal(continuous.dataModel.a, 0.1);
});

test('compiled frame refuses conflicts and keeps equivalent shared controls synchronised', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {o: {a: 1}};
  surface.components = [
    {id: 'root', component: 'Column', children: ['one', 'two']},
    slider('one', '/o/a', 0, 3, 3), slider('two', '/o/a', 0, 3, 2)
  ];
  await page.evaluate(function (doc) { window.render(doc); }, doc);
  await page.getByText(/Interactive view unavailable/).waitFor();
  delete surface.components[1].steps;
  surface.components[2].steps = 3;
  await page.evaluate(function (doc) { window.render(doc); }, doc);
  var frame = page.frameLocator('iframe');
  var controls = frame.getByRole('slider');
  await controls.first().waitFor();
  await controls.first().press('ArrowRight');
  await page.waitForTimeout(100);
  assert.deepEqual(await controls.evaluateAll(function (inputs) {
    return inputs.map(function (input) { return input.value; });
  }), ['2', '2']);
  assert.deepEqual(await frame.locator('.a2ui-slider-value').allTextContents(), ['2', '2']);
});
