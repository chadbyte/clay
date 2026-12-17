import test from 'node:test';
import assert from 'node:assert/strict';
import { validateConstruction } from '../lib/public/modules/academic-geometry.js';

test('accepts bounded declarative geometry and rejects unknown construction types', function () {
  assert.equal(validateConstruction({ objects: [{ id: 'A', type: 'point', x: 1, y: 2 }] }), true);
  assert.throws(function () { validateConstruction({ objects: [{ id: 'x', type: 'script' }] }); });
});

test('requires existing parents for dependent geometry', function () {
  assert.throws(function () { validateConstruction({ objects: [{ id: 's', type: 'segment', points: ['A', 'B'] }] }); });
});
