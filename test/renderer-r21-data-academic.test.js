var test = require('node:test');
var assert = require('node:assert/strict');
var groups = [{km:1000,m:1,cm:0.01,mm:0.001,ft:0.3048,in:0.0254}, {kg:1,g:0.001,mg:0.000001}, {h:3600,min:60,s:1,ms:0.001}];
async function convert(value, from, to) {
  var compute = (await import('../lib/public/modules/academic-calculation.js')).compute;
  var text = await compute({value:value,from:from,to:to});
  return Number(text.split(' = ')[1].split(' ')[0]);
}
test('all unit identities preserve finite numbers including subnormals', async function () {
  for (var group of groups) {
    for (var unit of Object.keys(group)) {
      for (var value of [0,5e-324,1e-320,1e-310,1.0000000000000002,Number.MAX_VALUE,-1e-320]) {
        assert.equal(await convert(value,unit,unit),value,unit+' '+value);
      }
    }
  }
});
test('every compatible pair supports normal and high values and refuses inaccurate tiny results', async function () {
  for (var group of groups) {
    for (var from of Object.keys(group)) {
      for (var to of Object.keys(group)) {
        for (var value of [1,0.125,1e300,1e-300]) {
          var expected = value * (group[from] / group[to]);
          assert.ok(Math.abs((await convert(value,from,to)) / expected - 1) < 1e-12);
        }
        for (var small of [5e-324,1e-320,1e-310,-1e-320]) {
          var tiny;
          try {
            tiny = await convert(small,from,to);
          } catch (error) {
            assert.match(error.message,/precision|representable/);
            continue;
          }
          // Compare decimal spellings at a common scale without underflow.
          var source = String(small).split('e');
          var target = String(tiny).split('e');
          var ratio = Number(target[0]) / Number(source[0]) *
            10 ** (Number(target[1] || 0) - Number(source[1] || 0));
          assert.ok(Math.abs(ratio / (group[from] / group[to]) - 1) < 1e-12);
        }
        if (group[from] > group[to]) {
          await assert.rejects(convert(Number.MAX_VALUE,from,to));
        } else {
          var high = await convert(Number.MAX_VALUE,from,to);
          assert.ok(Math.abs(high / Number.MAX_VALUE / (group[from] / group[to]) - 1) < 1e-12);
        }
      }
    }
  }
  await assert.rejects(convert(Number.MAX_VALUE,'km','mm'));
  await assert.rejects(convert(5e-324,'mm','km'));
  await assert.rejects(convert(1,'m','s'));
});

test('unit worker previews preserve subnormal identities across replay', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var pass = 0; pass < 2; pass++) {
    var readings = await page.evaluate(async function () {
      var root = document.querySelector('main');
      root.replaceChildren();
      var render = (await import('/modules/academic-maths.js')).render;
      await render(root, {kind:'math',value:1e-320,from:'mg',to:'mg'});
      await render(root, {kind:'math',value:1e-320,from:'mm',to:'mm'});
      await render(root, {kind:'math',value:25,from:'cm',to:'m'});
      return Array.from(root.querySelectorAll('output'), function (el) { return el.textContent; });
    });
    assert.deepEqual(readings, ['1e-320 mg = 1e-320 mg','1e-320 mm = 1e-320 mm','25 cm = 0.25 m']);
  }
});
