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
test('quoted diagrams stay source and keyboard expansion returns focus', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var api = await import('/modules/markdown.js');
    window.mermaid = {
      initialize:function () {},
      render:async function () { return {svg:'<svg><text>Diagram</text></svg>'}; }
    };
    api.updateMermaidTheme({});
    var main = document.querySelector('main');
    main.innerHTML = '<blockquote><pre><code class="language-salt">@startsalt\n{ [Test] }\n@endsalt</code></pre>' +
      '<pre><code class="language-mermaid">graph TD; A--&gt;B</code></pre></blockquote>' +
      '<pre><code class="language-mermaid">graph TD; A--&gt;B</code></pre>' +
      '<div class="hidden" id="mermaid-modal"><div id="mermaid-modal-body"></div>' +
      '<button id="mermaid-download-btn">Download</button><button title="Close">Close</button></div>';
    api.renderMermaidBlocks(main);
  });
  var open = page.getByRole('button',{name:'Expand diagram'});
  await open.waitFor();
  assert.equal(await page.locator('blockquote pre code').count(),2);
  assert.equal(await page.locator('blockquote [data-mermaid-processed],blockquote [data-wireframe-processed]').count(),0);
  for (var key of ['Enter','Space']) {
    await open.press(key);
    await page.getByRole('dialog',{name:'Diagram'}).waitFor();
    await page.waitForSelector('button[title="Close"]:focus');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.mermaid-diagram:focus');
  }
});
