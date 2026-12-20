var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var os = require('node:os');
var spawn = require('node:child_process').spawn;
var home = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-specialised-history-'));
process.env.CLAY_HOME = home;
process.env.CLAY_CONFIG = path.join(home, 'daemon.json');
test.after(function () { fs.rmSync(home, { recursive:true, force:true }); });

function saveAndReopen() {
  var create = require('../lib/sessions').createSessionManager;
  var capture = require('./fixtures/history-replay-reconnect-sequence').captureReconnect;
  var options = { cwd:path.join(home,'project'), sessionsBase:path.join(home,'sessions'),
    cliSessionsDir:path.join(home,'cli'), send:function () {} };
  var manager = create(options);
  var session = manager.createSessionRaw({cliSessionId:'saved-specialised',vendor:'claude'});
  var guide = fs.readFileSync(path.join(__dirname,'../lib/bundled-skills/clay-renderers/specialised.md'),'utf8');
  var examples = guide.match(/\{"kind":.+\}$/gm).map(JSON.parse);
  examples.push({kind:'audio',rate:8000,samples:Array(256).fill(0)});
  assert.equal(new Set(examples.map(function (item) { return item.kind; })).size,9);
  examples.forEach(function (item) {
    var fence = String.fromCharCode(96).repeat(3);
    session.history.push({type:'user_message',text:'Show ' + item.kind},
      {type:'delta',text:fence + 'clay-specialised\n' + JSON.stringify(item) + '\n' + fence},
      {type:'result',cost:0,usage:{input_tokens:10,output_tokens:20}},{type:'done',code:0});
  });
  assert.equal(manager.saveSessionFile(session),true);
  var loaded = Array.from(create(options).sessions.values()).find(function (s) { return s.cliSessionId === 'saved-specialised'; });
  assert.deepEqual(loaded.history,session.history);
  return capture({history:loaded.history,processing:false});
}

test('reopen saved specialised turns on desktop and touch in both Clay themes', {timeout:120000}, async function (t) {
  var messages = saveAndReopen();
  var server = spawn(process.execPath,[path.join(__dirname,'fixtures/history-replay-browser-server.js')]);
  t.after(function () { server.kill(); });
  var url = await new Promise(function (resolve,reject) {
    server.once('error',reject);
    server.stdout.once('data',function (chunk) { resolve(String(chunk).trim()); });
  });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  for (var width of [1280,390]) {
    var page = await browser.newPage({viewport:{width:width,height:810},hasTouch:width===390});
    page.setDefaultTimeout(12000);
    var assets = new Set(fs.readFileSync(path.join(__dirname,'../lib/public/index.html'),'utf8')
      .match(/https:\/\/cdn\.jsdelivr\.net\/[^"]+/g));
    await page.route('**/*',function (route) {
      var address = route.request().url();
      if (address.startsWith(url+'/') || assets.has(address)) return route.fallback();
      return route.abort();
    });
    await page.goto(url);
    await page.waitForFunction(function () { return window.fixtureReady; });
    for (var theme of ['light','dark']) {
      await page.evaluate(async function (data) {
        var themeApi = await import('/modules/theme.js');
        themeApi.applyTheme('clay-' + data.theme);
        var socket = window.fixtureSockets.at(-1);
        for (var message of data.messages) socket.onmessage({data:JSON.stringify(message)});
      },{theme:theme,messages:messages});
      await page.waitForFunction(function () { return document.querySelectorAll('#messages .specialised-view').length === 10; });
      var result = await page.evaluate(function () {
        var views = Array.from(document.querySelectorAll('#messages .specialised-view'));
        return { errors:window.fixtureErrors, light:document.documentElement.classList.contains('light-theme'),
          visible:views.filter(function (view) {
            var graphic = view.querySelector('svg,canvas,button,input');
            return graphic && graphic.getBoundingClientRect().width > 0 && graphic.getBoundingClientRect().height > 0 &&
              view.scrollWidth <= view.clientWidth + 1;
          }).length };
      });
      assert.deepEqual(result,{errors:[],light:theme==='light',visible:10},JSON.stringify(result));
      var audio = page.locator('#messages .specialised-view').last();
      assert.match(await audio.innerText(),/256 samples/);
      var next = page.getByRole('button',{name:'Next',exact:true}).first();
      if (width===390) await next.tap();
      else await next.click();
      assert.match(await page.locator('#messages .specialised-view').nth(3).innerText(),/1 \/ 3 · e4/);
      t.diagnostic(width+' '+theme+' restored all ten examples');
    }
    await page.close();
  }
});
