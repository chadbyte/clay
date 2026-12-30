var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('parallel lines invalidate direct and downstream measurements until a finite crossing returns', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(async function () {
    var objects = [
      {type:'point',id:'A',x:0,y:0}, {type:'point',id:'B',x:1,y:0},
      {type:'point',id:'C',x:0,y:1}, {type:'freePoint',id:'D',x:1,y:1},
      {type:'line',id:'AB',points:['A','B']}, {type:'line',id:'CD',points:['C','D']},
      {type:'intersection',id:'P',first:'AB',second:'CD'},
      {type:'line',id:'PB',points:['P','B']}, {type:'line',id:'AC',points:['A','C']},
      {type:'intersection',id:'Q',first:'PB',second:'AC'}
    ];
    ['P','Q'].forEach(function (id) {
      objects.push({type:'measurement',id:'dist'+id,first:'B',second:id},
        {type:'measurement',id:'area'+id,measure:'area',points:['B','C',id]},
        {type:'measurement',id:'angle'+id,measure:'angle',points:['B','C',id]});
    });
    objects.push({type:'measurement',id:'control',points:['A','C']});
    var main = document.querySelector('main');
    main.innerHTML = '<div class="msg-assistant"><pre><code class="language-clay-academic"></code></pre></div>';
    main.querySelector('code').textContent = JSON.stringify({kind:'geometry',objects:objects});
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
  });
  var y = page.getByLabel('Point y',{exact:true});
  await y.waitFor();
  var readings = page.locator('.geometry-measurements output');
  for (var value of [1,2,1,2]) {
    await y.fill(String(value));
    await y.press('Enter');
    var values = await readings.allTextContents();
    assert.equal(values[6],'1.000');
    if (value === 1) {
      assert.deepEqual(values.slice(0,6).map(function (v) { return v.split(' ')[0]; }),Array(6).fill('Undefined'));
    } else {
      assert.deepEqual(values.slice(0,6),['2.000','1.000','90.00°','1.000','0.500','45.00°']);
    }
  }
});
