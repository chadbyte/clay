var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('tree diagrams preserve ordered children and repeated labels, and reject malformed relationships', async function (t) {
  var running = await fixture.start(0);
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(running.url);
  var results = await page.evaluate(async function () {
    var api = await import('/modules/answer-graphviz.js');
    var calls = [];
    var proto = CanvasRenderingContext2D.prototype;
    var fill = proto.fillText;
    proto.fillText = function (label, x, y) {
      calls.push({ label: label, x: x, y: y });
      fill.apply(this, arguments);
    };
    var spec = {
      kind: 'syntax',
      title: 'Repetition',
      nodes: [{ id: 's', label: 'S' }, { id: 'b', label: 'NP' }, { id: 'a', label: 'NP' },
        { id: 'constructor', label: 'I' }, { id: '__proto__', label: 'me' }],
      edges: [['s', 'a'], ['a', 'constructor'], ['s', 'b'], ['b', '__proto__']]
    };
    async function draw(input) {
      calls = [];
      var host = document.createElement('div');
      await api.render(host, typeof input === 'string' ? input : JSON.stringify(input));
      return { title: host.firstChild.getAttribute('aria-label'), nodes: calls };
    }
    var syntax = await draw(spec);
    var family = await draw({ kind: 'genealogy', title: 'Family', nodes: spec.nodes,
      edges: [['constructor', 'a'], ['__proto__', 'a'], ['a', 'b'], ['a', 's']] });
    var dot = await draw('digraph Demo { A -> B; B -> A; }');
    var bad = [
      { kind: 'constructor' }, { nodes: [] }, { edges: [] },
      { edges: [['s', 'missing']] },
      { edges: spec.edges.concat([['s', 'a']]) },
      { edges: spec.edges.concat([['s', 'constructor']]) },
      { kind: 'genealogy', edges: [['a', 'b'], ['b', 'a']] },
      { kind: 'genealogy', nodes: [{ id: 's', label: 'a' }, { id: 's', label: 'b' }], edges: [] },
      { nodes: Array.from({ length: 101 }, function (_, i) { return {id: String(i), label: 'A'}; }) }
    ];
    var rejected = true;
    for (var item of bad) {
      try { await draw(Object.assign({}, spec, item)); rejected = false; }
      catch (error) { if (error.message !== 'Invalid tree') throw error; }
    }
    return { syntax: syntax, family: family, dot: dot, rejected: rejected };
  });
  assert.equal(results.syntax.title, 'Repetition');
  assert.equal(results.syntax.nodes.filter(function (n) { return n.label === 'NP'; }).length, 2);
  assert.ok(results.syntax.nodes[3].x < results.syntax.nodes[4].x);
  assert.equal(results.family.nodes.length, 5);
  assert.equal(results.dot.title, 'Demo');
  assert.equal(results.dot.nodes.length, 2);
  assert.equal(results.rejected, true);
});
