var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var fixture = require('./fixtures/a2ui-server.cjs');

function examples() {
  var result = [];
  function add(language,spec) { result.push({language:'clay-'+language,spec:spec}); }
  var source = fs.readFileSync('lib/bundled-skills/clay-renderers/plots.md','utf8');
  for (var line of source.split('\n')) {
    var match = line.match(/\{"(?:title|kind)":.*?\}(?=\. |$)/);
    if (!match) continue;
    var spec = JSON.parse(match[0]);
    if (spec.kind === 'syntax') {
      add('tree',spec);
      add('tree',{title:'Parents',kind:'genealogy',nodes:spec.nodes,edges:[['n','s'],['v','s']]});
    } else {
      add('plot',spec);
      if (spec.kind === 'surface') add('plot',Object.assign({},spec,{kind:'contour'}));
    }
  }
  add('parallel',{title:'Parallel', rows:[['Salve','Hello']]});
  add('equation',{expression:'a*3^2',variables:{a:2}});
  return result;
}

test('production answer views fit desktop and mobile in light and dark themes', async function (t) {
  var server = await fixture.start(0);
  t.after(function () { server.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  var errors = [];
  page.on('pageerror',function (e) { errors.push(e.message); });
  await page.goto(server.url);
  var cases = examples();
  assert.ok(cases.length >= 14);
  for (var width of [1280,390]) {
    await page.setViewportSize({width:width,height:850});
    for (var dark of [false,true]) {
      if (await page.evaluate(function () { return document.body.classList.contains('dark'); }) !== dark) await page.click('#theme');
      for (var i = 0; i < cases.length; i++) {
        var item = cases[i];
        var label = width+'-'+(dark?'dark':'light')+'-'+i+'-'+item.spec.kind;
        await page.evaluate(async function (item) {
          var registry = await import('/modules/answer-renderers.js');
          var row = document.createElement('div'), pre = document.createElement('pre'), code = document.createElement('code');
          row.className = 'msg-assistant';
          code.className = 'language-'+item.language;
          code.textContent = JSON.stringify(item.spec);
          pre.append(code);
          row.append(pre);
          document.querySelector('main').replaceChildren(row);
          registry.renderAnswerBlocks(row);
        }, item);
        var view = page.locator('main .answer-content').first();
        await page.locator('main .answer-content, main pre[data-answer="unavailable"]').first().waitFor({timeout:5000});
        assert.ok(await view.isVisible(),label);
        var box = await view.boundingBox();
        assert.ok(box.height > 0 && box.x >= 0 && box.x+box.width <= width+1,label);
        if (item.spec.kind === 'sankey') {
          var toggle = view.getByText('Flow values');
          await toggle.press('Enter');
          assert.deepEqual(await view.locator('li').allInnerTexts(), ['Solar → Grid · 4','Solar → Storage · 2']);
          await toggle.press('Enter');
        }
        if (process.env.CLAY_RENDERER_SCREENSHOTS) await view.screenshot({path:process.env.CLAY_RENDERER_SCREENSHOTS+'/'+label+'.png'});
      }
    }
  }
  t.diagnostic(cases.length+' examples across four layouts');
  assert.deepEqual(errors,[]);
});

test('plotted values match the supplied numeric and relationship fixtures', async function (t) {
  var server = await fixture.start(0);
  t.after(function () { server.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(server.url);
  var plots = await page.evaluate(async function (samples) {
    var api = await import('/modules/answer-plot.js');
    var results = {};
    for (var item of samples) {
      if (item.language !== 'clay-plot') continue;
      var root = document.querySelector('main');
      root.replaceChildren();
      await api.render(root,JSON.stringify(item.spec));
      var paths = Array.from(root.querySelectorAll('path'));
      results[item.spec.kind] = {
        labels:Array.from(root.querySelectorAll('.role-mark > *'),function (e) {return e.getAttribute('aria-label');}),
        titles:Array.from(root.querySelectorAll('path title'),function (e) {return e.textContent;}),
        widths:paths.map(function (e) {return Number(e.getAttribute('stroke-width'));}),
        summary:root.querySelector('small')?.textContent,
        transform:paths.map(function (e) {return e.getAttribute('transform');})
      };
    }
    return results;
  }, examples());
  assert.match(plots.function.labels[0],/−3; y: 18/);
  assert.match(plots.histogram.labels[2],/4 – 4.5; Count of Records: 2/);
  assert.match(plots.box.labels.join(''),/lower_box_y: 1.75; upper_box_y: 4.5.*Median .*: 3;/);
  assert.deepEqual(plots.interval.labels,['x: A; y: 1; high: 3','x: B; y: 4; high: 7']);
  assert.deepEqual(plots.heatmap.labels,['x: East; y: May; value: 3','x: West; y: May; value: 8']);
  assert.equal(plots.sankey.widths[0],2*plots.sankey.widths[1]);
  assert.equal(plots.vector.transform[1],'translate(450 170)rotate(-90)');
  assert.deepEqual(plots.contour.titles,['1','1.5','2','2.5','3','3.5']);
  assert.equal(plots.surface.summary,'3 × 3 · Height 1 to 4');
  assert.equal(plots.scatter3d.summary,'2 points · X 0 to 1 · Y 0 to 1 · Z 0 to 2');
});
