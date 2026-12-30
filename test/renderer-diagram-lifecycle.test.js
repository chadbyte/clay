var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var server = await fixture.start(0, {auth:true,mate:true});
  t.after(function () { server.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(server.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

test('stale, failed and oversized Mermaid results leave readable source and siblings', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var markdown = await import('/modules/markdown.js');
    window.state = (await import('/modules/store.js')).store;
    window.queue = [];
    window.mermaid = {
      initialize:function () {},
      render:function (id, source) {
        return new Promise(function (resolve,reject) {
          queue.push({source:source,resolve:resolve,reject:reject});
        });
      }
    };
    markdown.updateMermaidTheme({});
    window.diagrams = function (items) {
      var main = document.querySelector('main');
      main.replaceChildren();
      items.forEach(function (source) {
        var pre = document.createElement('pre');
        var code = document.createElement('code');
        code.className = 'language-mermaid';
        code.textContent = source;
        pre.append(code);
        main.append(pre);
      });
      markdown.renderMermaidBlocks(main);
    };
    diagrams(['first']);
  });
  await page.waitForFunction(function () { return queue.length === 1; });
  await page.evaluate(function () {
    state.set({activeSessionId:42});
    queue[0].resolve({svg:'<svg><text>stale</text></svg>'});
  });
  await page.locator('main pre:not([data-mermaid-processed])').waitFor();
  assert.equal(await page.locator('main').textContent(),'first');
  await page.evaluate(function () { diagrams(['good','bad','large','edited','remote']); });
  await page.waitForFunction(function () { return queue.length === 6; });
  await page.evaluate(function () {
    var jobs = new Map(queue.map(function (job) { return [job.source,job]; }));
    document.querySelector('main pre:nth-child(4) code').textContent = 'new';
    jobs.get('good').resolve({svg:'<svg><text>valid</text></svg>'});
    jobs.get('bad').reject(Error('invalid'));
    jobs.get('large').resolve({svg:'<svg>'+'<g/>'.repeat(50000)+'</svg>'});
    jobs.get('remote').resolve({svg:'<svg><image href="/private"/></svg>'});
    jobs.get('edited').resolve({svg:'<svg><text>old</text></svg>'});
  });
  await page.waitForFunction(function () { return document.querySelectorAll('.mermaid-error-hint').length === 3; });
  assert.deepEqual(await page.locator('main pre').allTextContents(),['bad','large','new','remote']);
  assert.deepEqual(await page.locator('.mermaid-diagram').allTextContents(),['valid']);
});

test('wireframe transport survives a move and aborts on removal without caching a late response', async function (t) {
  var page = await openPage(t);
  var result = await page.evaluate(async function () {
    var api = await import('/modules/wireframe-render.js');
    var store = (await import('/modules/store.js')).store;
    var target = document.createElement('div'), resolveFetch, signal;
    document.body.append(target);
    window.fetch = function (url,options) {
      signal = options.signal;
      return new Promise(function (resolve) { resolveFetch = resolve; });
    };
    var job = api.renderWireframe('sketch',target).then(function () { return 'rendered'; },function () { return 'cancelled'; });
    document.querySelector('main').append(target);
    await Promise.resolve();
    var moved = signal.aborted;
    target.remove();
    await Promise.resolve();
    resolveFetch(new Response('<svg></svg>'));
    var status = await job;
    return [moved,signal.aborted,status,(store.get('wireframeRenderCache') || []).length];
  });
  assert.deepEqual(result,[false,true,'cancelled',0]);
});

test('sketch requests survive binding commit but cannot cross a reused session identity', async function (t) {
  var page = await openPage(t);
  var result = await page.evaluate(async function () {
    var api = await import('/modules/wireframe-render.js');
    var store = (await import('/modules/store.js')).store;
    var binding = {};
    store.set({activeSessionId:10, sessionOriginId:'old', panePendingBinding:binding});
    var target = document.querySelector('main'), resolveFetch, signal, calls = 0;
    window.fetch = function (url,options) {
      calls++;
      signal = options.signal;
      return new Promise(function (resolve) { resolveFetch = resolve; });
    };
    var pending = Promise.allSettled([api.renderWireframe('first',target),api.renderWireframe('second',target)]);
    store.set({panePendingBinding:null,paneCommittedBinding:binding});
    var survived = !signal.aborted;
    store.set({sessionOriginId:'new'});
    resolveFetch(new Response('<svg></svg>'));
    var statuses = (await pending).map(function (item) { return item.status; });
    return [survived,signal.aborted,calls,statuses,store.get('wireframeRenderCache').length];
  });
  assert.deepEqual(result,[true,true,1,['rejected','rejected'],0]);
});
