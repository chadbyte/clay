import { declare, json } from '../descriptor.js';

export default declare('clay-3d', 'Primitive shapes and triangular meshes', json('title objects'),
    function () { return import('../../answer-three.js'); }, { filename: 'scene.json', selection: 'object', bindings: ['cases','objects.size','objects.position'], limits: { objects: 24, triangles: 1800 } });
