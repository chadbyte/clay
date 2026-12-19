var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('Markdown leaves punctuation in code unchanged and quoted controls inert', async function (t) {
  var app = await fixture.start(0, {auth:true,mate:true});
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var name of ['marked','purify']) await page.addScriptTag({url:'/vendor/markdown/' + name + '.min.js'});
  var source = JSON.stringify({kind:'diff',before:'it’s “A”',after:"it's A"});
  var result = await page.evaluate(async function (args) {
    var markdown = await import('/modules/markdown.js');
    var chat = await import('/modules/a2ui-chat.js');
    var root = document.createElement('div');
    root.className = 'msg-assistant';
    document.body.append(root);
    var fence = String.fromCharCode(96).repeat(3);
    root.innerHTML = markdown.renderMarkdown(fence + 'clay-specialised\n' + args.source + '\n' + fence +
      '\n\n> ~~~clay-a2ui\n> ' + JSON.stringify(args.sample) + '\n> ~~~');
    chat.prepareA2uiBlocks(root);
    var pre = root.querySelector('blockquote pre');
    return [root.querySelector('code').textContent.trim(),pre.hidden,!!root.querySelector('.a2ui-pending')];
  },{source:source,sample:fixture.sample});
  assert.deepEqual(result,[source,false,false]);
});
