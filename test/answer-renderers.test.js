var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function setup(t) {
  var running = await fixture.start(0, { auth: true, mate: true });
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  page.setDefaultTimeout(5000);
  await page.goto(running.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(async function () {
    var markdown = await import('/modules/markdown.js');
    var bubbles = await import('/modules/chat-bubble-renderer.js');
    var store = (await import('/modules/store.js')).store;
    window.renderFence = function (language, source, kind, replay) {
      var row = document.createElement('div');
      row.className = kind || 'msg-assistant';
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-' + language;
      code.textContent = source;
      pre.appendChild(code); row.appendChild(pre);
      document.querySelector('main').replaceChildren(row);
      store.set({ replayingHistory: !!replay });
      markdown.renderMermaidBlocks(row);
      if (row.classList.contains('msg-assistant')) bubbles.addAssistantCopyHandler(row, source);
      return row;
    };
    window.finishReplay = function () {
      store.set({ replayingHistory: false });
      markdown.renderMermaidBlocks(document.querySelector('main'));
    };
  });
  return page;
}

test('answer registry preserves unknown source and dispatches once after replay', async function (t) {
  var page = await setup(t);
  var prompt = require('../lib/answer-renderer-prompt').prompt;
  var formats = [
    'clay-a2ui',
    'vega-lite',
    'clay-grid',
    'clay-svg',
    'clay-timeline',
    'dot',
    'ascii-art', 'ansi',
    'geojson',
    'clay-3d',
    'abc',
    'smiles',
  ];
  var registered = await page.evaluate(async function (names) {
    var registry = await import('/modules/answer-renderers.js');
    return names.filter(function (name) {
      var code = document.createElement('code');
      code.className = 'language-' + name;
      return registry.isRenderedCode(code);
    });
  }, formats);
  assert.deepEqual(registered, formats);
  formats.forEach(function (name) { assert.ok(prompt.split(/\s+/).includes(name), name); });
  var result = await page.evaluate(async function () {
    var registry = await import('/modules/answer-renderers.js');
    return ['mermaid', 'clay-sketch', 'salt', 'plantuml', 'puml', 'clay-a2ui', 'js', 'constructor'].map(function (name) {
      return registry.isRenderedCode(window.renderFence(name, 'source', null, true).querySelector('code'));
    });
  });
  assert.deepEqual(result, [true, true, true, true, true, true, false, false]);
  await page.evaluate(function () { window.renderFence('clay-a2ui', JSON.stringify(window.sample), null, true); });
  assert.equal(await page.locator('main iframe').count(), 0);
  await page.evaluate(function () { window.finishReplay(); window.finishReplay(); });
  await page.getByText('Explore locally', {exact:false}).waitFor();
  assert.equal(await page.locator('main iframe').count(), 1);
});

function chart() {
  return { title: 'Balance', data: { values: [{ day: 'Mon', amount: -3 }, { day: 'Tue', amount: 5 }] },
    mark: 'bar', encoding: { x: { field: 'day', type: 'nominal' }, y: { field: 'amount', type: 'quantitative' } } };
}
test('charts render signed inline values once and refuse remote or executable specifications', async function (t) {
  var page = await setup(t);
  await page.evaluate(function (spec) {
    window.renderFence('vega-lite', JSON.stringify(spec));
    window.finishReplay();
  }, chart());
  await page.locator('.answer-content svg').waitFor();
  assert.equal(await page.locator('.role-mark > *').count(), 2);
  assert.match(await page.locator('.role-mark').innerHTML(), /-3|−3/);
  await page.getByText('Expand', { exact: true }).click();
  assert.equal(await page.locator('dialog[open] svg').count(), 1);
  await page.keyboard.press('Escape');
  for (var invalid of [{ data: { url: '/private' } }, { transform: [{ calculate: '1' }] }, { mark: 'image' }]) {
    await page.evaluate(function (spec) { window.renderFence('vega-lite', JSON.stringify(spec)); }, Object.assign(chart(), invalid));
    await page.locator('pre[data-answer="unavailable"]').waitFor();
  }
  for (var kind of ['msg-user', 'msg-assistant tool-result']) {
    await page.evaluate(function (input) { window.renderFence('vega-lite', JSON.stringify(input.spec), input.kind); }, { spec: chart(), kind: kind });
    assert.equal(await page.locator('pre[data-answer]').count(), 0);
  }
});

test('grid filters, sorts numerically and exports visible data without active formulas', async function (t) {
  var page = await setup(t);
  await page.evaluate(function () {
    window.renderFence('clay-grid', JSON.stringify({ title: 'Items', columns: ['Label', 'Cost'],
      rows: [['=SUM(1,2)', 12], ['<b>Safe</b>', 2], ['Other', -2]] }));
  });
  await page.getByRole('button', { name: 'Cost' }).click();
  assert.deepEqual(await page.locator('tbody td:nth-child(2)').allTextContents(), ['-2', '2', '12']);
  assert.equal(await page.locator('td b').count(), 0);
  await page.getByRole('searchbox').fill('sum');
  await page.getByText('Columns', { exact: true }).click();
  await page.getByLabel('Cost', { exact: true }).uncheck();
  assert.equal(await page.locator('tbody td').count(), 1);
  var download = page.waitForEvent('download');
  await page.getByText('Download CSV').click();
  var csv = require('node:fs').readFileSync(await (await download).path(), 'utf8');
  assert.equal(csv, '"Label"\r\n"\'=SUM(1,2)"');
});

test('grid controls leave message copy idle and numeric strings sort with numbers', async function (t) {
  var page = await setup(t);
  await page.evaluate(function () {
    navigator.clipboard.writeText = async function () { window.copied = true; };
    window.renderFence('clay-grid', JSON.stringify({ title: 'Amounts', columns: ['Amount'],
      rows: [[-10], [-2], ['-5'], ['n/a'], ['1.25'], [1], ['2e1']] }));
  });
  await page.getByRole('searchbox').click();
  await page.getByText('Columns', { exact: true }).click();
  await page.getByText('Response source', { exact: true }).click();
  assert.equal(await page.locator('.copy-primed, .copy-done').count(), 0);
  assert.equal(await page.evaluate(function () { return !!window.copied; }), false);
  var heading = page.getByRole('button', { name: /Amount/ });
  var sorted = ['-10', '-5', '-2', '1', '1.25', '2e1', 'n/a'];
  await heading.click();
  assert.deepEqual(await page.locator('tbody td').allTextContents(), sorted);
  await heading.click();
  assert.deepEqual(await page.locator('tbody td').allTextContents(), sorted.reverse());
  await page.locator('.msg-assistant').evaluate(function (row) { row.click(); });
  assert.equal(await page.locator('.copy-primed').count(), 1);
});

test('static SVG is rebuilt from shapes only and ordinary svg examples stay as code', async function (t) {
  var page = await setup(t);
  var drawing = '<svg viewBox="0 0 100 80"><title>Orbit</title><circle cx="50" cy="40" r="20" fill="#145abc"/></svg>';
  await page.evaluate(function (svg) { window.renderFence('svg', svg); }, drawing);
  assert.equal(await page.locator('main pre').textContent(), drawing);
  await page.evaluate(function (svg) { window.renderFence('clay-svg', svg); }, drawing);
  await page.getByRole('img', { name: 'Orbit' }).waitFor();
  for (var bad of ['<image href="/leak"/>', '<script/>', '<g onload="bad()"/>', '<foreignObject/>', '<path fill="url(/leak)"/>', '<animate/>', '<style/>']) {
    await page.evaluate(function (part) { window.renderFence('clay-svg', '<svg viewBox="0 0 1 1">' + part + '</svg>'); }, bad);
    await page.locator('pre[data-answer="unavailable"]').waitFor();
    assert.equal(await page.locator('main svg').count(), 0);
  }
});

test('A2UI controls update a local view and cannot select executable content', async function (t) {
  var page = await setup(t);
  var doc = JSON.parse(JSON.stringify(fixture.sample));
  doc.view = { language: 'clay-grid', path: '/choice', cases: [
    { value: 'pilot', spec: { title: 'Teams', columns: ['Region'], rows: [['North']] } },
    { value: 'all', spec: { title: 'Teams', columns: ['Region'], rows: [['North'], ['South']] } }
  ] };
  await page.evaluate(function (value) { window.render(value); }, doc);
  await page.getByRole('cell', { name: 'North' }).waitFor();
  var requests = [];
  page.on('request', function (request) { requests.push(request.url()); });
  await page.frameLocator('iframe').getByText('Everyone', { exact: true }).click();
  await page.getByRole('cell', { name: 'South' }).waitFor();
  assert.deepEqual(requests, []);
  doc.view.language = 'html';
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  assert.throws(function () { validate(JSON.stringify(doc)); }, /bound view/);
});

test('timeline renders supplied data and rejects invalid input', async function (t) {
  var page = await setup(t);
  await page.evaluate(function (source) { window.renderFence('clay-timeline', source); }, "{\"title\":\"Field study\",\"events\":[{\"label\":\"Report\",\"start\":\"2026-05-25\"},{\"label\":\"Sampling\",\"start\":\"2026-05-01\",\"end\":\"2026-05-16\"}]}");
  await page.locator('.answer-timeline').waitFor();
  assert.equal(await page.locator('.answer-timeline strong').first().textContent(), 'Sampling');
  await page.evaluate(function (source) { window.renderFence('clay-timeline', source); }, "{\"title\":\"Test\",\"events\":[{\"label\":\"Bad date\",\"start\":\"2026-02-30\"}]}");
  await page.locator('pre[data-answer="unavailable"]').waitFor();
});

test('graphviz renders supplied data and rejects invalid input', async function (t) {
  var page = await setup(t);
  await page.evaluate(function (source) { window.renderFence('dot', source); }, "digraph Analysis { Sample -> \"Quality check\" -> Model; Sample -> Archive; }");
  await page.getByRole('img', { name: 'Analysis' }).waitFor();
  assert.ok(await page.locator('main canvas').evaluate(function (canvas) { return canvas.height > 100; }));
  await page.evaluate(function (source) { window.renderFence('dot', source); }, "digraph { A [image=\"https://example.org\"] }");
  await page.locator('pre[data-answer="unavailable"]').waitFor();
});

test('ansi renders supplied data and rejects invalid input', async function (t) {
  var page = await setup(t);
  await page.evaluate(function (source) { window.renderFence('ansi', source); }, "\\x1b[32mPASS\\x1b[0m  [####]  100%\n      +----+");
  var art = page.locator('.answer-content pre');
  await art.waitFor();
  assert.equal(await art.textContent(), 'PASS  [####]  100%\n      +----+');
  assert.equal(await art.locator('span').first().evaluate(function (el) { return el.style.color; }), 'rgb(85, 175, 103)');
  await page.evaluate(function (source) { window.renderFence('ansi', source); }, "\u001b]8;;https://example.org\u0007");
  await page.locator('pre[data-answer="unavailable"]').waitFor();
});

test('geojson renders supplied data and rejects invalid input', async function (t) {
  var page = await setup(t);
  await page.evaluate(function (source) { window.renderFence('geojson', source); }, "{\"type\":\"FeatureCollection\",\"features\":[{\"type\":\"Feature\",\"geometry\":{\"type\":\"LineString\",\"coordinates\":[[174.7,-36.8],[175,-37],[175.4,-36.95]]},\"properties\":{\"name\":\"Route\"}},{\"type\":\"Feature\",\"geometry\":{\"type\":\"Point\",\"coordinates\":[175,-37]},\"properties\":{\"name\":\"Station\"}}]}");
  await page.getByRole('img', { name: 'GeoJSON map' }).waitFor();
  assert.equal(await page.locator('main circle title').textContent(), 'Station');
  assert.equal(await page.locator('main path').count(), 1);
  await page.evaluate(function (source) { window.renderFence('geojson', source); }, "{\"type\":\"Point\",\"coordinates\":[200,20]}");
  await page.locator('pre[data-answer="unavailable"]').waitFor();
});

test('missing polygon values are distinct from zero and constant measurements', async function (t) {
  var page = await setup(t);
  for (var values of [[0, null, 100], [0, null, 0]]) {
    await page.evaluate(function (items) {
      window.renderFence('geojson', JSON.stringify({ type: 'FeatureCollection', features: items.map(function (value, i) {
        return { type: 'Feature', properties: { value: value }, geometry: { type: 'Polygon',
          coordinates: [[[i,0],[i+1,0],[i+1,1],[i,1],[i,0]]] } };
      }) }));
    }, values);
    await page.locator('.answer-content small').waitFor();
    var paths = page.locator('main path');
    assert.notEqual(await paths.nth(0).getAttribute('fill'), await paths.nth(1).getAttribute('fill'));
    assert.match(await paths.nth(0).textContent(), /· 0/);
    assert.match(await paths.nth(1).textContent(), /No data/);
    assert.match(await page.locator('.answer-content small').textContent(), /No data/);
  }
});

test('three renders supplied data and rejects invalid input', async function (t) {
  var page = await setup(t);
  await page.evaluate(function (source) { window.renderFence('clay-3d', source); }, "{\"title\":\"Spatial layout\",\"objects\":[{\"type\":\"box\",\"size\":[3,0.2,2]},{\"type\":\"cylinder\",\"position\":[-0.8,0.6,0],\"color\":\"#e59a52\"},{\"type\":\"sphere\",\"position\":[0.7,0.6,0],\"color\":\"#40a483\"}]}");
  var path = page.locator('main svg path').first();
  await path.waitFor();
  var before = await path.getAttribute('d');
  await page.getByRole('slider', { name: 'Rotate' }).press('ArrowRight');
  assert.notEqual(await path.getAttribute('d'), before);
  await page.getByText('Reset view').click();
  assert.equal(await path.getAttribute('d'), before);
  await page.getByRole('slider', { name: 'Rotate' }).click();
  assert.equal(await page.locator('.copy-primed').count(), 0);
  await page.evaluate(function (source) { window.renderFence('clay-3d', source); }, "{\"title\":\"Script\",\"objects\":[{\"type\":\"script\"}]}");
  await page.locator('pre[data-answer="unavailable"]').waitFor();
});

test('abc renders supplied data and rejects invalid input', async function (t) {
  var page = await setup(t);
  await page.evaluate(function (source) { window.renderFence('abc', source); }, "X:1\nT:Scale study\nM:4/4\nL:1/4\nK:C\nC D E F | G A B c | c B A G | F E D C |]");
  await page.getByRole('img', { name: 'Scale study' }).waitFor();
  assert.ok(await page.locator('main svg path').count() > 8);
  assert.doesNotMatch(await page.locator('main svg').getAttribute('viewBox'), /NaN/);
  await page.evaluate(function (source) { window.renderFence('abc', source); }, "X:1\n%%begintext\nK:C\nCDEF");
  await page.locator('pre[data-answer="unavailable"]').waitFor();
});

test('ABC counts visible, invisible and multimeasure rests towards the limit', async function (t) {
  var page = await setup(t);
  for (var rest of ['z', 'x', 'Z']) {
    await page.evaluate(function (value) { window.renderFence('abc', 'X:1\nK:C\n' + value); }, rest);
    await page.locator('.answer-content svg').waitFor();
    await page.evaluate(function (value) { window.renderFence('abc', 'X:1\nK:C\nC' + value.repeat(400)); }, rest);
    await page.locator('pre[data-answer="unavailable"]').waitFor();
  }
});

test('SMILES checks ring pairs across branches and permits reuse after closure', async function (t) {
  var page = await setup(t);
  for (var text of ['C1CC', 'CC(C1)C', 'C%12CC', 'C11', 'C1C1', 'C12CC12']) {
    await page.evaluate(function (value) { window.renderFence('smiles', value); }, text);
    await page.locator('pre[data-answer="unavailable"]').waitFor();
  }
  for (var valid of ['C1CC1C1CC1', 'C%12CC%12', 'C1C(CC1)C', '[13CH3]C']) {
    await page.evaluate(function (value) { window.renderFence('smiles', value); }, valid);
    await page.getByRole('img', { name: /Molecular structure/ }).waitFor();
  }
});

test('smiles renders supplied data and rejects invalid input', async function (t) {
  var page = await setup(t);
  await page.evaluate(function (source) { window.renderFence('smiles', source); }, "CC(=O)Oc1ccccc1C(=O)O");
  await page.getByRole('img', { name: /Molecular structure/ }).waitFor();
  assert.ok(await page.locator('main svg line, main svg path').count() > 6);
  await page.evaluate(function (source) { window.renderFence('smiles', source); }, "CC(=O");
  await page.locator('pre[data-answer="unavailable"]').waitFor();
});

test('source, clipboard, expansion, workbench and session changes preserve the answer contract', async function (t) {
  var page = await setup(t);
  var source = '{"title":"Items","columns":["Label","Cost"],"rows":[["alpha",27],["beta",14]]}';
  await page.evaluate(function (s) {
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async function (v) { window.copied = v; }}});
    var panels = document.createElement('div');
    panels.id = 'main-panels';
    document.body.append(panels);
    window.renderFence('clay-grid',s);
  },source);
  function click(name) { return page.getByRole('button',{name:name,exact:true}).click(); }
  var more = page.getByRole('button', { name: 'More actions' });
  await page.setViewportSize({width:360,height:680});
  await more.press('Enter');
  await page.getByRole('button', { name: 'Copy source' }).waitFor();
  await page.waitForFunction(function () {
    var menu = document.querySelector('.answer-sources');
    var box = menu.getBoundingClientRect();
    return menu.style.top && box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight;
  });
  await page.keyboard.press('Escape');
  assert.ok(await more.evaluate(function (el) { return el === document.activeElement; }));
  await more.click();
  await click('Copy source');
  assert.equal(await page.evaluate(function () { return window.copied; }),source);
  var download = page.waitForEvent('download');
  await click('Download source');
  var received = await download;
  assert.equal(received.suggestedFilename(),'table.json');
  assert.equal(require('node:fs').readFileSync(await received.path(),'utf8'),source);
  await click('Expand');
  var search = page.getByRole('searchbox');
  await search.fill('alpha');
  await click('Close');
  await page.locator('dialog').waitFor({state:'detached'});
  assert.equal(await search.inputValue(),'alpha');
  await page.setViewportSize({width:1280,height:800});
  await click('Open in workbench');
  var panel = page.locator('#answer-view-panel');
  await panel.getByRole('searchbox').waitFor();
  assert.equal(await panel.getByRole('searchbox').inputValue(),'');
  await page.evaluate(async function () {
    (await import('/modules/store.js')).store.set({activeSessionId:7654});
  });
  assert.equal(await panel.count(),0);
  await page.evaluate(function () { window.renderFence('clay-grid','x'.repeat(100001)); });
  await page.locator('pre[data-answer="unavailable"]').waitFor();
  assert.equal((await page.locator('main code').textContent()).length,100001);
});

test('extended plots render through the registry and reject unsupported computations', async function (t) {
  var page = await setup(t);
  var cases = [
    { kind: 'function', expression: 'x^2', min: -2, max: 2 },
    { kind: 'box', values: [['A', 1], ['A', 3], ['A', 4], ['A', 6]] },
    { kind: 'heatmap', values: [['A', 'B', 4]] },
    { kind: 'histogram', values: [1, 2, 3, 4] },
    { kind: 'interval', values: [['X', 2, 5]] },
    { kind: 'contour', values: [[1, 2], [2, 4]] },
    { kind: 'vector', values: [[0, 0, 1, 2]] },
    { kind: 'sankey', values: [['A', 'B', 3], ['A', 'C', 4]] },
    { kind: 'surface', values: [[1, 2], [2, 4]] },
    { kind: 'scatter3d', values: [[1, 2, 3], [4, 5, 6]] }
  ];
  for (var spec of cases) {
    await page.evaluate(function (input) { window.renderFence('clay-plot', JSON.stringify(input)); }, Object.assign({ title: 'Data' }, spec));
    await page.locator('.answer-content svg, pre[data-answer="unavailable"]').first().waitFor();
    assert.ok(await page.locator('.answer-content svg').count(), spec.kind);
    assert.doesNotMatch(await page.locator('.answer-content').innerHTML(), /NaN|Infinity/);
  }
  for (var bad of [{kind:'histogram',values:[1],url:'https://example.invalid'},
    {kind:'box',values:[['A',1,2]]}, {kind:'heatmap',values:[['X','Y',2,3]]},
    {kind:'function',expression:'fetch(x)',min:0,max:1}, {kind:'surface',values:[[0,1],[1]]},
    {kind:'sankey', values:[['A','B',1],['B','A',1]]}, {kind:'interval',values:[['X',2,1]]}]) {
    await page.evaluate(function (input) { window.renderFence('clay-plot', JSON.stringify(input)); }, Object.assign({ title: 'Data' }, bad));
    await page.locator('pre[data-answer="unavailable"]').waitFor();
  }
});

test('a choice switches multiple original views and rejects nested groups', async function (t) {
  var page = await setup(t);
  var doc = structuredClone(fixture.sample);
  doc.view = { language:'clay-group', path:'/choice', cases:['pilot','all'].map(function (choice, i) {
    return { value:choice, spec:{ views:[
      { language:'clay-plot', spec:{ title:choice, kind:'function', expression:'a*x', parameters:{a:i+1}, min:0, max:3 } },
      { language:'clay-equation', spec:{  expression:'a*3', variables:{a:i+1} } }
    ] } };
  }) };
  await page.evaluate(function (value) { window.render(value); }, doc);
  await page.locator('section[aria-label="pilot"] svg').waitFor();
  assert.equal(await page.locator('.answer-view').count(), 2);
  await page.frameLocator('iframe').getByText('Everyone', { exact: true }).click();
  await page.locator('section[aria-label="all"] svg').waitFor();
  assert.equal(await page.locator('.answer-view').count(), 2);
  assert.match(await page.locator('.answer-content').last().innerText(), /6/);
  doc.view.cases[0].spec.views[0].language = 'clay-group';
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  assert.throws(function () { validate(JSON.stringify(doc)); }, /bound view/);
});

test('a numeric control recalculates a function and result without permitting arbitrary paths', async function (t) {
  var page = await setup(t);
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = { a:2 };
  surface.components = [{ id:'root', component:'Slider', label:'Coefficient', min:-5, max:5, steps:10, value:{ '@path':'/a' } }];
  var example = require('node:fs').readFileSync('lib/bundled-skills/clay-a2ui/SKILL.md','utf8').match(/^    (\{"path":"\/a".*)$/m)[1];
  doc.view = JSON.parse(example);
  await page.evaluate(function (value) { window.render(value); }, doc);
  await page.locator('.answer-content output').waitFor();
  assert.match(await page.locator('.answer-content output').innerText(), /18/);
  await page.frameLocator('iframe').getByRole('slider').first().press('ArrowRight');
  await page.waitForFunction(function () { return document.querySelector('.answer-content output')?.textContent.endsWith('27'); });
  assert.equal(await page.locator('.answer-content svg').count(),1);
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  doc.view.parameter = 'constructor';
  assert.throws(function () { validate(JSON.stringify(doc)); }, /parameter/);
});

test('multiple sliders update dependent previews and preserve independent controls', async function (t) {
  var page = await setup(t);
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = { a:2, b:1 };
  surface.components = [{ id:'root', component:'Column', children:['a','b'] }].concat(['a','b'].map(function (key) {
    return { id:key, component:'Slider', label:key, min:-5, max:5, steps:10, value:{ '@path':'/'+key } };
  }));
  doc.view = { language:'clay-group', inputs:[{parameter:'a',path:'/a'},{parameter:'b',path:'/b'}],
    spec:{views:['a','a+b'].map(function (expression) {
      return {language:'clay-equation', spec:{expression:expression}};
    })} };
  await page.evaluate(function (data) { window.render(data); }, doc);
  await page.locator('.answer-content output').nth(1).waitFor();
  var first = await page.locator('.answer-content output').first().elementHandle();
  await page.frameLocator('iframe').getByRole('slider').nth(1).press('ArrowRight');
  await page.waitForFunction(function () { return document.querySelectorAll('.answer-content output')[1]?.textContent === 'a+b = 4'; });
  assert.equal(await first.evaluate(function (el) { return el.isConnected; }),true);
  var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
  doc.view.inputs[1].parameter = 'a';
  assert.throws(function () { validate(JSON.stringify(doc)); }, /parameter/);
});
