var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

async function preview(page, language, spec) {
  await page.evaluate(async function (args) {
    var api = await import('/modules/answer-view.js');
    var catalog = await import('/modules/answer-registry/catalog.js');
    var entry = catalog.languages.get(args.language);
    document.querySelector('main').replaceChildren(await api.buildAnswerView(entry, JSON.stringify(args.spec), true));
  }, {language, spec});
}

async function read(page, y) {
  if (y !== undefined) {
    var field = page.getByLabel('Point y',{exact:true});
    await field.fill(String(y));
    await field.press('Enter');
  }
  return page.locator('.geometry-measurements output').allTextContents();
}

// Before the similarity transform, F=(sqrt(n),1). G is either sqrt(n) F
// or sqrt(n) times its clockwise quarter-turn. This proves the expected
// angle and parallelism independently of any numerical intersection code.
function construction(k,a,b,reflect,right,reverse) {
  var n = k*k+1;
  var objects = [];
  function point(id,x,y) {
    var dx = b ? 3 : 0, dy = b ? -4 : 0;
    if (reflect) y = -y;
    objects.push({id,type:id === 'O' ? 'freePoint':'point',x:dx+a*x-b*y,y:dy+b*x+a*y});
  }
  function crossing(id,x,y,vertical) {
    point(id+'c',x,y);
    point(id+'r',x+k,y+1);
    point(id+'d',x+(vertical ? 0:1),y+(vertical ? 1:0));
    objects.push(
      {id:id+'K',type:'circle',center:id+'c',through:id+'r'},
      {id:id+'L',type:'line',points:[id+'c',id+'d']},
      {id,type:'intersection',first:id+'K',second:id+'L'}
    );
  }
  point('O',0,0);
  crossing('F',0,1,false);
  crossing('G',right ? 0:n,right ? -n:0,!right);
  objects.push(
    {id:'P',type:'line',points:reverse ? ['F','O']:['O','F']},
    {id:'Q',type:'line',points:reverse ? ['O','G']:['G','O']}
  );
  if (right) objects.push({id:'H',type:'perpendicular',line:'Q',point:'O'});
  var other = right ? 'H':'Q';
  objects.push(
    {id:'X',type:'intersection',first:reverse ? other:'P',second:reverse ? 'P':other},
    {id:'Gap',type:'measurement',points:['O','X']},
    {id:'Angle',type:'measurement',measure:'angle',points:right ? ['F','O','G']:['O','F','G']},
    {id:'Area',type:'measurement',measure:'area',points:['O','F','G']}
  );
  return {kind:'geometry',objects};
}

function expected(k,a,b,right) {
  var n = k*k+1;
  var area = (a*a+b*b)*(n+1)*Math.sqrt(n)/2;
  return ['Undefined',right ? '90.00°':'180.00°',right ? area.toFixed(3):'0.000'];
}

test('independent radical radii give coincident lines and exact angles through movement',async function (t) {
  var page = await openPage(t);
  for (var right of [false,true]) {
    await preview(page,'clay-academic',construction(1,1,0,false,right,false));
    assert.deepEqual(await read(page),expected(1,1,0,right));
    var moved = await read(page,0.01);
    assert.equal(moved[0],'0.000');
    assert.notEqual(moved[1],expected(1,1,0,right)[1]);
    if (!right) {
      var near = await read(page,1e-16);
      assert.equal(near[0],'0.000');
      assert.ok(Number(near[2]) > 0 && Number(near[2]) < 1e-16,near.join(', '));
    }
    assert.deepEqual(await read(page,0),expected(1,1,0,right));
  }
});

test('exhaustive radical similarities, reflections and support order',async function (t) {
  var page = await openPage(t);
  for (var k of [1,2,3]) {
    for (var [a,b] of [[1,0],[2,1]]) {
      for (var reflect of [false,true]) {
        for (var right of [false,true]) {
          for (var reverse of [false,true]) {
            var spec = construction(k,a,b,reflect,right,reverse);
            await preview(page,'clay-academic',spec);
            assert.deepEqual(await read(page),expected(k,a,b,right),JSON.stringify({k,a,b,reflect,right,reverse}));
          }
        }
      }
    }
  }
});

test('exact predicates distinguish scaled radicals from arbitrarily close rational offsets',async function () {
  var api = await import('../lib/public/modules/academic-geometry-radicals.js');
  function identity(p) { return p; }
  function ray(p) { return {axis:{},a:origin,b:p,turns:0}; }
  var origin = {base:[0n,0n],axis:[0n,0n],square:0n,scale:1n};
  for (var n of [2n,3n,5n,7n]) {
    var f = {base:[0n,1n],axis:[1n,0n],square:n,scale:1n};
    for (var scale of [10n,10n**100n,10n**300n]) {
      for (var shift of [-1n,0n,1n]) {
        // The second arm is (n+shift/scale, sqrt(n)), or its quarter
        // turn. Its determinant with F (or rotated dot) is -shift/scale.
        var x = n*scale+shift;
        var g = {base:[x,0n],axis:[0n,scale/2n],square:4n*n,scale};
        var h = {base:[0n,-x],axis:[scale/2n,0n],square:4n*n,scale};
        var id = [n,scale,shift].join('/');
        assert.equal(api.parallelSupports(ray(f),ray(g),identity),shift === 0n,id);
        assert.equal(api.measurementZeros([f,origin,h],'angle',identity).right,shift === 0n,id);
        assert.equal(api.measurementZeros([origin,f,g],'area',identity).straight,shift === 0n,id);
      }
    }
  }
});
