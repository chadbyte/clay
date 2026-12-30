var test = require('node:test');
var assert = require('node:assert/strict');

test('geometry validates supported dependency types, branches and measurement bounds', async function () {
  var geometry = await import('../lib/public/modules/academic-geometry.js');
  assert.equal(geometry.validateConstruction({ objects: [
    { id: 'A', type: 'point', x: 0, y: 0 }, { id: 'B', type: 'freePoint', x: 2, y: 0 },
    { id: 'C', type: 'point', x: 1, y: 2 }, { id: 'l', type: 'line', points: ['A', 'B'] },
    { id: 'm', type: 'line', points: ['A', 'C'] }, { id: 'X', type: 'intersection', first: 'l', second: 'm', index: 1 },
    { id: 'p', type: 'perpendicular', point: 'X', line: 'l' },
    { id: 'q', type: 'perpendicular', point: 'A', line: 'p' },
    { id: 's', type: 'segment', points: ['X', 'B'] },
    { id: 'ang', type: 'measurement', measure: 'angle', points: ['A', 'X', 'C'] },
    { id: 'area', type: 'measurement', measure: 'area', points: ['A', 'B', 'C'] }
  ] }), true);
  assert.throws(function () { geometry.validateConstruction({ objects: [{ id: 'A', type: 'point', x: 101, y: 0 }] }); });
  assert.throws(function () { geometry.validateConstruction({ objects: [{ id: 'A', type: 'point', x: 0, y: 0 }, { id: 'B', type: 'point', x: 1, y: 0 }, { id: 'X', type: 'intersection', first: 'A', second: 'B', index: 2 }] }); });
  assert.throws(function () { geometry.validateConstruction({ objects: [{ id: 'A', type: 'point', x: 0, y: 0 }, { id: 'p', type: 'perpendicular', point: 'A', line: 'missing' }] }); });
});
