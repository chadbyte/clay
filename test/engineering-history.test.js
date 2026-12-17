var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var os = require('node:os');
var spawn = require('node:child_process').spawn;
var home = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-engineering-history-'));
process.env.CLAY_HOME = home;
process.env.CLAY_CONFIG = path.join(home, 'daemon.json');
test.after(function () { fs.rmSync(home, { recursive:true, force:true }); });

function saveAndReopen() {
  var create = require('../lib/sessions').createSessionManager;
  var capture = require('./fixtures/history-replay-reconnect-sequence').captureReconnect;
  var options = { cwd:path.join(home,'project'), sessionsBase:path.join(home,'sessions'),
    cliSessionsDir:path.join(home,'cli'), send:function () {} };
  var manager = create(options);
  var session = manager.createSessionRaw({cliSessionId:'saved-engineering',vendor:'claude'});
  var guide = fs.readFileSync(path.join(__dirname,'../lib/bundled-skills/clay-renderers/engineering.md'),'utf8');
  var examples = guide.match(/^    \{.*$/gm).map(function (line) { return JSON.parse(line); });
  var fits = Buffer.alloc(5760);
  var cards = ['SIMPLE  = T','BITPIX  = 8','NAXIS   = 2','NAXIS1  = 2','NAXIS2  = 2',"DATE-OBS= '2024-03-15'",'END'];
  fits.write(cards.map(function (card) { return card.padEnd(80); }).join('').padEnd(2880));
  fits.set([1,2,3,4],2880);
  examples.push({kind:'fits',source:'Saved image',base64:fits.toString('base64')});
  assert.deepEqual(examples.map(function (item) { return item.kind; }).sort(),
    ['cad','circuit','crystal','fits','gis','planets','sky','timing']);
  examples.forEach(function (item) {
    var fence = String.fromCharCode(96).repeat(3);
    session.history.push({type:'user_message',text:'Show ' + item.kind},
      {type:'delta',text:fence + 'clay-engineering\n' + JSON.stringify(item) + '\n' + fence},
      {type:'result',cost:0,usage:{input_tokens:10,output_tokens:20}},{type:'done',code:0});
  });
  assert.equal(manager.saveSessionFile(session),true);
  var loaded = Array.from(create(options).sessions.values()).find(function (s) { return s.cliSessionId === 'saved-engineering'; });
  assert.deepEqual(loaded.history,session.history);
  return capture({history:loaded.history,processing:false});
}

test('reopen saved engineering turns on desktop and touch in both Clay themes', {timeout:120000}, async function (t) {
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
      await page.waitForFunction(function () { return document.querySelectorAll('#messages .engineering-view').length === 8; });
      var result = await page.evaluate(function () {
        var views = Array.from(document.querySelectorAll('#messages .engineering-view'));
        return { errors:window.fixtureErrors, light:document.documentElement.classList.contains('light-theme'),
          visible:views.filter(function (view) {
            var graphic = view.querySelector('svg,canvas');
            return graphic && graphic.getBoundingClientRect().width > 0 && graphic.getBoundingClientRect().height > 0 &&
              view.scrollWidth <= view.clientWidth + 1;
          }).length };
      });
      assert.deepEqual(result,{errors:[],light:theme==='light',visible:8},JSON.stringify(result));
      var section = page.getByText('Horizontal section · XZ',{exact:true});
      if (width===390) await section.tap();
      else await section.click();
      var cut = page.getByLabel('Cut at (mm)');
      await cut.fill('0');
      await cut.press('Tab');
      assert.equal(await cut.inputValue(),'0');
      assert.equal(await page.locator('#messages details[open] svg[aria-label="Horizontal section · XZ"] path').count(),1);
      var image = page.locator('#messages .engineering-view').last();
      assert.match(await image.innerText(),/2024-03-15/);
      assert.match(await image.innerText(),/Pixel \(1, 1\) · 1/);
      if (width===390) await image.locator('canvas').tap();
      else await image.getByLabel('Pixel X').press('End');
      assert.doesNotMatch(await image.innerText(),/Pixel \(1, 1\) · 1/);
      t.diagnostic(width+' '+theme+' restored eight views');
    }
    await page.close();
  }
});
