var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('geometry board survives synchronous reparent and frees across repeated removals', async function (t) {
  var running = await fixture.start(0);
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(running.url);
  await page.evaluate(function () {
    window.previewGeometry = async function () {
      var api = await import('/modules/academic-index.js');
      var root = document.createElement('div');
      await api.render(root, JSON.stringify({ kind: 'geometry', objects: [
        { id: 'A', type: 'freePoint', x: 1, y: 2 }, { id: 'B', type: 'point', x: 4, y: 6 },
        { id: 'AB', type: 'segment', points: ['A', 'B'] }, { id: 'D', type: 'measurement', first: 'A', second: 'B' }
      ] }));
      document.querySelector('main').replaceChildren(root);
      return root.querySelector('clay-geometry-board');
    };
  });
  var result = await page.evaluate(async function () {
    var host = await window.previewGeometry();
    var board = host._geometryBoard;
    var point = board.select('A');
    point.setPosition(JXG.COORDS_BY_USER, [2, 3]);
    board.update();
    var before = point.X() + ',' + point.Y();
    var parent = document.createElement('section');
    document.body.appendChild(parent);
    host.remove();
    parent.appendChild(host);
    await Promise.resolve();
    var survived = host._geometryBoard === board && host.querySelectorAll('svg').length === 1;
    host.remove();
    await Promise.resolve();
    var released = host._geometryBoard === null;
    document.body.appendChild(host);
    var remounted = !!host._geometryBoard && host._geometryBoard !== board;
    host.remove();
    await Promise.resolve();
    return { before: before, survived: survived, released: released, remounted: remounted, releasedAgain: host._geometryBoard === null };
  });
  assert.deepEqual(result, { before: '2,3', survived: true, released: true, remounted: true, releasedAgain: true });
});
