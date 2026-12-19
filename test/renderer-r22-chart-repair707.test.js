var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function open(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

async function render(page, spec, linked) {
  return page.evaluate(async function (args) {
    var root = document.querySelector('main');
    root.replaceChildren();
    root.selectItem = args.linked ? function (index) { window.selected = index; } : undefined;
    var api = args.spec.kind ? await import('/modules/answer-plot.js') : await import('/modules/answer-chart.js');
    await api.render(root, JSON.stringify(args.spec));
    return Array.from(root.querySelectorAll('.role-mark > [aria-label]'), function (el) {
      return el.getAttribute('aria-label');
    });
  }, {spec: spec, linked: linked});
}

function chart(mark, a, b) {
  return { title: 'Amounts', mark: mark, data: {values: [{x:'A',y:a}, {x:'B',y:b}]},
    encoding: { x: {field:'x',type:'nominal'}, y: {field:'y',type:'quantitative',title:'Amount'} } };
}

test('axis descriptions include the actual domain even below fixed decimal precision', async function (t) {
  var page = await open(t);
  await render(page, chart('bar', 0, 1e-30));
  var axis = page.locator('.role-axis[aria-label^="Y-axis"]');
  assert.match(await axis.getAttribute('aria-label'), /Amount.*from 0 to 1e-30/);
  await render(page, {kind:'function',title:'Small',expression:'x',min:0,max:1e-30});
  var axes = await page.locator('.role-axis[aria-label]').evaluateAll(function (els) {
    return els.map(function (el) { return el.getAttribute('aria-label'); });
  });
  assert.equal(axes.length, 2);
  axes.forEach(function (name) { assert.match(name, /from 0 to 1e-30/); });
});

test('heatmap labels and legend descriptions distinguish tiny values and offsets', async function (t) {
  var page = await open(t);
  for (var pair of [[1e-30,2e-30],[999999999,999999999.001],[1e-310,2e-310]]) {
    var marks = await render(page, {kind:'heatmap',title:'Heat',values:[['A','B',pair[0]],['B','C',pair[1]]]});
    var legend = page.locator('.role-legend[aria-label]');
    var labels = await legend.locator('.role-legend-label text').allTextContents();
    assert.ok(labels.length >= 2, JSON.stringify(labels));
    assert.equal(new Set(labels).size, labels.length, JSON.stringify(labels));
    var fills = await page.locator('.role-mark > *').evaluateAll(function (nodes) {
      return nodes.map(function (node) { return node.getAttribute('fill'); });
    });
    assert.ok(fills.every(Boolean) && new Set(fills).size === 2, JSON.stringify(fills));
    var name = (await legend.getAttribute('aria-label')).replace(/,/g, '');
    var readings = labels.map(function (label) { return Number(label.replace(/,/g, '').replace('−', '-')); });
    pair.forEach(function (value, i) {
      assert.ok(readings.includes(value), JSON.stringify(labels));
      assert.ok(name.includes(String(value)), name);
      assert.ok(marks[i].endsWith('value: ' + value), marks[i]);
    });
  }
});

test('standalone and selectable marks retain small differences through keyboard selection', async function (t) {
  var page = await open(t);
  var session = await page.context().newCDPSession(page);
  var values = [100000000.00001,100000000.00002];
  for (var mark of ['bar','point','line','area']) {
    var spec = chart(mark,values[0],values[1]);
    var names = await render(page,spec);
    assert.ok(names[0].includes('Amount: ' + values[0]), names[0]);
    if (mark === 'line' || mark === 'area') continue;
    await render(page,spec,true);
    var tree = await session.send('Accessibility.getFullAXTree');
    values.forEach(function (value,i) {
      var control = tree.nodes.find(function (item) { return item.name?.value === 'Select ' + 'AB'[i]; });
      assert.ok(control.description.value.includes('Amount: ' + value), control.description.value);
    });
    await page.getByRole('button',{name:'Select B',exact:true}).press('Enter');
    assert.equal(await page.evaluate(function () { return window.selected; }),1);
  }
});

test('interval bounds keep the low and high readings separate', async function (t) {
  var page = await open(t);
  var names = await render(page, {kind:'interval',title:'Range',values:[['A',100000000.00001,100000000.00002]]});
  assert.deepEqual(names, ['x: A; y: 100000000.00001; high: 100000000.00002']);
});

test('histogram bin boundaries are distinct in mark readings', async function (t) {
  var page = await open(t);
  var labels = await render(page,{kind:'histogram',title:'Bins',values:[999999999,999999999.001]});
  assert.match(labels[0], /999999999 – 999999999\.0002; Count of Records: 1/);
});

test('box statistics use a meaningful field and preserve the median', async function (t) {
  var page = await open(t);
  var labels = await render(page,{kind:'box',title:'Boxes',values:[['A',999999999],['A',999999999.001]]});
  assert.doesNotMatch(labels.join(' '), /null/);
  assert.match(labels.join(' '), /Median of value: 999999999\.0005/);
});
