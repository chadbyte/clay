var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('a streaming score waits for its full closer and survives later prose', async function () {
  var running = await fixture.start(0, { auth: true });
  var browser = await require('playwright').chromium.launch({ headless: true });
  try {
    var page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(running.url);
    await page.getByText('Explore locally', { exact: false }).waitFor();
    await page.addScriptTag({ url: '/vendor/markdown/marked.min.js' });
    await page.addScriptTag({ url: '/vendor/markdown/purify.min.js' });
    await page.evaluate(async function () {
      window.hljs = { highlightElement: function () {} };
      window.bubbles = await import('/modules/chat-bubble-renderer.js');
      window.row = bubbles.createAssistantBubble({ name: 'Assistant' });
      document.getElementById('messages').replaceChildren(row);
    });
    async function stream(text) {
      await page.evaluate(function (source) {
        bubbles.renderAssistantBubbleText(row, source, false);
      }, text);
    }
    var score = '~~~~abc\nX:1\nT:Scale\nM:4/4\nL:1/4\nK:C\nC D E F |]\n~~~~';
    var text = '~~~js\nvar x = 1;\n~~~\n\n' + score;
    await stream(text.slice(0, -1));
    assert.equal(await page.locator('pre[data-answer]').count(), 0);
    await stream(text);
    var svg = page.locator('#messages svg[role="img"]');
    await svg.waitFor();
    var first = await svg.elementHandle();
    await stream(text + '\n\nExplanation\n\n> ' + score.replaceAll('\n', '\n> '));
    assert.equal(await first.evaluate(function (node) { return node.isConnected; }), true);
    assert.equal(await page.locator('pre[data-answer]').count(), 1);
    await stream(text.replace('Scale', 'Revision'));
    await svg.waitFor();
    assert.equal(await first.evaluate(function (node) { return node.isConnected; }), false);
  } finally {
    await browser.close();
    running.server.close();
  }
});
