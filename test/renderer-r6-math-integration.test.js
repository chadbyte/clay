var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

function close(value, expected, expression) {
  assert.ok(Number.isFinite(value) && Math.abs(value - expected) <= Math.abs(expected) * 1e-12,
    expression + ' gave ' + value + ', expected ' + expected);
}

test('nested trig uses the same reduced value as the standalone equation', async function (t) {
  var app = await fixture.start(0, {auth:true,mate:true});
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  var expressions = ['sin(sin(pi*10^16+1))','sin(pi*10^16+pi/4+1)'];
  await page.evaluate(async function (expressions) {
    var main = document.querySelector('main');
    main.className = 'msg-assistant';
    main.replaceChildren();
    expressions.forEach(function (expression) {
      var pre = document.createElement('pre'), code = document.createElement('code');
      code.className = 'language-clay-equation';
      code.textContent = JSON.stringify({expression:expression});
      pre.append(code);
      main.append(pre);
    });
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(main);
  },expressions);
  var output = page.locator('main .answer-content output');
  await output.nth(1).waitFor({state:'attached',timeout:5000});
  assert.deepEqual(await output.allTextContents(),[
    expressions[0] + ' = 0.7456241416655579', expressions[1] + ' = 0.9770612638994757'
  ]);
});

test('reduce rational turns before combining offsets, symbols and nested functions', async function () {
  var api = await import('../lib/public/modules/answer-expression.js');
  for (var pair of [
    ['cos(-pi*10^16-pi/3+1)',Math.cos(1-Math.PI/3)],
    ['tan((pi*10^16+1)/3)',Math.tan((Math.PI+1)/3)],
    ['sin(pi*10^16+pi/4+sqrt(2)+1)',Math.sin(Math.PI/4+Math.sqrt(2)+1)],
    ['cos(exp(sin(pi*10^16+1)))',Math.cos(Math.exp(Math.sin(1)))],
    ['sin(pi*10^16+cos(pi*10^16+1))',Math.sin(Math.cos(1))],
    ['sin(pi*10^16+pi/4+pi^2)',Math.sin(Math.PI/4+Math.PI*Math.PI)]
  ]) close(api.evaluate(pair[0]),pair[1],pair[0]);
  assert.throws(function () { api.evaluate('1/sin(pi+sin(pi*10^16+1)-sin(pi*10^16+1))'); });
  assert.throws(function () { api.evaluate('sin(cos(tan(pi/2)))'); });
});

test('linked samples preserve both signs around a pole through composition', async function () {
  var compile = (await import('../lib/public/modules/answer-expression.js')).compile;
  var sine = compile('sin(sin(pi+x))');
  var tangent = compile('tan(pi*10^16+pi/2+sin(x))');
  var vars = {};
  for (var x of [1e-16,-1e-16,0.125,-0.25]) {
    vars.x = x;
    close(sine(vars),-Math.sin(Math.sin(x)),'nested sine at ' + x);
    close(tangent(vars),-1/Math.tan(Math.sin(x)),'shifted tangent at ' + x);
  }
  assert.throws(function () { tangent({x:0}); });
});

test('adaptive plot samples reuse the compiled expression without carrying forward a prior angle', async function () {
  var compile = (await import('../lib/public/modules/answer-expression.js')).compile;
  var sampleCurve = (await import('../lib/public/modules/answer-sampling.js')).sampleCurve;
  var fn = compile('cos(sin(pi*10^16+pi/3+x))');
  var rows = sampleCurve(function (x) { return fn({x:x}); }, -2, 2, function (lo,hi) {
    return fn.bounds({x:[lo,hi]});
  });
  assert.ok(rows.length >= 201);
  rows.forEach(function (row) {
    close(row.y,Math.cos(Math.sin(Math.PI/3+row.x)),'plot at ' + row.x);
  });
});
