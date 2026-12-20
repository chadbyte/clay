var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('renderers reject reserved constant keys and preserve built-in constants in Chrome', async function (t) {
  var running = await fixture.start(0, { auth:true, mate:true });
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(running.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(async function () {
    var markdown = await import('/modules/markdown.js');
    var bubbles = await import('/modules/chat-bubble-renderer.js');
    window.renderFence = function (language, source) {
      var row = document.createElement('div'); row.className = 'msg-assistant';
      var pre = document.createElement('pre'), code = document.createElement('code');
      code.className = 'language-' + language; code.textContent = source; pre.append(code); row.append(pre);
      document.querySelector('main').replaceChildren(row);
      markdown.renderMermaidBlocks(row); bubbles.addAssistantCopyHandler(row, source);
    };
  });
  for (var input of [
    ['clay-equation',{expression:'pi',variables:{pi:1}}], ['clay-equation',{expression:'e',variables:{e:1}}],
    ['clay-plot',{title:'p',kind:'function',expression:'x',parameters:{pi:1},min:0,max:1}],
    ['clay-plot',{title:'p',kind:'function',expression:'x',parameters:{e:1},min:0,max:1}],
    ['clay-academic',{kind:'math',expression:'1',variables:{pi:1}}],
    ['clay-academic',{kind:'math',expression:'1',variables:{e:1}}]
  ]) {
    await page.evaluate(function (entry) { window.renderFence(entry[0], JSON.stringify(entry[1])); }, input);
    await page.locator('pre[data-answer="unavailable"]').waitFor();
  }
  for (var expression of ['pi','e']) {
    await page.evaluate(function (value) { window.renderFence('clay-equation', JSON.stringify({expression:value})); }, expression);
    await page.locator('.answer-content output').waitFor();
  }
});

test('complex inputs enforce the inclusive nonzero lower bound', async function () {
  var calculation = await import('../lib/public/modules/academic-calculation.js');
  assert.equal(await calculation.compute({ complex:[[1e-12,0],[0,0]], operator:'+' }), '(1e-12 + 0i) + (0 + 0i) = (1e-12 + 0i)');
  await assert.rejects(calculation.compute({ complex:[[0.999e-12,0],[0,0]], operator:'+' }), /Invalid complex values/);
  assert.equal(await calculation.compute({ complex:[[0,0],[1e12,0]], operator:'+' }), '(0 + 0i) + (1000000000000 + 0i) = (1000000000000 + 0i)');
});

test('empty diff inputs represent zero lines', async function () {
  var diff = await import('../lib/public/modules/specialised-diff-data.js');
  assert.deepEqual(diff.compute({ before:'', after:'one' }), [{ same:false, old:[], next:['one'] }]);
  assert.deepEqual(diff.compute({ before:'one', after:'' }), [{ same:false, old:['one'], next:[] }]);
  assert.deepEqual(diff.compute({ before:'one', after:'one' }), [{ same:true, old:['one'], next:['one'] }]);
});

test('diff blocks reconstruct both inputs with empty sides, repeated lines and mixed endings', async function () {
  var diff = await import('../lib/public/modules/specialised-diff-data.js');
  var samples = ['', '\n', 'a', 'a\n', 'a\r\n', '\r\nb\nb\r\n', 'a\n\tb  \r\na\n', 'x\n'.repeat(499)];
  for (var before of samples) {
    for (var after of samples) {
      var blocks = diff.compute({before:before,after:after});
      var old = [], next = [];
      blocks.forEach(function (block) {
        if (block.same) assert.deepEqual(block.old,block.next);
        old.push(...block.old);
        next.push(...block.next);
      });
      assert.deepEqual(old,before === '' ? [] : before.split('\n'));
      assert.deepEqual(next,after === '' ? [] : after.split('\n'));
    }
  }
  assert.throws(function () { diff.compute({before:'x\n'.repeat(500),after:''}); },/500 lines/);
});
