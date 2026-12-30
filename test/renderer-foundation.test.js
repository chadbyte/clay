var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function pageFor(t) {
  var running = await fixture.start(0, { auth: true, mate: true });
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  page.setDefaultTimeout(6000);
  await page.goto(running.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(async function () {
    window.registry = await import('/modules/answer-renderers.js');
    window.show = function (sources) {
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      sources.forEach(function (source) {
        var pre = document.createElement('pre');
        var code = document.createElement('code');
        code.className = 'language-' + source[0];
        code.textContent = source[1];
        pre.appendChild(code);
        row.appendChild(pre);
      });
      document.querySelector('main').replaceChildren(row);
      registry.renderAnswerBlocks(row, function () { throw Error('Diagram unavailable'); });
    };
  });
  return page;
}

test('canonical discovery and client agree on every descriptor and isolated binding permission', async function (t) {
  var page = await pageFor(t);
  var result = await page.evaluate(async function () {
    var first = registry.answerCapabilities();
    first.find(function (e) { return e.id === "clay-grid"; }).schema.required.length = 0;
    return [registry.answerCapabilities(), (await import('/modules/answer-bindings.js')).boundLanguages];
  });
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  assert.deepEqual(result[0], catalog.entries);
  assert.deepEqual(result[0].filter(function (e) { return e.bound; }).map(function (e) { return e.id; }).sort(), result[1].sort());
  var names = new Set();
  for (var entry of catalog.entries) {
    for (var name of entry.languages) {
      assert.ok(!names.has(name));
      names.add(name);
    }
    assert.ok(entry.description && entry.schema.format && entry.version && entry.constraints.characters);
    assert.ok(entry.lifecycle.length && entry.actions.length && entry.capabilities.length);
    assert.equal(entry.fallback, 'source');
    assert.ok(catalog.topics.includes(entry.reference));
    assert.ok(!entry.load);
  }
  assert.ok(names.has('ascii-art') && names.has('plantuml') && names.has('mermaid'));
});

test('legacy and versioned previews coexist with failed diagrams, malformed and future sources', async function (t) {
  var page = await pageFor(t);
  var grid = { title:'Grid', columns:['a'], rows:[[5]] };
  var future = JSON.stringify(Object.assign({}, grid, {rendererVersion:2}));
  await page.evaluate(function (items) { show(items); }, [
    ['mermaid','graph TD; A-->B'], ['clay-grid', future], ['clay-grid','{'],
    ['clay-grid',JSON.stringify(grid)], ['clay-grid',JSON.stringify(Object.assign({}, grid, {rendererVersion:1}))],
    ['ascii','sample'], ['ascii','more'], ['ascii','limit']
  ]);
  await page.locator('.answer-view').nth(3).waitFor();
  assert.equal(await page.locator('table').count(), 2);
  assert.deepEqual(await page.locator('pre[data-answer="unavailable"]').allTextContents(),[future,'{']);
  assert.equal(await page.locator('pre.preview-unavailable').textContent(),'graph TD; A-->B');
  assert.equal(await page.locator('pre:not([data-answer]) > code.language-ascii').textContent(),'limit');
});

test('large valid and over-depth inputs use terminating module workers before loading the renderer', async function (t) {
  var page = await pageFor(t);
  await page.evaluate(function () {
    window.released = 0;
    var terminate = Worker.prototype.terminate;
    Worker.prototype.terminate = function () { released++; terminate.call(this); };
    var padding = ' '.repeat(18000);
    show([['clay-grid',padding + JSON.stringify({title:'Good',columns:['a'],rows:[[1]]})],
      ['vega-lite',padding + '{"kind":"json","value":' + '['.repeat(60) + '0' + ']'.repeat(60) + '}']]);
  });
  await page.locator('.answer-content table').waitFor();
  await page.locator('pre[data-answer="unavailable"]').waitFor();
  assert.equal(await page.evaluate(function () { return released; }), 2);
  assert.equal(await page.evaluate(function () {
    return performance.getEntriesByType('resource').some(function (e) { return e.name.endsWith('/answer-chart.js'); });
  }),false);
});

test('full window and reset keep one live preview and release replaced content', async function (t) {
  var page = await pageFor(t);
  await page.evaluate(function () {
    show([['ascii','hello']]);
  });
  var content = page.locator('.answer-content');
  await content.waitFor();
  var old = await content.elementHandle();
  await page.getByRole('button',{name:'Expand',exact:true}).click();
  await page.getByRole('button',{name:'Full screen'}).click();
  assert.equal(await page.locator('dialog').evaluate(function (el) { return el.offsetWidth === innerWidth; }),true);
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({ state:'detached' });
  assert.ok(await old.evaluate(function (el) { return el.isConnected && !el.previewController.signal.aborted; }));
  assert.equal(await page.locator('.answer-content + details').count(),1);
  for (var i = 0; i < 5; i++) {
    await page.getByRole('button',{name:'Reset',exact:true}).click();
    await page.waitForFunction(function (el) { return el.previewController.signal.aborted; },old);
    assert.equal(await content.count(),1);
    old = await content.elementHandle();
  }
  await page.evaluate(function () { show([]); });
  assert.ok(await old.evaluate(function (el) { return el.previewController.signal.aborted; }));
});

test('slow, oversized and concurrent jobs respect host budgets and release their slots', async function (t) {
  var page = await pageFor(t);
  var stats = await page.evaluate(async function () {
    var host = await import('/modules/answer-view.js');
    var config = registry.answerCapabilities().find(function (e) { return e.id === 'ansi'; });
    var active = 0, peak = 0, aborted = 0;
    config.load = async function () {
      return { render: async function (root, text, signal) {
        if (text === 'slow') return new Promise(function (resolve) {
          signal.addEventListener('abort', function () { aborted++; resolve('late'); });
        });
        if (text === 'large') root.append(document.createElement('span'),document.createElement('span'));
        active++;
        peak = Math.max(peak, active);
        await new Promise(function (resolve) { setTimeout(resolve, 10); });
        active--;
        return 'done';
      } };
    };
    config.constraints.milliseconds = 50;
    var timeout = await host.buildAnswerView(config,'slow').catch(function (e) { return e.message; });
    config.constraints.milliseconds = 1000;
    config.constraints.elements = 1;
    var size = await host.buildAnswerView(config,'large').catch(function (e) { return e.message; });
    var views = await Promise.all(Array.from({length:8},function () { return host.buildAnswerView(config,'small'); }));
    return [timeout,size,aborted,peak,views.length];
  });
  assert.deepEqual(stats,['Preview timed out','Preview too large',1,3,8]);
});

test('a late import cannot replace source after the active session changes', async function (t) {
  var page = await pageFor(t);
  await page.evaluate(async function () {
    var store = (await import('/modules/store.js')).store;
    store.set({activeSessionId:1});
    show([['ascii','first session']]);
    store.set({activeSessionId:2});
  });
  await page.locator('pre:not([data-answer])').waitFor();
  assert.equal(await page.locator('.answer-view').count(),0);
  assert.equal(await page.locator('main pre').textContent(),'first session');
});

test('long history restores beyond the admission queue and avoids duplicate enhancements', async function (t) {
  var page = await pageFor(t);
  await page.evaluate(function () {
    var main = document.querySelector('main');
    main.replaceChildren();
    for (var i = 0; i < 64; i++) {
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-ascii';
      code.textContent = 'Saved ' + i;
      pre.append(code);
      row.append(pre);
      main.append(row);
    }
    registry.renderAnswerBlocks(main);
    registry.renderAnswerBlocks(main);
  });
  await page.waitForFunction(function () { return document.querySelectorAll('.answer-view').length === 64; });
  assert.equal(await page.locator('pre[data-answer="unavailable"]').count(),0);
  assert.equal(await page.locator('.answer-content').last().textContent(),'Saved 63');
});

function calculatePreview() {
  show([['dot','digraph { A -> B }'],['ascii','sibling']]);
}

for (var scenario of ['timeout','removal']) testBusyWorker(scenario);

function testBusyWorker(scenario) {
  test('a busy calculation leaves input responsive and terminates on ' + scenario, async function (t) {
    var page = await pageFor(t);
    await page.evaluate(function () {
      var terminate = Worker.prototype.terminate;
      window.stopped = 0;
      Worker.prototype.terminate = function () {
        window.stopped++;
        return terminate.call(this);
      };
      document.body.appendChild(document.createElement('input')).id = 'chat-probe';
    });
    await page.route('**/modules/answer-registry/compute-worker.js',function (route) {
      return route.fulfill({contentType:'text/javascript',body:
        'self.onmessage = function () { console.log("busy worker"); var end = performance.now()+20000; while(performance.now()<end){} };'});
    },{times:1});
    var busy = page.waitForEvent('console',{predicate:function (msg) { return msg.text() === 'busy worker'; }});
    await page.evaluate(calculatePreview);
    await busy;
    await page.locator('#chat-probe').fill('still responsive');
    assert.equal(await page.locator('#chat-probe').inputValue(),'still responsive');
    assert.equal(await page.locator('.answer-content').textContent(),'sibling');
    assert.equal(await page.evaluate(function () { return window.stopped; }),0);
    if (scenario === 'removal') {
      await page.evaluate(function () { show([]); });
      await page.waitForFunction(function () { return window.stopped === 1; },null,{timeout:2000});
      assert.equal(await page.locator('main').textContent(),'');
    } else {
      await page.locator('pre[data-answer="unavailable"]').waitFor({timeout:14000});
      assert.equal(await page.evaluate(function () { return window.stopped; }),1);
      assert.match(await page.locator('pre[data-answer="unavailable"]').textContent(),/digraph/);
    }
    await page.evaluate(calculatePreview);
    await page.locator('.answer-content canvas').waitFor();
    assert.equal(await page.evaluate(function () { return window.stopped; }),2);
  });
}

test('live data and element limits reject excess previews and recover after release', async function (t) {
  var page = await pageFor(t);
  await page.evaluate(async function () {
    var limits = (await import('/modules/answer-registry/catalog.js')).hostLimits;
    var reserve = (await import('/modules/answer-registry/resources.js')).reserve;
    window.dataOwner = new AbortController();
    window.domOwner = new AbortController();
    reserve(dataOwner.signal,limits.liveBytes-1024,0);
    reserve(domOwner.signal,0,limits.liveElements);
  });
  await page.evaluate(calculatePreview);
  await page.waitForFunction(function () { return document.querySelectorAll('pre[data-answer="unavailable"]').length === 2; });
  await page.evaluate(function () { domOwner.abort(); });
  await page.evaluate(calculatePreview);
  await page.locator('pre[data-answer="unavailable"]').waitFor();
  assert.equal(await page.locator('.answer-content').textContent(),'sibling');
  await page.evaluate(function () { dataOwner.abort(); });
  await page.evaluate(calculatePreview);
  await page.locator('.answer-content canvas').waitFor();
});

test('worker failure and oversized results preserve source', async function (t) {
  var page = await pageFor(t);
  await page.route('**/modules/answer-layout-data.js',function (route) {
    return route.fulfill({contentType:'text/javascript',body:'export function position() { return "x".repeat(524289); }'});
  },{times:1});
  await page.evaluate(calculatePreview);
  await page.locator('pre[data-answer="unavailable"]').waitFor();
  await page.evaluate(function () {
    window.realWorker = window.Worker;
    window.Worker = function () { throw Error('Worker unavailable'); };
    show([['dot','digraph { A -> B }'],['dot',' '.repeat(17000) + 'digraph { A -> B }']]);
  });
  await page.waitForFunction(function () { return document.querySelectorAll('pre[data-answer="unavailable"]').length === 2; });
  await page.evaluate(function () { window.Worker = realWorker; });
  await page.evaluate(calculatePreview);
  await page.locator('.answer-content canvas').waitFor();
});

test('graph bitmap reservations survive expansion and are freed with the preview', async function (t) {
  var page = await pageFor(t);
  await page.evaluate(function () { show([['dot','digraph Demo { A -> B; B -> C; }']]); });
  var canvas = page.locator('.answer-content canvas');
  await canvas.waitFor();
  await page.evaluate(async function () {
    var limits = (await import('/modules/answer-registry/catalog.js')).hostLimits;
    var reserve = (await import('/modules/answer-registry/resources.js')).reserve;
    var graph = document.querySelector('.answer-content canvas');
    var size = graph.width * graph.height * 4;
    if (size < 1) throw Error('Empty bitmap');
    window.canReserve = function () {
      var guard = new AbortController();
      try {
        reserve(guard.signal,limits.liveBytes-size+1,0);
        return true;
      } catch (error) { return false; }
      finally { guard.abort(); }
    };
  });
  await page.getByRole('button',{name:'Expand',exact:true}).click();
  assert.equal(await page.evaluate(function () { return canReserve(); }),false);
  await page.evaluate(function () { show([]); });
  await page.waitForFunction(function () { return canReserve(); });
});

test('live preview limits follow insert, resize, shrink, reparent, fallback and reset', async function (t) {
  var page = await pageFor(t);
  await page.evaluate(async function () {
    var host = await import('/modules/answer-view.js');
    var reserve = (await import('/modules/answer-registry/resources.js')).reserve;
    var limits = (await import('/modules/answer-registry/catalog.js')).hostLimits;
    var config = registry.answerCapabilities().find(function (item) { return item.id === 'ansi'; });
    config.constraints.elements = 3;
    config.load = async function () {
      return {render:function (root) {
        var canvas = document.createElement('canvas');
        canvas.width = canvas.height = 10;
        root.append(canvas);
        return 'Test image';
      }};
    };
    window.probe = function (pixels, elements) {
      var controller = new AbortController();
      try {
        reserve(controller.signal,limits.liveBytes - 2*window.source.length - pixels*4,limits.liveElements-elements);
        return true;
      } catch (error) { return false; }
      finally { controller.abort(); }
    };
    window.source = '<script>untrusted</script>';
    var view = await host.buildAnswerView(config,window.source,true);
    document.querySelector('main').replaceChildren(view);
    window.first = view.querySelector('.answer-content');
  });
  async function capacity(pixels, count) {
    assert.deepEqual(await page.evaluate(function (args) {
      var p = args[0], n = args[1];
      return [probe(p,n),probe(p-1,n),probe(p,n-1)];
    },[pixels,count]),[true,false,false]);
  }
  await capacity(100,1);
  await page.evaluate(function () {
    first.querySelector('canvas').width = 20;
    first.append(document.createElement('span'),document.createElement('span'));
  });
  await capacity(200,3);
  await page.evaluate(function () {
    first.querySelector('canvas').width = 5;
    first.lastChild.remove();
    first.append(first.firstChild);
  });
  await capacity(50,2);
  await page.getByRole('button',{name:'Expand',exact:true}).click();
  await page.evaluate(function () { first.append(document.createElement('b'),document.createElement('b')); });
  var fallback = page.locator('dialog .answer-content pre');
  assert.equal(await fallback.textContent(),'<script>untrusted</script>');
  assert.equal(await page.locator('dialog script').count(),0);
  assert.equal(await page.evaluate(function () { return first.previewController.signal.aborted; }),true);
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.locator('dialog').waitFor({state:'detached'});
  await page.getByRole('button',{name:'Reset',exact:true}).click();
  await page.locator('.answer-content canvas').waitFor();
  await capacity(100,1);
  await page.evaluate(async function () {
    var reserve = (await import('/modules/answer-registry/resources.js')).reserve;
    var limits = (await import('/modules/answer-registry/catalog.js')).hostLimits;
    window.guard = new AbortController();
    reserve(guard.signal,limits.liveBytes-1024,0);
    document.querySelector('.answer-content canvas').width = 50;
  });
  assert.equal(await page.locator('.answer-content pre').textContent(),'<script>untrusted</script>');
  await page.evaluate(function () { guard.abort(); });
  await page.getByRole('button',{name:'Reset',exact:true}).click();
  await page.locator('.answer-content canvas').waitFor();
  await capacity(100,1);
});

test('tracked drawing roots and private frame contents stay within the host limit', async function (t) {
  var page = await pageFor(t);
  await page.evaluate(async function () {
    var host = await import('/modules/answer-view.js');
    var config = registry.answerCapabilities().find(function (item) { return item.id === 'ansi'; });
    config.constraints.elements = 8;
    config.load = async function () {
      return {render:function (root) {
        var shadow = document.createElement('div'), frame = document.createElement('iframe');
        shadow.dataset.previewShadow = '';
        shadow.attachShadow({mode:'open'}).append(document.createElement('span'));
        frame.clayModel = {};
        root.append(shadow,frame);
        return 'Nested drawing';
      }};
    };
    document.querySelector('main').replaceChildren(await host.buildAnswerView(config,'nested source',true));
    window.nested = document.querySelector('main iframe').contentDocument;
    nested.body.append('retained');
  });
  await page.getByRole('button',{name:'Expand',exact:true}).click();
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.locator('dialog').waitFor({state:'detached'});
  await page.evaluate(function () {
    var doc = document.querySelector('main iframe').contentDocument;
    if (Element.prototype.moveBefore && doc.body.textContent !== 'retained') throw Error('Frame reloaded');
    doc.body.append(doc.createElement('span'),doc.createElement('span'));
  });
  assert.equal(await page.locator('main iframe').count(),1);
  await page.evaluate(function () { document.querySelector('[data-preview-shadow]').shadowRoot.append(document.createElement('b')); });
  assert.equal(await page.locator('.answer-content pre').textContent(),'nested source');
});

test('discovered field rules reject invalid nested data before renderer loading', async function () {
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var examples = {
    'clay-parallel': {title:'Pair',rows:[['Only one']]},
    'clay-tree': {title:'Tree',kind:'syntax',nodes:[{}],edges:[]},
    'clay-equation': {expression:42},
    'clay-plot': {title:'Function',kind:'function',parameters:[]},
    'clay-academic': {kind:'geometry',linkedPlot:{axis:'z'}},
    'clay-engineering': {kind:'cad',parts:[null]},
    'clay-specialised': {kind:'musicxml',xml:[]},
    'clay-grid': { title:'IDs', columns:['ID'], rows:[[{}]] },
    'clay-3d': { title:'3D', objects:[false] },
    'clay-timeline': { title:'Dates', events:[{ label:'Test' }] },
    geojson: { type:'FeatureCollection', features:[{}] },
    'vega-lite': { title:'Chart', data:{values:[{}]}, mark:'bar', encoding:{ x:{}, y:{} } }
  };
  Object.entries(examples).forEach(function (pair) {
    var entry = catalog.entries.find(function (item) { return item.id === pair[0]; });
    assert.ok(entry.schema.properties);
    assert.throws(function () { api.validateSource(JSON.stringify(pair[1]), entry.schema, entry.constraints, 1); });
  });
});

test('Mermaid loads from the local server only on request', async function (t) {
  var page = await pageFor(t);
  var shell = require('node:fs').readFileSync('lib/public/index.html', 'utf8');
  var tag = shell.match(/<script [^>]*data-pane-asset-group="mermaid"[^>]*><\/script>/)[0];
  await page.route('**/*', function (route) {
    return new URL(route.request().url()).origin === new URL(page.url()).origin ? route.continue() : route.abort();
  });
  var result = await page.evaluate(async function (tag) {
    delete window.mermaid;
    document.head.insertAdjacentHTML('beforeend',tag);
    var api = await import('/modules/pane-feature-assets.js');
    await api.ensurePaneFeatureAssets('mermaid');
    window.mermaid.initialize({ startOnLoad:false });
    return (await window.mermaid.render('offlineDiagram','graph TD; A-->B')).svg.includes('<svg');
  }, tag);
  assert.equal(result, true);
});
