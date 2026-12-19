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

async function mount(page, values) {
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a: values[0]};
  surface.components = [{id: 'root', component: 'Slider', label: 'A', min: values[0],
    max: values.at(-1), steps: values.length - 1, value: {'@path': '/a'}}];
  doc.view = {language: 'clay-grid', path: '/a', cases: values.map(function (value) {
    return {value: value, spec: {title: 'Reading', columns: ['a'], rows: [[value]]}};
  })};
  await page.evaluate(function (doc) { window.render(doc); }, doc);
  var slider = page.frameLocator('iframe').getByRole('slider');
  await page.getByRole('cell', {name: String(values[0]), exact: true}).waitFor();
  await slider.scrollIntoViewIfNeeded();
  return slider;
}

async function reading(page, slider, value) {
  await page.getByRole('cell', {name: String(value), exact: true}).waitFor();
  var text = await slider.getAttribute('aria-valuetext');
  if (text === null) assert.equal(Number(await slider.inputValue()), value);
  else {
    assert.equal(text, String(value));
    assert.equal(await slider.getAttribute('aria-valuenow'), String(value));
  }
}

test('every narrow stop has a distinct native position, image and linked reading', async function (t) {
  var page = await open(t);
  var values = Array.from({length: 17}, function (_, i) {
    return Number(String(10000000000000000n + 25n * BigInt(i)) + 'e-16');
  });
  var slider = await mount(page, values);
  await slider.press('Home');
  var previous = await slider.screenshot();
  for (var i = 1; i < values.length; i++) {
    await slider.press('ArrowRight');
    await reading(page, slider, values[i]);
    assert.equal(Number(await slider.inputValue()), i / 16);
    var current = await slider.screenshot();
    assert.equal(previous.equals(current), false, 'thumb moves at stop ' + i);
    previous = current;
  }
  await slider.press('Home');
  await reading(page, slider, values[0]);
  await slider.press('End');
  await reading(page, slider, values[16]);
  // Native track travel excludes half a thumb at each edge. Click positions
  // comfortably inside each stop's catchment rather than at its boundary.
  // Locator clicks wait for iframe hit testing to settle after screenshots.
  for (var stop = 0; stop <= 16; stop++) {
    await slider.scrollIntoViewIfNeeded();
    var box = await slider.boundingBox();
    var inset = 8;
    await slider.click({position: {x: inset + (box.width - 2 * inset) * stop / 16, y: box.height / 2}});
    await reading(page, slider, values[stop]);
    assert.equal(Number(await slider.inputValue()), stop / 16);
  }
});

test('negative narrow domains and broad ranges preserve keyboard and pointer meaning', async function (t) {
  var page = await open(t);
  for (var values of [
    [-1.00000000000004, -1.00000000000003, -1.00000000000002, -1.00000000000001, -1],
    [0, 25, 50, 75, 100],
    [-100, -50, 0, 50, 100]
  ]) {
    var slider = await mount(page, values);
    await slider.press('End');
    await reading(page, slider, values[4]);
    await slider.press('Home');
    await slider.press('ArrowRight');
    await reading(page, slider, values[1]);
    await slider.scrollIntoViewIfNeeded();
    var box = await slider.boundingBox();
    await slider.click({position: {x: box.width / 2, y: box.height / 2}});
    await reading(page, slider, values[2]);
    if (values[4] === 100) assert.equal(Number(await slider.inputValue()), values[2]);
  }
});


test('Chrome accessibility descriptions retain exact model values on normalised and sanitised tracks', async function (t) {
  var page = await open(t);
  var precise = 1.0000000000000002;
  for (var values of [[1, precise], [0, precise]]) {
    var slider = await mount(page, values);
    var frame = page.frames().find(function (entry) { return entry.parentFrame(); });
    var cdp = await page.context().newCDPSession(frame);
    for (var key of ['End', 'Home', 'End']) {
      await slider.press(key);
      var expected = key === 'Home' ? values[0] : precise;
      await reading(page, slider, expected);
      var tree = await cdp.send('Accessibility.getFullAXTree');
      var accessible = tree.nodes.find(function (entry) { return entry.role?.value === 'slider'; });
      assert.ok(accessible, 'the slider is present in the frame accessibility tree');
      assert.equal(accessible.description?.value, 'Value: ' + expected);
      assert.equal(await slider.getAttribute('aria-description'), 'Value: ' + expected);
    }
    await cdp.detach();
  }
});
