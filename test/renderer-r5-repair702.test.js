var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0, {auth:true, mate:true});
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

test('expanded Mermaid contains keyboard focus and expires with its owner', async function (t) {
  var page = await openPage(t);
  var shell = require('node:fs').readFileSync(require.resolve('../lib/public/index.html'),'utf8');
  var modal = shell.match(/<div id="mermaid-modal"[\s\S]*?\n<\/div>/)[0];
  await page.addScriptTag({url:'/vendor/mermaid/mermaid.min.js'});
  await page.evaluate(async function (markup) {
    var api = await import('/modules/markdown.js');
    api.updateMermaidTheme({});
    document.body.insertAdjacentHTML('beforeend',markup + '<button>Behind dialog</button>');
    var main = document.querySelector('main');
    main.innerHTML = '<div class="msg-assistant"><pre><code class="language-mermaid">graph TD; A--&gt;B</code></pre></div>';
    api.renderMermaidBlocks(main);
  },modal);
  var opener = page.getByRole('button',{name:'Expand diagram'});
  await opener.press('Enter');
  var focused = page.locator(':focus');
  assert.equal(await focused.getAttribute('title'),'Close');
  await page.keyboard.press('Tab');
  assert.equal(await focused.getAttribute('title'),'Download PNG');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await focused.getAttribute('title'),'Close');
  // Focus can move independently of Tab, for example through a host shortcut.
  await page.getByText('Behind dialog').focus();
  await page.keyboard.press('Escape');
  assert.ok(await opener.evaluate(function (el) { return el === document.activeElement; }));
  var empty = '#mermaid-modal.hidden #mermaid-modal-body:empty';
  assert.equal(await page.locator(empty).count(),1);
  assert.equal(await page.evaluate(function () {
    return document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',cancelable:true}));
  }),true);
  await opener.press('Enter');
  await page.evaluate(async function () {
    (await import('/modules/store.js')).store.set({activeSessionId:'next'});
  });
  assert.equal(await page.locator(empty).count(),1);
  await opener.press('Enter');
  await opener.evaluate(function (el) { el.remove(); });
  await page.locator(empty).waitFor({state:'attached'});
});
