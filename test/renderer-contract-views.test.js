var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function pageFor(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  return page;
}
async function plot(page, spec) {
  return page.evaluate(async function (spec) {
    var root = document.querySelector('main');
    root.replaceChildren();
    await (await import('/modules/answer-plot.js')).render(root, JSON.stringify(spec));
    return Array.from(root.querySelectorAll('.role-mark > [aria-label]'), function (el) {
      return el.getAttribute('aria-label');
    });
  }, Object.assign({title:'Contract'}, spec));
}

test('heatmap leaves the missing fourth pair absent beside explicit zero', async function (t) {
  var page = await pageFor(t);
  assert.deepEqual(await plot(page, {kind:'heatmap',values:[['A','North',0],['B','North',7],['A','South',-2]]}),
    ['x: A; y: North; value: 0','x: B; y: North; value: 7','x: A; y: South; value: −2']);
});

test('genealogy and directed DOT retain exact parent and destination identities', async function (t) {
  var page = await pageFor(t);
  var results = await page.evaluate(async function () {
    var api = await import('/modules/answer-graphviz.js');
    var root = document.querySelector('main'), results = [];
    var prototype = CanvasRenderingContext2D.prototype;
    var originals = {}, drawings = new WeakMap();
    // Observe the real drawing calls while preserving their canvas effects.
    ['beginPath','lineTo','stroke','roundRect'].forEach(function (name) {
      originals[name] = prototype[name];
      prototype[name] = function () {
        var drawing = drawings.get(this.canvas);
        if (!drawing) {
          drawing = {path:[],strokes:[],nodes:[]};
          drawings.set(this.canvas,drawing);
        }
        var args = Array.from(arguments);
        if (name === 'beginPath') drawing.path = [];
        if (name === 'lineTo') drawing.path.push(args);
        if (name === 'stroke') drawing.strokes.push(drawing.path.slice());
        if (name === 'roundRect') drawing.nodes.push(args.slice(0,4));
        return originals[name].apply(this,arguments);
      };
    });
    try {
      for (var source of [JSON.stringify({title:'Family',kind:'genealogy',nodes:[{id:'p',label:'Parent'},{id:'q',label:'Parent'},{id:'c',label:'Child'},{id:'s',label:'Sibling'}],edges:[['p','c'],['q','c'],['q','s']]}), 'digraph Flow { A -> B -> C; D -> B; }']) {
        root.replaceChildren();
        await api.render(root, source);
        var canvas = root.querySelector('canvas');
        results.push({description:canvas.getAttribute('aria-description'),drawing:drawings.get(canvas)});
      }
    } finally {
      Object.keys(originals).forEach(function (name) { prototype[name] = originals[name]; });
    }
    return results;
  });
  assert.deepEqual(results.map(function (result) { return result.description; }), [
    'Nodes: 1: Parent; 2: Parent; 3: Child; 4: Sibling. Directed connections: 1 to 3; 2 to 3; 2 to 4.',
    'Nodes: 1: A; 2: B; 3: C; 4: D. Directed connections: 1 to 2; 2 to 3; 4 to 2.'
  ]);
  results.forEach(function (result, index) {
    var drawing = result.drawing;
    assert.equal(drawing.nodes.length,4,'four drawn node boxes');
    assert.equal(drawing.strokes.length,3,'each supplied edge must be stroked');
    function endpointNode(point) {
      var matches = [];
      drawing.nodes.forEach(function (box, i) {
        var x = point[0], y = point[1], left = box[0], top = box[1];
        var right = left + box[2], bottom = top + box[3], tolerance = 0.01;
        var inside = x >= left-tolerance && x <= right+tolerance &&
          y >= top-tolerance && y <= bottom+tolerance;
        var boundary = Math.min(Math.abs(x-left),Math.abs(x-right),
          Math.abs(y-top),Math.abs(y-bottom)) <= tolerance;
        if (inside && boundary) matches.push(i+1);
      });
      assert.equal(matches.length,1,'edge endpoint lies on exactly one drawn node boundary');
      return matches[0];
    }
    var connections = drawing.strokes.map(function (points) {
      assert.ok(points.length >= 2,'edge has a start and end');
      return [endpointNode(points[0]),endpointNode(points.at(-1))];
    });
    assert.deepEqual(connections,index === 0 ? [[1,3],[2,3],[2,4]] : [[1,2],[2,3],[4,2]]);
  });
});

test('box quartiles count repeated samples and keep the extreme outlier', async function (t) {
  var page = await pageFor(t);
  // Seven observations: quartiles 1, 1, 2 and an upper fence of 3.5.
  var labels = await plot(page, {kind:'box',values:[1,1,1,1,2,2,20].map(function (n) { return ['A',n]; })});
  assert.ok(labels.some(function (s) { return /lower_box_y: 1; upper_box_y: 2;.*Median of value: 1;/.test(s); }), labels.join('\n'));
  assert.ok(labels.some(function (s) { return /y: 20/.test(s); }), labels.join('\n'));
});

test('asymmetric contour places the high island in the upper right', async function (t) {
  var page = await pageFor(t);
  await plot(page, {kind:'contour',values:[[0,0,8],[0,0,0]]});
  var points = await page.evaluate(function () {
    var path = Array.from(document.querySelectorAll('main path')).find(function (p) { return p.querySelector('title').textContent === '4'; });
    return path.getAttribute('d').match(/-?\d+(?:\.\d+)?/g).map(Number);
  });
  var xs = points.filter(function (_, i) { return i % 2 === 0; });
  var ys = points.filter(function (_, i) { return i % 2 === 1; });
  // Half-height interpolation lies halfway between the peak and its neighbours.
  assert.equal(Math.min.apply(null,xs),360);
  assert.equal(Math.max.apply(null,xs),530);
  assert.equal(Math.min.apply(null,ys),10);
  assert.equal(Math.max.apply(null,ys),170);
});

async function captureScene(page, spec, module) {
  await page.evaluate(async function (args) {
    var T = await import('/vendor/answer-three.js');
    var original = T.Scene.prototype.updateMatrixWorld;
    T.Scene.prototype.updateMatrixWorld = function () {
      window.contractScene = this;
      return original.apply(this, arguments);
    };
    try {
      var root = document.querySelector('main'); root.replaceChildren();
      await (await import('/modules/' + args.module + '.js')).render(root, JSON.stringify(args.spec));
    } finally { T.Scene.prototype.updateMatrixWorld = original; }
  }, {spec:spec,module:module});
}
async function meshes(page) {
  return page.evaluate(function () {
    var group = window.contractScene.children[0].children[0];
    return group.children.map(function (mesh) {
      return {position:mesh.position.toArray(),vertices:Array.from(mesh.geometry.attributes.position.array),matrix:mesh.matrix.elements.slice()};
    });
  });
}

test('surface mesh retains asymmetric peak coordinates and row orientation', async function (t) {
  var page = await pageFor(t);
  await captureScene(page, {title:'Surface',kind:'surface',values:[[0,2,9],[-3,4,1]]}, 'answer-plot');
  var data = await meshes(page);
  assert.equal(data.length,1);
  assert.deepEqual(data[0].vertices, [0,0,0,0,-3,1,1,4,1, 0,0,0,1,4,1,1,2,0,
    1,2,0,1,4,1,2,1,1, 1,2,0,2,1,1,2,9,0]);
});

test('scatter identities survive camera rotation and reset', async function (t) {
  var page = await pageFor(t), points = [[-2,3,7],[4,-1,2],[0,6,-3]];
  await captureScene(page, {title:'Points',kind:'scatter3d',values:points}, 'answer-plot');
  var before = await page.locator('main svg').innerHTML();
  await page.getByLabel('Rotate', {exact:true}).fill('110');
  assert.notEqual(await page.locator('main svg').innerHTML(),before);
  assert.deepEqual((await meshes(page)).map(function (m) { return m.position; }),points);
  await page.getByRole('button',{name:'Reset view',exact:true}).click();
  assert.equal(await page.locator('main svg').innerHTML(),before);
  assert.deepEqual((await meshes(page)).map(function (m) { return m.position; }),points);
  assert.deepEqual(await page.locator('tbody tr').allTextContents(), ['1-237','24-12','306-3']);
});

test('3D mesh applies axis scale then radians rotation then translation', async function (t) {
  var page = await pageFor(t);
  await captureScene(page, {title:'Transform',objects:[{type:'mesh',triangles:[[0,0,0,1,0,0,0,1,0]],size:[2,3,4],rotation:[0,0,Math.PI/2],position:[5,-2,7]}]}, 'answer-three');
  var data = (await meshes(page))[0], m = data.matrix;
  var transformed = [[0,0,0],[1,0,0],[0,1,0]].map(function (p) {
    return [0,1,2].map(function (i) { return m[i]*p[0]+m[i+4]*p[1]+m[i+8]*p[2]+m[i+12]; });
  });
  var expected = [[5,-2,7],[5,0,7],[2,-2,7]];
  transformed.forEach(function (p,i) { p.forEach(function (n,j) { assert.ok(Math.abs(n-expected[i][j])<1e-12); }); });
});

test('inline controls and plots stay readable on wide screens and fit narrow panes', async function (t) {
  var page = await pageFor(t);
  await page.setViewportSize({ width: 3000, height: 1200 });
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(function () {
    document.body.style.maxWidth = 'none';
    var doc = structuredClone(window.sample);
    var surface = doc.messages[0].createSurface;
    surface.dataModel = { a: 1 };
    surface.components = [{ id: 'root', component: 'Slider', label: 'Scale', min: 1, max: 4, steps: 3, value: { '@path': '/a' } }];
    doc.view = { language: 'clay-plot', path: '/a', parameter: 'a',
      spec: { title: 'Parabola', kind: 'function', expression: 'a*x^2', parameters: { a: 1 }, min: -4, max: 4 } };
    window.render(doc);
  });
  await page.locator('.answer-content svg').first().waitFor({ timeout: 7000 });
  async function checkLayout() {
    var main = await page.locator('main').boundingBox();
    for (var selector of ['.a2ui-card', '.a2ui-frame', '.answer-view', '.answer-content svg']) {
      var box = await page.locator(selector).first().boundingBox();
      assert.equal(box.x, main.x, selector);
      assert.equal(box.width, Math.min(main.width, 760), selector);
    }
  }
  await checkLayout();
  await page.getByRole('button', { name: 'Expand', exact: true }).click();
  assert.ok((await page.locator('dialog .answer-content').boundingBox()).width > 760);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('dialog').waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 360, height: 800 });
  await checkLayout();
});
